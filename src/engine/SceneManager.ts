import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { TransformControls } from 'three/addons/controls/TransformControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import type {
  AOSettings,
  AnimationClipEdit,
  CameraState,
  CustomEmbeddedJson,
  EnvironmentSettings,
  GizmoMode,
  GlbStudioExtras,
  LightConfig,
  MaterialPatch,
  MaterialSnapshot,
  MaterialTextureChannel,
  MaterialTextureInfo,
  ModelStats,
  ProceduralMotionType,
  SceneExportOptions,
  SceneMaterialSummary,
  ShadowSettings,
  Vec3,
} from '../types/editor';
import { buildDefaultStudioModel } from './defaultModel';
import {
  bakeCreviceAO,
  bakeShadowsAndAO as bakeSceneShadowsAndAO,
  clearBakedAO,
  SSAOBilateralBlurShader,
  SSAOCompositeShader,
  SSAORawShader,
} from './aoBake';
import { bakeClipEdits, createProceduralClip } from './animationEditor';
import { exportSceneToGLB, parseGLBFile, type ExportResult } from './glbIO';

function detectSoftwareGl(): boolean {
  try {
    const canvas = document.createElement('canvas');
    const gl = canvas.getContext('webgl2') || canvas.getContext('webgl');
    if (!gl) return true;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param) || '');
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
  } catch {
    return true;
  }
}

function createStudioGridTexture(maxAnisotropy: number): THREE.CanvasTexture {
  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  ctx.clearRect(0, 0, size, size);

  ctx.strokeStyle = 'rgba(255, 255, 255, 0.08)';
  ctx.lineWidth = 1;
  const cells = 8;
  const step = size / cells;
  for (let i = 0; i <= cells; i++) {
    const p = i * step;
    ctx.beginPath();
    ctx.moveTo(p, 0);
    ctx.lineTo(p, size);
    ctx.stroke();

    ctx.beginPath();
    ctx.moveTo(0, p);
    ctx.lineTo(size, p);
    ctx.stroke();
  }

  ctx.strokeStyle = 'rgba(255, 255, 255, 0.16)';
  ctx.lineWidth = 2;
  ctx.strokeRect(0, 0, size, size);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(16, 16);
  tex.anisotropy = Math.min(maxAnisotropy, 8);
  return tex;
}

function createContactShadowTexture(): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const g = ctx.createRadialGradient(
    size / 2,
    size / 2,
    size * 0.05,
    size / 2,
    size / 2,
    size * 0.48,
  );
  g.addColorStop(0, 'rgba(0, 0, 0, 0.92)');
  g.addColorStop(0.55, 'rgba(0, 0, 0, 0.42)');
  g.addColorStop(1, 'rgba(0, 0, 0, 0.0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function getTexturePreviewUrl(tex: THREE.Texture | null | undefined): string | null {
  if (!tex) return null;
  if (typeof tex.userData?._previewUrl === 'string') {
    return tex.userData._previewUrl;
  }
  const img = tex.image as HTMLImageElement | HTMLCanvasElement | ImageBitmap | undefined;
  if (!img) return null;
  try {
    if (img instanceof HTMLCanvasElement) {
      return img.toDataURL('image/png');
    }
    if (img instanceof HTMLImageElement && img.src) {
      return img.src;
    }
    const canvas = document.createElement('canvas');
    const w = 96;
    const h = 96;
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    if (ctx) {
      ctx.drawImage(img as CanvasImageSource, 0, 0, w, h);
      return canvas.toDataURL('image/png');
    }
  } catch {
    return null;
  }
  return null;
}

const TEXTURE_CHANNELS: MaterialTextureChannel[] = [
  'map',
  'normalMap',
  'roughnessMap',
  'metalnessMap',
  'aoMap',
  'emissiveMap',
];

interface LightEntry {
  config: LightConfig;
  light: THREE.DirectionalLight | THREE.PointLight | THREE.SpotLight;
  targetObj?: THREE.Object3D;
  helperOrb: THREE.Mesh;
  helperLine?: THREE.Line;
  helperRangeGroup?: THREE.Group;
  helperRangeRingGroup?: THREE.Group;
  helperGroup: THREE.Group;
}

export interface SceneCallbacks {
  onSelectLight: (id: string | null) => void;
  onSelectMesh: (meshUuid: string | null, materialUuid: string | null) => void;
  onLightTransform: (id: string, position: Vec3, target?: Vec3) => void;
  onAnimationTime: (time: number, duration: number) => void;
  onContextLost: (lost: boolean) => void;
}

const _vA = new THREE.Vector3();
const _vB = new THREE.Vector3();
const _raycaster = new THREE.Raycaster();
const _pointer = new THREE.Vector2();

export class SceneManager {
  readonly isSoftwareGl: boolean;
  private container: HTMLElement;
  private renderer: THREE.WebGLRenderer;
  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;
  private controls: OrbitControls;
  private transformControls: TransformControls;

  // Multi-stage noiseless bilateral SSAO pipeline
  private composer: EffectComposer | null = null;
  private ssaoCompositePass: ShaderPass | null = null;
  private normalTarget: THREE.WebGLRenderTarget | null = null;
  private aoRawTarget: THREE.WebGLRenderTarget | null = null;
  private aoBlurHTarget: THREE.WebGLRenderTarget | null = null;
  private aoBlurVTarget: THREE.WebGLRenderTarget | null = null;
  private normalMaterial: THREE.MeshNormalMaterial | null = null;
  private quadScene: THREE.Scene | null = null;
  private quadCamera: THREE.OrthographicCamera | null = null;
  private quadMesh: THREE.Mesh | null = null;
  private ssaoRawMaterial: THREE.ShaderMaterial | null = null;
  private ssaoBlurMaterial: THREE.ShaderMaterial | null = null;

  private hemiLight: THREE.HemisphereLight;
  private envTexture: THREE.Texture;
  private groundMesh: THREE.Mesh;
  private gridMesh: THREE.Mesh;
  private contactShadowMesh: THREE.Mesh;
  private modelContainer: THREE.Group;
  private modelRoot: THREE.Object3D | null = null;
  private isDemoModel = true;

  // Mesh selection highlight (never exported)
  private selectionBox: THREE.BoxHelper;
  private selectedMesh: THREE.Mesh | null = null;

  private lightEntries = new Map<string, LightEntry>();
  private helpersRoot = new THREE.Group();
  private showHelpers = true;
  private selectedLightId: string | null = null;
  private gizmoMode: GizmoMode = 'translate';

  // Animation state
  private mixer: THREE.AnimationMixer | null = null;
  private sourceClips = new Map<string, THREE.AnimationClip>();
  private activeAction: THREE.AnimationAction | null = null;
  private activeClipEdit: AnimationClipEdit | null = null;
  private activeBakedClip: THREE.AnimationClip | null = null;
  private isPlaying = true;
  private animTime = 0;
  private lastTickTime = 0;

  // Settings cache
  private shadowSettings: ShadowSettings;
  private aoSettings: AOSettings;
  private callbacks: SceneCallbacks;

  // Scheduler
  private rafId = 0;
  private timeoutId = 0;
  private renderBusy = false;
  private renderDirty = false;
  private disposed = false;
  private downPos = { x: 0, y: 0 };
  private resizeObserver: ResizeObserver | null = null;

  constructor(
    container: HTMLElement,
    initialShadows: ShadowSettings,
    initialAO: AOSettings,
    initialEnv: EnvironmentSettings,
    callbacks: SceneCallbacks,
  ) {
    this.container = container;
    this.shadowSettings = { ...initialShadows };
    this.aoSettings = { ...initialAO };
    this.callbacks = callbacks;
    this.isSoftwareGl = detectSoftwareGl();

    const width = Math.max(container.clientWidth, 1);
    const height = Math.max(container.clientHeight, 1);

    this.renderer = new THREE.WebGLRenderer({
      antialias: !this.isSoftwareGl,
      powerPreference: 'high-performance',
    });
    this.renderer.setPixelRatio(this.isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, 2));
    this.renderer.setSize(width, height);
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = initialEnv.exposure;
    this.renderer.shadowMap.enabled = initialShadows.enabled;
    this.renderer.shadowMap.type = this.isSoftwareGl
      ? THREE.PCFShadowMap
      : THREE.PCFSoftShadowMap;
    container.appendChild(this.renderer.domElement);

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(initialEnv.backgroundColor);
    this.scene.fog = new THREE.Fog(initialEnv.backgroundColor, 18, 46);

    const pmrem = new THREE.PMREMGenerator(this.renderer);
    this.envTexture = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    this.scene.environment = this.envTexture;
    this.scene.environmentIntensity = initialEnv.envIntensity;
    pmrem.dispose();

    this.camera = new THREE.PerspectiveCamera(40, width / height, 0.1, 100);
    this.camera.position.set(4.1, 2.75, 5.1);

    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.target.set(0, 1.05, 0);
    this.controls.enableDamping = !this.isSoftwareGl;
    this.controls.dampingFactor = 0.06;
    this.controls.minDistance = 1.2;
    this.controls.maxDistance = 32;
    this.controls.maxPolarAngle = Math.PI * 0.505;
    this.controls.update();

    this.controls.addEventListener('change', () => {
      if (!this.isPlaying) this.requestRender();
    });

    this.transformControls = new TransformControls(this.camera, this.renderer.domElement);
    this.transformControls.setSize(0.75);
    this.transformControls.setMode('translate');
    this.scene.add(this.transformControls.getHelper());

    this.transformControls.addEventListener('dragging-changed', (event) => {
      this.controls.enabled = !event.value;
    });

    this.transformControls.addEventListener('objectChange', () => {
      const id = this.selectedLightId;
      if (!id) return;
      const entry = this.lightEntries.get(id);
      if (!entry) return;
      const obj = entry.helperOrb;
      const newPos: Vec3 = [
        Number(obj.position.x.toFixed(2)),
        Number(obj.position.y.toFixed(2)),
        Number(obj.position.z.toFixed(2)),
      ];
      entry.config.position = newPos;
      entry.light.position.copy(obj.position);
      this.updateHelperLine(entry);
      this.callbacks.onLightTransform(id, newPos);
      this.requestRender();
    });

    this.hemiLight = new THREE.HemisphereLight(
      initialEnv.hemiSkyColor,
      initialEnv.hemiGroundColor,
      initialEnv.hemiIntensity,
    );
    this.hemiLight.position.set(0, 12, 0);
    this.scene.add(this.hemiLight);

    const maxAniso = this.renderer.capabilities.getMaxAnisotropy();

    const groundGeo = new THREE.CircleGeometry(28, 72);
    const groundMat = new THREE.ShadowMaterial({
      opacity: initialShadows.groundOpacity,
      color: 0x000000,
    });
    this.groundMesh = new THREE.Mesh(groundGeo, groundMat);
    this.groundMesh.rotation.x = -Math.PI / 2;
    this.groundMesh.position.y = 0;
    this.groundMesh.receiveShadow = true;
    this.groundMesh.visible = initialShadows.showGround;
    this.scene.add(this.groundMesh);

    const gridGeo = new THREE.PlaneGeometry(36, 36);
    const gridMat = new THREE.MeshBasicMaterial({
      map: createStudioGridTexture(maxAniso),
      transparent: true,
      opacity: 0.55,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    });
    this.gridMesh = new THREE.Mesh(gridGeo, gridMat);
    this.gridMesh.rotation.x = -Math.PI / 2;
    this.gridMesh.position.y = 0.002;
    this.gridMesh.visible = initialShadows.showGrid;
    this.scene.add(this.gridMesh);

    const contactGeo = new THREE.PlaneGeometry(4.2, 4.2);
    const contactMat = new THREE.MeshBasicMaterial({
      map: createContactShadowTexture(),
      transparent: true,
      opacity: initialShadows.groundOpacity * 0.85,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    });
    this.contactShadowMesh = new THREE.Mesh(contactGeo, contactMat);
    this.contactShadowMesh.rotation.x = -Math.PI / 2;
    this.contactShadowMesh.position.y = 0.004;
    this.contactShadowMesh.visible = initialShadows.showGround;
    this.scene.add(this.contactShadowMesh);

    this.modelContainer = new THREE.Group();
    this.modelContainer.name = 'ModelRootContainer';
    this.scene.add(this.modelContainer);
    this.scene.add(this.helpersRoot);

    this.selectionBox = new THREE.BoxHelper(new THREE.Object3D(), 0xf59e0b);
    this.selectionBox.visible = false;
    (this.selectionBox.material as THREE.LineBasicMaterial).transparent = true;
    (this.selectionBox.material as THREE.LineBasicMaterial).opacity = 0.72;
    this.scene.add(this.selectionBox);

    if (!this.isSoftwareGl) {
      this.setupPostProcessing(width, height);
    }

    this.renderer.domElement.addEventListener('pointerdown', this.handlePointerDown);
    this.renderer.domElement.addEventListener('pointerup', this.handlePointerUp);
    this.renderer.domElement.addEventListener('webglcontextlost', this.handleContextLost, false);
    this.renderer.domElement.addEventListener('webglcontextrestored', this.handleContextRestored, false);
    window.addEventListener('resize', this.handleResize);
    if (typeof ResizeObserver !== 'undefined') {
      this.resizeObserver = new ResizeObserver(() => {
        if (!this.disposed) this.handleResize();
      });
      this.resizeObserver.observe(container);
    }

    if (!this.isSoftwareGl) {
      this.renderer.compile(this.scene, this.camera);
    }

    this.lastTickTime = performance.now();
    this.startLoop();
  }

  private setupPostProcessing(width: number, height: number): void {
    const pixelRatio = this.renderer.getPixelRatio();
    const rtW = Math.max(1, Math.floor(width * pixelRatio));
    const rtH = Math.max(1, Math.floor(height * pixelRatio));

    this.normalTarget = new THREE.WebGLRenderTarget(rtW, rtH, {
      minFilter: THREE.NearestFilter,
      magFilter: THREE.NearestFilter,
      type: THREE.HalfFloatType,
    });
    this.normalTarget.depthTexture = new THREE.DepthTexture(rtW, rtH);
    this.normalTarget.depthTexture.type = THREE.UnsignedIntType;

    // Smooth linear-filtered AO buffers
    const aoOpts: THREE.RenderTargetOptions = {
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
      type: THREE.HalfFloatType,
      depthBuffer: false,
      stencilBuffer: false,
    };
    this.aoRawTarget = new THREE.WebGLRenderTarget(rtW, rtH, aoOpts);
    this.aoBlurHTarget = new THREE.WebGLRenderTarget(rtW, rtH, aoOpts);
    this.aoBlurVTarget = new THREE.WebGLRenderTarget(rtW, rtH, aoOpts);

    this.normalMaterial = new THREE.MeshNormalMaterial();

    this.quadScene = new THREE.Scene();
    this.quadCamera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    const quadGeo = new THREE.PlaneGeometry(2, 2);

    this.ssaoRawMaterial = new THREE.ShaderMaterial({
      uniforms: THREE.UniformsUtils.clone(SSAORawShader.uniforms),
      vertexShader: SSAORawShader.vertexShader,
      fragmentShader: SSAORawShader.fragmentShader,
      depthTest: false,
      depthWrite: false,
    });
    this.ssaoRawMaterial.uniforms.tDepth.value = this.normalTarget.depthTexture;
    this.ssaoRawMaterial.uniforms.tNormal.value = this.normalTarget.texture;
    this.ssaoRawMaterial.uniforms.resolution.value.set(rtW, rtH);

    this.ssaoBlurMaterial = new THREE.ShaderMaterial({
      uniforms: THREE.UniformsUtils.clone(SSAOBilateralBlurShader.uniforms),
      vertexShader: SSAOBilateralBlurShader.vertexShader,
      fragmentShader: SSAOBilateralBlurShader.fragmentShader,
      depthTest: false,
      depthWrite: false,
    });
    this.ssaoBlurMaterial.uniforms.tDepth.value = this.normalTarget.depthTexture;
    this.ssaoBlurMaterial.uniforms.tNormal.value = this.normalTarget.texture;
    this.ssaoBlurMaterial.uniforms.resolution.value.set(rtW, rtH);

    this.quadMesh = new THREE.Mesh(quadGeo, this.ssaoRawMaterial);
    this.quadScene.add(this.quadMesh);

    this.composer = new EffectComposer(this.renderer);
    this.composer.setPixelRatio(pixelRatio);
    this.composer.setSize(width, height);
    this.composer.addPass(new RenderPass(this.scene, this.camera));

    this.ssaoCompositePass = new ShaderPass(SSAOCompositeShader);
    this.ssaoCompositePass.uniforms.tAO.value = this.aoBlurVTarget.texture;
    this.composer.addPass(this.ssaoCompositePass);
    this.composer.addPass(new OutputPass());

    this.syncAOUniforms();
  }

  private syncAOUniforms(): void {
    if (this.ssaoRawMaterial) {
      this.ssaoRawMaterial.uniforms.aoRadius.value = this.aoSettings.ssaoRadius;
      this.ssaoRawMaterial.uniforms.aoBias.value = this.aoSettings.ssaoBias;
    }
    if (this.ssaoCompositePass) {
      this.ssaoCompositePass.uniforms.aoEnabled.value = this.aoSettings.ssaoEnabled ? 1.0 : 0.0;
      this.ssaoCompositePass.uniforms.aoIntensity.value = this.aoSettings.ssaoIntensity;
    }
  }

  private renderFrame(): void {
    if (this.disposed) return;

    if (this.selectedMesh && this.selectionBox.visible) {
      this.selectionBox.update();
    }

    if (
      this.composer &&
      this.ssaoCompositePass &&
      this.normalTarget &&
      this.normalMaterial &&
      this.aoRawTarget &&
      this.aoBlurHTarget &&
      this.aoBlurVTarget &&
      this.quadScene &&
      this.quadCamera &&
      this.quadMesh &&
      this.ssaoRawMaterial &&
      this.ssaoBlurMaterial &&
      !this.isSoftwareGl
    ) {
      if (this.aoSettings.ssaoEnabled && this.aoSettings.ssaoIntensity > 0.01) {
        const prevBg = this.scene.background;
        const prevOverride = this.scene.overrideMaterial;
        const prevHelpers = this.helpersRoot.visible;
        const prevGrid = this.gridMesh.visible;
        const prevContact = this.contactShadowMesh.visible;
        const prevGround = this.groundMesh.visible;
        const prevSel = this.selectionBox.visible;
        const tcHelper = this.transformControls.getHelper();
        const prevTc = tcHelper.visible;
        const prevTarget = this.renderer.getRenderTarget();

        // Step 1: Render scene depth & view-space normals (clean solid geometry only)
        this.helpersRoot.visible = false;
        this.gridMesh.visible = false;
        this.contactShadowMesh.visible = false;
        this.groundMesh.visible = false;
        this.selectionBox.visible = false;
        tcHelper.visible = false;
        this.scene.background = null;
        this.scene.overrideMaterial = this.normalMaterial;

        this.renderer.setRenderTarget(this.normalTarget);
        this.renderer.clear();
        this.renderer.render(this.scene, this.camera);

        this.scene.overrideMaterial = prevOverride;
        this.scene.background = prevBg;
        this.helpersRoot.visible = prevHelpers;
        this.gridMesh.visible = prevGrid;
        this.contactShadowMesh.visible = prevContact;
        this.groundMesh.visible = prevGround;
        this.selectionBox.visible = prevSel;
        tcHelper.visible = prevTc;

        // Step 2: Raw noiseless Vogel-disc SSAO pass
        this.camera.updateMatrixWorld();
        this.ssaoRawMaterial.uniforms.sceneProjectionMatrix.value.copy(
          this.camera.projectionMatrix,
        );
        this.ssaoRawMaterial.uniforms.sceneInverseProjectionMatrix.value.copy(
          this.camera.projectionMatrixInverse,
        );
        this.quadMesh.material = this.ssaoRawMaterial;
        this.renderer.setRenderTarget(this.aoRawTarget);
        this.renderer.render(this.quadScene, this.quadCamera);

        // Step 3: Horizontal edge-preserving bilateral blur
        this.ssaoBlurMaterial.uniforms.sceneInverseProjectionMatrix.value.copy(
          this.camera.projectionMatrixInverse,
        );
        this.ssaoBlurMaterial.uniforms.depthSigma.value = Math.max(
          0.08,
          this.aoSettings.ssaoRadius * 0.42,
        );
        this.ssaoBlurMaterial.uniforms.tAO.value = this.aoRawTarget.texture;
        this.ssaoBlurMaterial.uniforms.direction.value.set(1, 0);
        this.quadMesh.material = this.ssaoBlurMaterial;
        this.renderer.setRenderTarget(this.aoBlurHTarget);
        this.renderer.render(this.quadScene, this.quadCamera);

        // Step 4: Vertical edge-preserving bilateral blur
        this.ssaoBlurMaterial.uniforms.tAO.value = this.aoBlurHTarget.texture;
        this.ssaoBlurMaterial.uniforms.direction.value.set(0, 1);
        this.renderer.setRenderTarget(this.aoBlurVTarget);
        this.renderer.render(this.quadScene, this.quadCamera);

        this.renderer.setRenderTarget(prevTarget);
      }

      // Step 5: Composite smoothed AO & Tone Mapping
      this.composer.render();
    } else {
      this.renderer.render(this.scene, this.camera);
    }
  }

  private afterDraw(cb: () => void): void {
    const gl = this.renderer.getContext() as WebGL2RenderingContext;
    if (typeof gl.fenceSync !== 'function') {
      this.timeoutId = window.setTimeout(cb, 80);
      return;
    }
    const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
    gl.flush();
    const poll = () => {
      if (this.disposed) {
        if (sync) gl.deleteSync(sync);
        return;
      }
      const status = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
      if (status === gl.UNSIGNALED) {
        this.timeoutId = window.setTimeout(poll, 5);
      } else {
        if (sync) gl.deleteSync(sync);
        this.timeoutId = window.setTimeout(cb, 80);
      }
    };
    this.timeoutId = window.setTimeout(poll, 5);
  }

  private requestRender(): void {
    if (this.disposed) return;
    if (this.renderBusy) {
      this.renderDirty = true;
      return;
    }
    this.renderBusy = true;
    this.rafId = requestAnimationFrame(() => {
      if (this.disposed) return;
      this.renderDirty = false;
      this.controls.update();
      this.renderFrame();
      const done = () => {
        this.renderBusy = false;
        if (this.renderDirty && !this.disposed) this.requestRender();
      };
      if (this.isSoftwareGl) this.afterDraw(done);
      else done();
    });
  }

  private startLoop(): void {
    const tick = () => {
      if (this.disposed) return;
      const now = performance.now();
      const delta = Math.min((now - this.lastTickTime) / 1000, 0.1);
      this.lastTickTime = now;

      this.controls.update();

      if (this.isPlaying && this.mixer && this.activeAction && this.activeBakedClip) {
        this.mixer.update(delta);
        const dur = Math.max(this.activeBakedClip.duration, 0.001);
        this.animTime = this.activeAction.time % dur;
        this.callbacks.onAnimationTime(this.animTime, dur);
      }

      this.renderFrame();

      if (this.isPlaying) {
        if (this.isSoftwareGl) {
          this.afterDraw(tick);
        } else {
          this.rafId = requestAnimationFrame(tick);
        }
      }
    };

    if (this.isSoftwareGl) {
      this.renderFrame();
      this.afterDraw(tick);
    } else {
      this.rafId = requestAnimationFrame(tick);
    }
  }

  private handleResize = (): void => {
    const width = Math.max(this.container.clientWidth, 1);
    const height = Math.max(this.container.clientHeight, 1);
    const pixelRatio = this.renderer.getPixelRatio();
    const rtW = Math.max(1, Math.floor(width * pixelRatio));
    const rtH = Math.max(1, Math.floor(height * pixelRatio));

    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(width, height);

    if (this.composer && this.normalTarget) {
      this.composer.setSize(width, height);
      this.normalTarget.setSize(rtW, rtH);
      this.aoRawTarget?.setSize(rtW, rtH);
      this.aoBlurHTarget?.setSize(rtW, rtH);
      this.aoBlurVTarget?.setSize(rtW, rtH);
      this.ssaoRawMaterial?.uniforms.resolution.value.set(rtW, rtH);
      this.ssaoBlurMaterial?.uniforms.resolution.value.set(rtW, rtH);
    }

    this.requestRender();
  };

  private handlePointerDown = (e: PointerEvent): void => {
    this.downPos.x = e.clientX;
    this.downPos.y = e.clientY;
  };

  private handlePointerUp = (e: PointerEvent): void => {
    const dx = e.clientX - this.downPos.x;
    const dy = e.clientY - this.downPos.y;
    if (dx * dx + dy * dy > 25) return; // Dragged orbit/gizmo, not a click

    const rect = this.renderer.domElement.getBoundingClientRect();
    _pointer.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
    _pointer.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;

    _raycaster.setFromCamera(_pointer, this.camera);

    // 1. Prioritize light helper orbs if helpers are visible
    if (this.showHelpers) {
      const orbs: THREE.Object3D[] = [];
      this.lightEntries.forEach((entry) => {
        if (entry.config.enabled) orbs.push(entry.helperOrb);
      });
      const lightHits = _raycaster.intersectObjects(orbs, false);
      if (lightHits.length > 0) {
        const id = lightHits[0].object.userData.lightId as string;
        this.selectLight(id);
        this.callbacks.onSelectLight(id);
        return;
      }
    }

    // 2. Raycast against model meshes to inspect/edit materials
    if (this.modelRoot) {
      const meshHits = _raycaster.intersectObject(this.modelRoot, true);
      const hitMesh = meshHits.find((h) => h.object instanceof THREE.Mesh)?.object as
        | THREE.Mesh
        | undefined;
      if (hitMesh) {
        this.setSelectedMesh(hitMesh);
        const firstMat = Array.isArray(hitMesh.material)
          ? hitMesh.material[0]
          : hitMesh.material;
        this.callbacks.onSelectMesh(hitMesh.uuid, firstMat?.uuid ?? null);
        return;
      }
    }

    // Clicked empty space -> clear mesh highlight
    this.setSelectedMesh(null);
    this.callbacks.onSelectMesh(null, null);
  };

  private setSelectedMesh(mesh: THREE.Mesh | null): void {
    this.selectedMesh = mesh;
    if (mesh) {
      this.selectionBox.setFromObject(mesh);
      this.selectionBox.visible = true;
    } else {
      this.selectionBox.visible = false;
    }
    this.requestRender();
  }

  private handleContextLost = (e: Event): void => {
    e.preventDefault();
    cancelAnimationFrame(this.rafId);
    window.clearTimeout(this.timeoutId);
    this.callbacks.onContextLost(true);
  };

  private handleContextRestored = (): void => {
    this.callbacks.onContextLost(false);
    this.lastTickTime = performance.now();
    this.startLoop();
  };

  // --- Model loading & normalization ---

  private disposeObject(obj: THREE.Object3D): void {
    obj.traverse((child) => {
      const mesh = child as THREE.Mesh;
      if (mesh.isMesh) {
        mesh.geometry?.dispose();
        const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
        mats.forEach((m) => {
          if (!m) return;
          const std = m as THREE.MeshStandardMaterial;
          std.map?.dispose();
          std.normalMap?.dispose();
          std.roughnessMap?.dispose();
          std.metalnessMap?.dispose();
          std.aoMap?.dispose();
          std.emissiveMap?.dispose();
          m.dispose();
        });
      }
    });
  }

  private normalizeAndMountModel(
    root: THREE.Object3D,
    clips: THREE.AnimationClip[],
    name: string,
    isDemo: boolean,
    sizeBytes?: number,
    restoredFromGlbStudio = false,
  ): { stats: ModelStats; clipEdits: AnimationClipEdit[] } {
    this.isDemoModel = isDemo;
    this.setSelectedMesh(null);

    if (this.modelRoot) {
      this.mixer?.stopAllAction();
      this.modelContainer.remove(this.modelRoot);
      this.disposeObject(this.modelRoot);
      this.modelRoot = null;
    }

    root.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(root);
    const size = box.getSize(_vA);
    const center = box.getCenter(_vB);
    const maxDim = Math.max(size.x, size.y, size.z, 0.001);

    if (!isDemo) {
      const targetSize = 2.4;
      const scale = targetSize / maxDim;
      root.scale.multiplyScalar(scale);
      root.position.set(-center.x * scale, -box.min.y * scale, -center.z * scale);
      root.updateMatrixWorld(true);
    }

    let vertices = 0;
    let triangles = 0;
    let meshes = 0;
    const matSet = new Set<THREE.Material>();
    let hasEmbeddedAoMap = false;

    root.traverse((obj) => {
      const mesh = obj as THREE.Mesh;
      if (!mesh.isMesh) return;
      meshes++;
      const pos = mesh.geometry?.getAttribute('position');
      if (pos) vertices += pos.count;
      if (mesh.geometry?.index) triangles += mesh.geometry.index.count / 3;
      else if (pos) triangles += pos.count / 3;

      const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
      let isTransmissive = false;
      mats.forEach((m) => {
        if (!m) return;
        matSet.add(m);
        const std = m as THREE.MeshPhysicalMaterial;
        if (std.aoMap) hasEmbeddedAoMap = true;
        if (std.transparent && std.transmission && std.transmission > 0.5) {
          isTransmissive = true;
        }
      });

      mesh.castShadow = !isTransmissive;
      mesh.receiveShadow = !isTransmissive;
    });

    const fittedBox = new THREE.Box3().setFromObject(root);
    const fittedSize = fittedBox.getSize(_vA);
    const footprint = Math.max(fittedSize.x, fittedSize.z, 1.0) * 1.9;
    this.contactShadowMesh.scale.set(footprint / 4.2, footprint / 4.2, 1);

    this.modelRoot = root;
    this.modelContainer.add(root);

    const targetY = Math.max(fittedSize.y * 0.48, 0.5);
    const fitDist = Math.max(fittedSize.x, fittedSize.y, fittedSize.z, 1.5) * 2.25;
    this.controls.target.set(0, targetY, 0);
    this.camera.position.set(fitDist * 0.78, targetY + fitDist * 0.44, fitDist * 0.96);
    this.controls.update();

    this.sourceClips.clear();
    this.mixer = new THREE.AnimationMixer(root);
    this.activeAction = null;
    this.activeClipEdit = null;
    this.activeBakedClip = null;

    const clipEdits: AnimationClipEdit[] = clips.map((clip, i) => {
      const id = `clip-${i}-${clip.name || 'anim'}`;
      this.sourceClips.set(id, clip);
      return {
        id,
        name: clip.name || `Animation ${i + 1}`,
        originalDuration: Math.max(clip.duration, 0.05),
        trimStart: 0,
        trimEnd: Math.max(clip.duration, 0.05),
        speed: 1,
        loopMode: 'repeat',
        reverse: false,
        included: true,
        isProcedural: false,
        trackCount: clip.tracks.length,
      };
    });

    this.applyMaterialAO(this.aoSettings.materialAoIntensity);
    this.requestRender();

    return {
      stats: {
        name,
        vertices,
        triangles: Math.round(triangles),
        meshes,
        materials: matSet.size,
        hasEmbeddedAoMap,
        clipCount: clipEdits.length,
        sizeBytes,
        isDemo,
        restoredFromGlbStudio,
      },
      clipEdits,
    };
  }

  loadDefaultModel(): { stats: ModelStats; clipEdits: AnimationClipEdit[] } {
    const bundle = buildDefaultStudioModel(
      this.renderer.capabilities.getMaxAnisotropy(),
      this.isSoftwareGl,
    );
    return this.normalizeAndMountModel(
      bundle.scene,
      bundle.animations,
      'studio-gimbal.glb',
      true,
    );
  }

  async loadGLBFile(file: File): Promise<{
    stats: ModelStats;
    clipEdits: AnimationClipEdit[];
    importedLights: LightConfig[];
    studioExtras: GlbStudioExtras | null;
    customJson: CustomEmbeddedJson | null;
  }> {
    const parsed = await parseGLBFile(file);
    const { stats, clipEdits } = this.normalizeAndMountModel(
      parsed.gltf.scene,
      parsed.gltf.animations,
      file.name,
      false,
      parsed.sizeBytes,
      Boolean(parsed.studioExtras),
    );
    return {
      stats,
      clipEdits,
      importedLights: parsed.importedLights,
      studioExtras: parsed.studioExtras,
      customJson: parsed.customJson,
    };
  }

  // --- Unity-style Material Inspection & Editing ---

  private findMaterialAndMeshes(materialUuid: string): {
    material: THREE.MeshStandardMaterial | null;
    meshes: THREE.Mesh[];
  } {
    const meshes: THREE.Mesh[] = [];
    let found: THREE.MeshStandardMaterial | null = null;
    if (!this.modelRoot) return { material: null, meshes };

    this.modelRoot.traverse((obj) => {
      if (!(obj instanceof THREE.Mesh)) return;
      const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
      for (const m of mats) {
        if (m && m.uuid === materialUuid) {
          meshes.push(obj);
          if (!found && m instanceof THREE.MeshStandardMaterial) {
            found = m;
          }
        }
      }
    });
    return { material: found, meshes };
  }

  getSceneMaterials(): SceneMaterialSummary[] {
    if (!this.modelRoot) return [];
    const map = new Map<string, { mat: THREE.MeshStandardMaterial; count: number }>();

    this.modelRoot.traverse((obj) => {
      if (!(obj instanceof THREE.Mesh)) return;
      const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
      for (const m of mats) {
        if (!(m instanceof THREE.MeshStandardMaterial)) continue;
        const entry = map.get(m.uuid);
        if (entry) entry.count++;
        else map.set(m.uuid, { mat: m, count: 1 });
      }
    });

    return Array.from(map.values()).map(({ mat, count }, idx) => ({
      uuid: mat.uuid,
      name: mat.name || `Material ${idx + 1}`,
      color: `#${mat.color.getHexString()}`,
      meshCount: count,
    }));
  }

  getMaterialSnapshot(materialUuid: string, preferredMeshUuid?: string | null): MaterialSnapshot | null {
    const { material, meshes } = this.findMaterialAndMeshes(materialUuid);
    if (!material) return null;

    const mesh =
      meshes.find((m) => m.uuid === preferredMeshUuid) ?? meshes[0] ?? null;
    const isPhysical = material instanceof THREE.MeshPhysicalMaterial;
    const hasUv1 = Boolean(mesh?.geometry?.getAttribute('uv1'));

    // Grab tiling/offset/flipY from the first assigned texture or default
    const sampleTex =
      TEXTURE_CHANNELS.map((ch) => material[ch] as THREE.Texture | null).find(Boolean) ?? null;

    const textures = {} as Record<MaterialTextureChannel, MaterialTextureInfo | null>;
    for (const ch of TEXTURE_CHANNELS) {
      const tex = material[ch] as THREE.Texture | null;
      if (tex) {
        textures[ch] = {
          name: (tex.userData?._fileName as string) || tex.name || ch,
          previewUrl: getTexturePreviewUrl(tex),
          flipY: tex.flipY,
        };
      } else {
        textures[ch] = null;
      }
    }

    return {
      uuid: material.uuid,
      name: material.name || 'Unnamed Material',
      meshUuid: mesh?.uuid ?? null,
      meshName: mesh?.name || (meshes[0]?.name || 'Mesh'),
      isShared: meshes.length > 1,
      isPhysical,
      hasUv1,
      color: `#${material.color.getHexString()}`,
      metalness: material.metalness,
      roughness: material.roughness,
      normalScale: material.normalScale ? material.normalScale.x : 1,
      aoMapIntensity: material.aoMapIntensity,
      emissive: `#${material.emissive.getHexString()}`,
      emissiveIntensity: material.emissiveIntensity,
      opacity: material.opacity,
      alphaTest: material.alphaTest,
      transparent: material.transparent,
      doubleSided: material.side === THREE.DoubleSide,
      clearcoat: isPhysical ? material.clearcoat : 0,
      clearcoatRoughness: isPhysical ? material.clearcoatRoughness : 0,
      tilingX: sampleTex ? sampleTex.repeat.x : 1,
      tilingY: sampleTex ? sampleTex.repeat.y : 1,
      offsetX: sampleTex ? sampleTex.offset.x : 0,
      offsetY: sampleTex ? sampleTex.offset.y : 0,
      flipY: sampleTex ? sampleTex.flipY : !this.isDemoModel ? false : true,
      textures,
    };
  }

  selectMaterialByUuid(materialUuid: string): MaterialSnapshot | null {
    const { meshes } = this.findMaterialAndMeshes(materialUuid);
    if (meshes.length > 0) {
      this.setSelectedMesh(meshes[0]);
    }
    return this.getMaterialSnapshot(materialUuid, meshes[0]?.uuid ?? null);
  }

  updateMaterial(materialUuid: string, patch: MaterialPatch): MaterialSnapshot | null {
    const { material, meshes } = this.findMaterialAndMeshes(materialUuid);
    if (!material) return null;

    if (patch.name !== undefined) material.name = patch.name;
    if (patch.color !== undefined) material.color.set(patch.color);
    if (patch.metalness !== undefined) material.metalness = patch.metalness;
    if (patch.roughness !== undefined) material.roughness = patch.roughness;
    if (patch.normalScale !== undefined) {
      material.normalScale.set(patch.normalScale, patch.normalScale);
    }
    if (patch.aoMapIntensity !== undefined) {
      material.aoMapIntensity = patch.aoMapIntensity;
    }
    if (patch.emissive !== undefined) material.emissive.set(patch.emissive);
    if (patch.emissiveIntensity !== undefined) {
      material.emissiveIntensity = patch.emissiveIntensity;
    }
    if (patch.opacity !== undefined) material.opacity = patch.opacity;
    if (patch.alphaTest !== undefined) {
      material.alphaTest = patch.alphaTest;
      material.needsUpdate = true;
    }
    if (patch.transparent !== undefined) {
      material.transparent = patch.transparent;
      material.depthWrite = !patch.transparent || material.opacity > 0.99;
      material.needsUpdate = true;
    }
    if (patch.doubleSided !== undefined) {
      material.side = patch.doubleSided ? THREE.DoubleSide : THREE.FrontSide;
      material.needsUpdate = true;
    }
    if (material instanceof THREE.MeshPhysicalMaterial) {
      if (patch.clearcoat !== undefined) material.clearcoat = patch.clearcoat;
      if (patch.clearcoatRoughness !== undefined) {
        material.clearcoatRoughness = patch.clearcoatRoughness;
      }
    }

    // Apply tiling, offset, or flipY uniformly across all assigned texture slots
    const transformChanged =
      patch.tilingX !== undefined ||
      patch.tilingY !== undefined ||
      patch.offsetX !== undefined ||
      patch.offsetY !== undefined ||
      patch.flipY !== undefined;

    if (transformChanged) {
      for (const ch of TEXTURE_CHANNELS) {
        const tex = material[ch] as THREE.Texture | null;
        if (!tex) continue;
        if (patch.tilingX !== undefined || patch.tilingY !== undefined) {
          tex.repeat.set(
            patch.tilingX ?? tex.repeat.x,
            patch.tilingY ?? tex.repeat.y,
          );
          tex.wrapS = THREE.RepeatWrapping;
          tex.wrapT = THREE.RepeatWrapping;
        }
        if (patch.offsetX !== undefined || patch.offsetY !== undefined) {
          tex.offset.set(
            patch.offsetX ?? tex.offset.x,
            patch.offsetY ?? tex.offset.y,
          );
        }
        if (patch.flipY !== undefined) {
          tex.flipY = patch.flipY;
        }
        tex.needsUpdate = true;
      }
    }

    material.needsUpdate = true;
    this.requestRender();
    return this.getMaterialSnapshot(materialUuid, meshes[0]?.uuid ?? null);
  }

  async uploadMaterialTexture(
    materialUuid: string,
    channel: MaterialTextureChannel,
    file: File,
  ): Promise<MaterialSnapshot | null> {
    const { material, meshes } = this.findMaterialAndMeshes(materialUuid);
    if (!material) return null;

    // Read as DataURL so GLTFExporter can always draw & embed the texture bytes cleanly
    const dataUrl = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result));
      reader.onerror = () => reject(new Error('Failed to read texture file.'));
      reader.readAsDataURL(file);
    });

    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.crossOrigin = 'anonymous';
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Unsupported or corrupted image file.'));
      el.src = dataUrl;
    });

    const prevTex = material[channel] as THREE.Texture | null;
    const otherTex =
      prevTex ??
      TEXTURE_CHANNELS.map((ch) => material[ch] as THREE.Texture | null).find(Boolean) ??
      null;

    const tex = new THREE.Texture(img);
    tex.name = file.name;
    tex.userData._fileName = file.name;
    tex.userData._previewUrl = dataUrl;
    tex.colorSpace =
      channel === 'map' || channel === 'emissiveMap'
        ? THREE.SRGBColorSpace
        : THREE.NoColorSpace;
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.copy(otherTex ? otherTex.repeat : new THREE.Vector2(1, 1));
    tex.offset.copy(otherTex ? otherTex.offset : new THREE.Vector2(0, 0));
    tex.flipY = otherTex ? otherTex.flipY : this.isDemoModel;
    tex.anisotropy = Math.min(this.renderer.capabilities.getMaxAnisotropy(), 8);

    // Ensure AO map renders and exports cleanly even if mesh only has uv (channel 0)
    if (channel === 'aoMap') {
      const hasUv1 = meshes.some((m) => Boolean(m.geometry?.getAttribute('uv1')));
      tex.channel = hasUv1 ? 1 : 0;
    }

    tex.needsUpdate = true;
    if (prevTex) prevTex.dispose();

    material[channel] = tex;

    // Auto-set neutral white albedo tint when user drops a Base Map onto dark default? No, keep user control,
    // just gently boost emissiveIntensity if user uploads an emissive map onto intensity 0.
    if (channel === 'emissiveMap' && material.emissiveIntensity === 0) {
      material.emissive.set('#ffffff');
      material.emissiveIntensity = 1.0;
    }
    if (channel === 'aoMap' && material.aoMapIntensity === 0) {
      material.aoMapIntensity = 1.0;
    }

    material.needsUpdate = true;
    this.requestRender();
    return this.getMaterialSnapshot(materialUuid, meshes[0]?.uuid ?? null);
  }

  clearMaterialTexture(
    materialUuid: string,
    channel: MaterialTextureChannel,
  ): MaterialSnapshot | null {
    const { material, meshes } = this.findMaterialAndMeshes(materialUuid);
    if (!material) return null;
    const prev = material[channel] as THREE.Texture | null;
    if (prev) {
      prev.dispose();
      material[channel] = null;
      material.needsUpdate = true;
      this.requestRender();
    }
    return this.getMaterialSnapshot(materialUuid, meshes[0]?.uuid ?? null);
  }

  makeMaterialUniqueForSelectedMesh(): MaterialSnapshot | null {
    if (!this.selectedMesh) return null;
    const mesh = this.selectedMesh;
    if (Array.isArray(mesh.material)) {
      const cloned = mesh.material[0].clone();
      cloned.name = `${cloned.name || 'Material'} (Copy)`;
      mesh.material[0] = cloned;
      this.requestRender();
      return this.getMaterialSnapshot(cloned.uuid, mesh.uuid);
    }
    const cloned = mesh.material.clone();
    cloned.name = `${cloned.name || 'Material'} (Copy)`;
    mesh.material = cloned;
    this.requestRender();
    return this.getMaterialSnapshot(cloned.uuid, mesh.uuid);
  }

  // --- Lights Management ---

  syncLights(lights: LightConfig[]): void {
    const incomingIds = new Set(lights.map((l) => l.id));

    this.lightEntries.forEach((entry, id) => {
      if (!incomingIds.has(id)) {
        if (this.selectedLightId === id) {
          this.transformControls.detach();
          this.selectedLightId = null;
        }
        this.disposeLightEntry(entry);
        this.lightEntries.delete(id);
      }
    });

    for (const cfg of lights) {
      let entry = this.lightEntries.get(cfg.id);
      if (!entry || entry.config.type !== cfg.type) {
        if (entry) {
          this.disposeLightEntry(entry);
        }
        entry = this.createLightEntry(cfg);
        this.lightEntries.set(cfg.id, entry);
      } else {
        entry.config = {
          ...cfg,
          position: [...cfg.position] as Vec3,
          target: [...cfg.target] as Vec3,
        };
      }

      const l = entry.light;
      l.visible = cfg.enabled;
      l.color.set(cfg.color);
      l.intensity = cfg.intensity;
      l.position.set(cfg.position[0], cfg.position[1], cfg.position[2]);
      l.castShadow = this.shadowSettings.enabled && cfg.castShadow && cfg.enabled;

      if (l instanceof THREE.DirectionalLight) {
        if (entry.targetObj) {
          entry.targetObj.position.set(cfg.target[0], cfg.target[1], cfg.target[2]);
        }
        this.applyShadowConfigToLight(l);
      } else if (l instanceof THREE.SpotLight) {
        l.distance = cfg.distance;
        l.angle = cfg.angle;
        l.penumbra = cfg.penumbra;
        if (entry.targetObj) {
          entry.targetObj.position.set(cfg.target[0], cfg.target[1], cfg.target[2]);
        }
        this.applyShadowConfigToLight(l);
      } else if (l instanceof THREE.PointLight) {
        l.distance = cfg.distance;
        this.applyShadowConfigToLight(l);
      }

      const isDraggingThis =
        this.transformControls.dragging && this.selectedLightId === cfg.id;
      if (!isDraggingThis) {
        entry.helperOrb.position.set(cfg.position[0], cfg.position[1], cfg.position[2]);
      }
      const orbMat = entry.helperOrb.material as THREE.MeshBasicMaterial;
      orbMat.color.set(cfg.color);
      orbMat.opacity = cfg.enabled ? (this.selectedLightId === cfg.id ? 1.0 : 0.72) : 0.25;
      entry.helperOrb.scale.setScalar(this.selectedLightId === cfg.id ? 1.35 : 1.0);
      this.updateHelperLine(entry);
    }

    this.attachGizmoIfNeeded();
    this.requestRender();
  }

  private disposeLightEntry(entry: LightEntry): void {
    this.scene.remove(entry.light);
    if (entry.targetObj) this.scene.remove(entry.targetObj);
    this.helpersRoot.remove(entry.helperGroup);
    entry.helperOrb.geometry.dispose();
    (entry.helperOrb.material as THREE.Material).dispose();
    if (entry.helperLine) {
      entry.helperLine.geometry.dispose();
      (entry.helperLine.material as THREE.Material).dispose();
    }
    if (entry.helperRangeGroup) {
      entry.helperRangeGroup.traverse((obj) => {
        if (obj instanceof THREE.Line || obj instanceof THREE.LineSegments || obj instanceof THREE.LineLoop) {
          obj.geometry.dispose();
          (obj.material as THREE.Material).dispose();
        }
      });
    }
  }

  private createCircleLoop(radius: number, color: string, opacity: number, axis: 'xy' | 'xz' | 'yz'): THREE.LineLoop {
    const segments = 48;
    const pts: THREE.Vector3[] = [];
    for (let i = 0; i < segments; i++) {
      const a = (i / segments) * Math.PI * 2;
      const c = Math.cos(a) * radius;
      const s = Math.sin(a) * radius;
      if (axis === 'xy') pts.push(new THREE.Vector3(c, s, 0));
      else if (axis === 'xz') pts.push(new THREE.Vector3(c, 0, s));
      else pts.push(new THREE.Vector3(0, c, s));
    }
    const geo = new THREE.BufferGeometry().setFromPoints(pts);
    const mat = new THREE.LineBasicMaterial({ color, transparent: true, opacity });
    return new THREE.LineLoop(geo, mat);
  }

  private createLightEntry(cfg: LightConfig): LightEntry {
    let light: THREE.DirectionalLight | THREE.PointLight | THREE.SpotLight;
    let targetObj: THREE.Object3D | undefined;

    if (cfg.type === 'directional') {
      const dl = new THREE.DirectionalLight(cfg.color, cfg.intensity);
      targetObj = new THREE.Object3D();
      targetObj.position.set(cfg.target[0], cfg.target[1], cfg.target[2]);
      this.scene.add(targetObj);
      dl.target = targetObj;
      light = dl;
    } else if (cfg.type === 'spot') {
      const sl = new THREE.SpotLight(
        cfg.color,
        cfg.intensity,
        cfg.distance,
        cfg.angle,
        cfg.penumbra,
        2,
      );
      targetObj = new THREE.Object3D();
      targetObj.position.set(cfg.target[0], cfg.target[1], cfg.target[2]);
      this.scene.add(targetObj);
      sl.target = targetObj;
      light = sl;
    } else {
      // PointLight is strictly omnidirectional — no target, emits uniformly from center
      light = new THREE.PointLight(cfg.color, cfg.intensity, cfg.distance, 2);
    }

    this.scene.add(light);

    const helperGroup = new THREE.Group();
    const orbGeo = new THREE.SphereGeometry(cfg.type === 'point' ? 0.14 : 0.16, 16, 12);
    const orbMat = new THREE.MeshBasicMaterial({
      color: cfg.color,
      transparent: true,
      opacity: 0.9,
      depthTest: true,
    });
    const helperOrb = new THREE.Mesh(orbGeo, orbMat);
    helperOrb.userData.lightId = cfg.id;
    helperOrb.position.set(cfg.position[0], cfg.position[1], cfg.position[2]);
    helperGroup.add(helperOrb);

    let helperLine: THREE.Line | undefined;
    let helperRangeGroup: THREE.Group | undefined;
    let helperRangeRingGroup: THREE.Group | undefined;

    if (cfg.type === 'directional' || cfg.type === 'spot') {
      const lineGeo = new THREE.BufferGeometry().setFromPoints([
        new THREE.Vector3(cfg.position[0], cfg.position[1], cfg.position[2]),
        new THREE.Vector3(cfg.target[0], cfg.target[1], cfg.target[2]),
      ]);
      const lineMat = new THREE.LineBasicMaterial({
        color: cfg.color,
        transparent: true,
        opacity: 0.35,
      });
      helperLine = new THREE.Line(lineGeo, lineMat);
      helperGroup.add(helperLine);
    } else {
      // Unity-style omnidirectional bulb rays + 3 orthogonal spherical range rings
      helperRangeGroup = new THREE.Group();
      helperRangeGroup.position.set(cfg.position[0], cfg.position[1], cfg.position[2]);

      const rayPts: THREE.Vector3[] = [];
      const rIn = 0.21;
      const rOut = 0.38;
      const dirs: Vec3[] = [
        [1, 0, 0], [-1, 0, 0],
        [0, 1, 0], [0, -1, 0],
        [0, 0, 1], [0, 0, -1],
        [0.707, 0.707, 0], [-0.707, 0.707, 0],
        [0.707, -0.707, 0], [-0.707, -0.707, 0],
        [0, 0.707, 0.707], [0, 0.707, -0.707],
        [0, -0.707, 0.707], [0, -0.707, -0.707],
      ];
      for (const d of dirs) {
        rayPts.push(new THREE.Vector3(d[0] * rIn, d[1] * rIn, d[2] * rIn));
        rayPts.push(new THREE.Vector3(d[0] * rOut, d[1] * rOut, d[2] * rOut));
      }
      const rayGeo = new THREE.BufferGeometry().setFromPoints(rayPts);
      const rayMat = new THREE.LineBasicMaterial({
        color: cfg.color,
        transparent: true,
        opacity: 0.65,
      });
      const rays = new THREE.LineSegments(rayGeo, rayMat);
      helperRangeGroup.add(rays);

      // 3 orthogonal unit-radius circles scaled to point light range when selected
      helperRangeRingGroup = new THREE.Group();
      helperRangeRingGroup.add(this.createCircleLoop(1, cfg.color, 0.28, 'xy'));
      helperRangeRingGroup.add(this.createCircleLoop(1, cfg.color, 0.28, 'xz'));
      helperRangeRingGroup.add(this.createCircleLoop(1, cfg.color, 0.28, 'yz'));
      helperRangeGroup.add(helperRangeRingGroup);

      helperGroup.add(helperRangeGroup);
    }

    this.helpersRoot.add(helperGroup);

    return {
      config: {
        ...cfg,
        position: [...cfg.position] as Vec3,
        target: [...cfg.target] as Vec3,
      },
      light,
      targetObj,
      helperOrb,
      helperLine,
      helperRangeGroup,
      helperRangeRingGroup,
      helperGroup,
    };
  }

  private updateHelperLine(entry: LightEntry): void {
    const isSelected = this.selectedLightId === entry.config.id;
    if (entry.helperLine) {
      const posAttr = entry.helperLine.geometry.getAttribute('position') as THREE.BufferAttribute;
      posAttr.setXYZ(0, entry.config.position[0], entry.config.position[1], entry.config.position[2]);
      posAttr.setXYZ(1, entry.config.target[0], entry.config.target[1], entry.config.target[2]);
      posAttr.needsUpdate = true;
      const lineMat = entry.helperLine.material as THREE.LineBasicMaterial;
      lineMat.color.set(entry.config.color);
      lineMat.opacity = isSelected ? 0.72 : 0.28;
      entry.helperLine.visible = entry.config.enabled;
    }
    if (entry.helperRangeGroup) {
      entry.helperRangeGroup.position.set(
        entry.config.position[0],
        entry.config.position[1],
        entry.config.position[2],
      );
      entry.helperRangeGroup.visible = entry.config.enabled;
      entry.helperRangeGroup.children.forEach((child) => {
        if (child instanceof THREE.LineSegments) {
          const mat = child.material as THREE.LineBasicMaterial;
          mat.color.set(entry.config.color);
          mat.opacity = isSelected ? 0.9 : 0.45;
        }
      });
      if (entry.helperRangeRingGroup) {
        const showRing = entry.config.enabled && isSelected && entry.config.distance > 0;
        entry.helperRangeRingGroup.visible = showRing;
        if (showRing) {
          const r = Math.min(entry.config.distance, 18);
          entry.helperRangeRingGroup.scale.setScalar(r);
          entry.helperRangeRingGroup.children.forEach((ring) => {
            if (ring instanceof THREE.LineLoop) {
              (ring.material as THREE.LineBasicMaterial).color.set(entry.config.color);
            }
          });
        }
      }
    }
  }

  private applyShadowConfigToLight(
    light: THREE.DirectionalLight | THREE.PointLight | THREE.SpotLight,
  ): void {
    const s = this.shadowSettings;
    const mapSize = this.isSoftwareGl ? Math.min(s.mapSize, 1024) : s.mapSize;
    if (light.shadow.mapSize.width !== mapSize) {
      light.shadow.mapSize.set(mapSize, mapSize);
      light.shadow.map?.dispose();
      light.shadow.map = null;
    }
    light.shadow.bias = s.bias;
    light.shadow.normalBias = s.normalBias;
    light.shadow.radius = s.radius;

    if (light instanceof THREE.DirectionalLight) {
      const cam = light.shadow.camera;
      const d = 4.6;
      cam.left = -d;
      cam.right = d;
      cam.top = d;
      cam.bottom = -d;
      cam.near = 0.5;
      cam.far = 28;
      cam.updateProjectionMatrix();
    } else if (light instanceof THREE.SpotLight) {
      light.shadow.camera.near = 0.5;
      light.shadow.camera.far = 28;
      light.shadow.camera.updateProjectionMatrix();
    } else {
      light.shadow.camera.near = 0.1;
      light.shadow.camera.far = Math.max(light.distance > 0 ? light.distance : 24, 6);
      light.shadow.camera.updateProjectionMatrix();
    }
  }

  selectLight(id: string | null): void {
    this.selectedLightId = id;
    this.lightEntries.forEach((entry, entryId) => {
      const selected = entryId === id;
      entry.helperOrb.scale.setScalar(selected ? 1.3 : 1.0);
      (entry.helperOrb.material as THREE.MeshBasicMaterial).opacity = entry.config.enabled
        ? selected
          ? 1.0
          : 0.72
        : 0.25;
      this.updateHelperLine(entry);
    });
    this.attachGizmoIfNeeded();
    this.requestRender();
  }

  setShowHelpers(visible: boolean): void {
    this.showHelpers = visible;
    this.helpersRoot.visible = visible;
    this.attachGizmoIfNeeded();
    this.requestRender();
  }

  setGizmoMode(mode: GizmoMode): void {
    this.gizmoMode = mode;
    if (mode !== 'off') {
      this.transformControls.setMode('translate');
    }
    this.attachGizmoIfNeeded();
    this.requestRender();
  }

  private attachGizmoIfNeeded(): void {
    if (!this.showHelpers || this.gizmoMode === 'off' || !this.selectedLightId) {
      this.transformControls.detach();
      return;
    }
    const entry = this.lightEntries.get(this.selectedLightId);
    if (!entry || !entry.config.enabled) {
      this.transformControls.detach();
      return;
    }
    this.transformControls.attach(entry.helperOrb);
  }

  applyEnvironment(env: EnvironmentSettings): void {
    const bg = new THREE.Color(env.backgroundColor);
    this.scene.background = bg;
    if (this.scene.fog instanceof THREE.Fog) {
      this.scene.fog.color.copy(bg);
    }
    this.renderer.toneMappingExposure = env.exposure;
    this.scene.environmentIntensity = env.envIntensity;
    this.hemiLight.color.set(env.hemiSkyColor);
    this.hemiLight.groundColor.set(env.hemiGroundColor);
    this.hemiLight.intensity = env.hemiIntensity;
    this.requestRender();
  }

  applyShadows(shadows: ShadowSettings): void {
    this.shadowSettings = { ...shadows };
    this.renderer.shadowMap.enabled = shadows.enabled;
    this.renderer.shadowMap.needsUpdate = true;

    this.groundMesh.visible = shadows.showGround;
    (this.groundMesh.material as THREE.ShadowMaterial).opacity = shadows.groundOpacity;
    this.contactShadowMesh.visible = shadows.showGround;
    (this.contactShadowMesh.material as THREE.MeshBasicMaterial).opacity =
      shadows.groundOpacity * 0.85;
    this.gridMesh.visible = shadows.showGrid;

    this.lightEntries.forEach((entry) => {
      entry.light.castShadow =
        shadows.enabled && entry.config.castShadow && entry.config.enabled;
      this.applyShadowConfigToLight(entry.light);
    });
    this.requestRender();
  }

  applyAO(ao: AOSettings): void {
    this.aoSettings = { ...ao };
    this.syncAOUniforms();
    this.applyMaterialAO(ao.materialAoIntensity);
    this.requestRender();
  }

  private applyMaterialAO(intensity: number): void {
    if (!this.modelRoot) return;
    this.modelRoot.traverse((obj) => {
      if (!(obj instanceof THREE.Mesh)) return;
      const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
      mats.forEach((m) => {
        if (m instanceof THREE.MeshStandardMaterial && m.aoMap) {
          m.aoMapIntensity = intensity;
        }
      });
    });
  }

  bakeVertexAO(strength: number, radius: number): number {
    if (!this.modelRoot) return 0;
    const count = bakeCreviceAO(this.modelRoot, strength, radius);
    this.requestRender();
    return count;
  }

  bakeShadowsAndAO(lights: LightConfig[]): number {
    if (!this.modelRoot) return 0;
    const count = bakeSceneShadowsAndAO(this.modelRoot, {
      lights,
      bakeAO: true,
      aoStrength: this.aoSettings.bakedAoStrength,
      aoRadius: this.aoSettings.bakedAoRadius,
      bakeShadows: this.shadowSettings.enabled,
      shadowsEnabled: this.shadowSettings.enabled,
      shadowRadius: this.shadowSettings.radius,
    });
    this.requestRender();
    return count;
  }

  clearVertexAO(): void {
    if (!this.modelRoot) return;
    clearBakedAO(this.modelRoot);
    this.requestRender();
  }

  addProceduralClip(
    type: ProceduralMotionType,
    label: string,
    duration = 4,
    amplitude = 1,
  ): AnimationClipEdit | null {
    if (!this.modelRoot) return null;
    const id = `proc-${type}-${Date.now()}`;
    const clip = createProceduralClip(
      this.modelRoot.name || 'ModelRoot',
      this.modelRoot.position,
      this.modelRoot.quaternion,
      this.modelRoot.scale,
      type,
      duration,
      amplitude,
      label,
    );
    this.sourceClips.set(id, clip);
    return {
      id,
      name: label,
      originalDuration: duration,
      trimStart: 0,
      trimEnd: duration,
      speed: 1,
      loopMode: 'repeat',
      reverse: false,
      included: true,
      isProcedural: true,
      proceduralType: type,
      proceduralAmplitude: amplitude,
      trackCount: clip.tracks.length,
    };
  }

  removeClip(id: string): void {
    this.sourceClips.delete(id);
    if (this.activeClipEdit?.id === id) {
      this.mixer?.stopAllAction();
      this.activeAction = null;
      this.activeClipEdit = null;
      this.activeBakedClip = null;
      this.requestRender();
    }
  }

  playClipEdit(edit: AnimationClipEdit | null, preserveTime = false): void {
    if (!this.mixer || !this.modelRoot) return;
    const prevTime = preserveTime ? this.animTime : 0;

    if (!edit) {
      this.mixer.stopAllAction();
      this.activeAction = null;
      this.activeClipEdit = null;
      this.activeBakedClip = null;
      this.animTime = 0;
      this.callbacks.onAnimationTime(0, 0);
      this.requestRender();
      return;
    }

    let source = this.sourceClips.get(edit.id);
    if (!source && edit.isProcedural && edit.proceduralType) {
      source = createProceduralClip(
        this.modelRoot.name || 'ModelRoot',
        this.modelRoot.position,
        this.modelRoot.quaternion,
        this.modelRoot.scale,
        edit.proceduralType,
        edit.originalDuration,
        edit.proceduralAmplitude ?? 1,
        edit.name,
      );
      this.sourceClips.set(edit.id, source);
    }
    if (!source) return;

    this.mixer.stopAllAction();
    const baked = bakeClipEdits(source, edit);
    this.activeBakedClip = baked;
    this.activeClipEdit = edit;

    const action = this.mixer.clipAction(baked);
    action.reset();
    action.setLoop(edit.loopMode === 'once' ? THREE.LoopOnce : THREE.LoopRepeat, Infinity);
    action.clampWhenFinished = edit.loopMode === 'once';
    action.time = THREE.MathUtils.clamp(prevTime, 0, Math.max(baked.duration - 0.001, 0));
    action.play();
    this.activeAction = action;
    this.animTime = action.time;

    this.mixer.update(0);
    this.callbacks.onAnimationTime(this.animTime, baked.duration);
    this.requestRender();
  }

  setPlaying(playing: boolean): void {
    if (this.isPlaying === playing) return;
    this.isPlaying = playing;
    if (playing) {
      this.lastTickTime = performance.now();
      this.startLoop();
    } else {
      cancelAnimationFrame(this.rafId);
      window.clearTimeout(this.timeoutId);
      this.requestRender();
    }
  }

  scrubTo(timeSeconds: number): void {
    if (!this.mixer || !this.activeAction || !this.activeBakedClip) return;
    const dur = Math.max(this.activeBakedClip.duration, 0.001);
    const clamped = THREE.MathUtils.clamp(timeSeconds, 0, dur);
    this.activeAction.time = clamped;
    this.animTime = clamped;
    this.mixer.update(0);
    this.callbacks.onAnimationTime(clamped, dur);
    this.requestRender();
  }

  stopAnimation(): void {
    this.setPlaying(false);
    this.scrubTo(0);
  }

  resetCamera(): void {
    this.camera.position.set(4.1, 2.75, 5.1);
    this.controls.target.set(0, 1.05, 0);
    this.controls.update();
    this.requestRender();
  }

  getCameraState(): CameraState {
    return {
      position: [
        Number(this.camera.position.x.toFixed(3)),
        Number(this.camera.position.y.toFixed(3)),
        Number(this.camera.position.z.toFixed(3)),
      ],
      target: [
        Number(this.controls.target.x.toFixed(3)),
        Number(this.controls.target.y.toFixed(3)),
        Number(this.controls.target.z.toFixed(3)),
      ],
    };
  }

  setCameraState(cam: CameraState): void {
    this.camera.position.set(cam.position[0], cam.position[1], cam.position[2]);
    this.controls.target.set(cam.target[0], cam.target[1], cam.target[2]);
    this.controls.update();
    this.requestRender();
  }

  captureThumbnail(width = 320, height = 200): string | null {
    if (this.disposed) return null;
    try {
      const prevHelpers = this.helpersRoot.visible;
      const prevSel = this.selectionBox.visible;
      const tcHelper = this.transformControls.getHelper();
      const prevTc = tcHelper.visible;

      this.helpersRoot.visible = false;
      this.selectionBox.visible = false;
      tcHelper.visible = false;

      // Render directly into the drawing buffer right before reading pixels
      this.renderer.render(this.scene, this.camera);

      const src = this.renderer.domElement;
      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext('2d');
      let dataUrl: string | null = null;
      if (ctx) {
        const srcAspect = src.width / Math.max(src.height, 1);
        const dstAspect = width / height;
        let sx = 0;
        let sy = 0;
        let sw = src.width;
        let sh = src.height;
        if (srcAspect > dstAspect) {
          sw = src.height * dstAspect;
          sx = (src.width - sw) / 2;
        } else {
          sh = src.width / dstAspect;
          sy = (src.height - sh) / 2;
        }
        ctx.drawImage(src, sx, sy, sw, sh, 0, 0, width, height);
        dataUrl = canvas.toDataURL('image/jpeg', 0.78);
      }

      this.helpersRoot.visible = prevHelpers;
      this.selectionBox.visible = prevSel;
      tcHelper.visible = prevTc;
      this.requestRender();
      return dataUrl;
    } catch {
      return null;
    }
  }

  async createProjectSnapshot(
    lights: LightConfig[],
    clipEdits: AnimationClipEdit[],
    extras: GlbStudioExtras,
    fileName: string,
  ): Promise<{ buffer: ArrayBuffer; byteLength: number; thumbnailDataUrl: string | null }> {
    if (!this.modelRoot) {
      throw new Error('No 3D model is currently loaded.');
    }

    const thumbnailDataUrl = this.captureThumbnail(320, 200);
    const fullExtras: GlbStudioExtras = {
      ...extras,
      camera: this.getCameraState(),
    };

    const wasPlaying = this.isPlaying;
    const savedTime = this.animTime;
    const prevSelVis = this.selectionBox.visible;
    this.selectionBox.visible = false;
    this.setPlaying(false);
    if (this.mixer && this.activeAction) {
      this.activeAction.time = 0;
      this.mixer.update(0);
    }

    try {
      const res = await exportSceneToGLB({
        modelRoot: this.modelRoot,
        groundMesh: this.groundMesh,
        lights,
        sourceClips: this.sourceClips,
        clipEdits,
        extras: fullExtras,
        options: {
          fileName,
          embedLights: true,
          embedEffectsExtras: true,
          // Keep untrimmed source clips & unbaked vertex colors so reopening stays editable
          bakeAnimationEdits: false,
          includeGroundPlane: false,
          bakeAoOnExport: false,
          bakeShadowsOnExport: false,
        },
        autoDownload: false,
        includeExcludedClips: true,
      });
      return {
        buffer: res.buffer,
        byteLength: res.byteLength,
        thumbnailDataUrl,
      };
    } finally {
      this.selectionBox.visible = prevSelVis;
      if (this.mixer && this.activeAction) {
        this.activeAction.time = savedTime;
        this.mixer.update(0);
      }
      if (wasPlaying) this.setPlaying(true);
      this.requestRender();
    }
  }

  async exportGLB(
    lights: LightConfig[],
    clipEdits: AnimationClipEdit[],
    extras: GlbStudioExtras,
    options: SceneExportOptions,
  ): Promise<ExportResult> {
    if (!this.modelRoot) {
      throw new Error('No 3D model is currently loaded.');
    }

    const wasPlaying = this.isPlaying;
    const savedTime = this.animTime;
    const prevSelVis = this.selectionBox.visible;
    this.selectionBox.visible = false;
    this.setPlaying(false);
    if (this.mixer && this.activeAction) {
      this.activeAction.time = 0;
      this.mixer.update(0);
    }

    const fullExtras: GlbStudioExtras = {
      ...extras,
      camera: this.getCameraState(),
    };

    try {
      return await exportSceneToGLB({
        modelRoot: this.modelRoot,
        groundMesh: this.groundMesh,
        lights,
        sourceClips: this.sourceClips,
        clipEdits,
        extras: fullExtras,
        options,
        autoDownload: true,
      });
    } finally {
      this.selectionBox.visible = prevSelVis;
      if (this.mixer && this.activeAction) {
        this.activeAction.time = savedTime;
        this.mixer.update(0);
      }
      if (wasPlaying) this.setPlaying(true);
      this.requestRender();
    }
  }

  dispose(): void {
    this.disposed = true;
    cancelAnimationFrame(this.rafId);
    window.clearTimeout(this.timeoutId);

    this.renderer.domElement.removeEventListener('pointerdown', this.handlePointerDown);
    this.renderer.domElement.removeEventListener('pointerup', this.handlePointerUp);
    this.renderer.domElement.removeEventListener('webglcontextlost', this.handleContextLost);
    this.renderer.domElement.removeEventListener('webglcontextrestored', this.handleContextRestored);
    window.removeEventListener('resize', this.handleResize);
    this.resizeObserver?.disconnect();
    this.resizeObserver = null;
    this.lightEntries.forEach((entry) => this.disposeLightEntry(entry));
    this.lightEntries.clear();

    if (this.modelRoot) this.disposeObject(this.modelRoot);
    this.groundMesh.geometry.dispose();
    (this.groundMesh.material as THREE.Material).dispose();
    this.gridMesh.geometry.dispose();
    const gridMat = this.gridMesh.material as THREE.MeshBasicMaterial;
    gridMat.map?.dispose();
    gridMat.dispose();
    this.contactShadowMesh.geometry.dispose();
    const contactMat = this.contactShadowMesh.material as THREE.MeshBasicMaterial;
    contactMat.map?.dispose();
    contactMat.dispose();
    this.selectionBox.geometry.dispose();
    (this.selectionBox.material as THREE.Material).dispose();
    this.envTexture.dispose();
    this.normalTarget?.depthTexture?.dispose();
    this.normalTarget?.dispose();
    this.aoRawTarget?.dispose();
    this.aoBlurHTarget?.dispose();
    this.aoBlurVTarget?.dispose();
    this.normalMaterial?.dispose();
    this.ssaoRawMaterial?.dispose();
    this.ssaoBlurMaterial?.dispose();
    this.quadMesh?.geometry.dispose();
    this.composer?.dispose();
    this.transformControls.dispose();
    this.controls.dispose();
    this.renderer.dispose();
    if (this.renderer.domElement.parentNode === this.container) {
      this.container.removeChild(this.renderer.domElement);
    }
  }
}
