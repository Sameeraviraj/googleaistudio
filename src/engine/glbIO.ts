import * as THREE from 'three';
import { GLTFLoader, type GLTF } from 'three/addons/loaders/GLTFLoader.js';
import { GLTFExporter } from 'three/addons/exporters/GLTFExporter.js';
import type {
  AnimationClipEdit,
  CustomEmbeddedJson,
  GlbExportReport,
  GlbStudioExtras,
  LightConfig,
  SceneExportOptions,
  Vec3,
} from '../types/editor';
import { bakeClipEdits, createProceduralClip } from './animationEditor';
import {
  bakeGroundShadowTexture,
  bakeShadowsAndAO,
  snapshotVertexBakeState,
} from './aoBake';

const _lookMat = new THREE.Matrix4();
const _eye = new THREE.Vector3();
const _target = new THREE.Vector3();
const _up = new THREE.Vector3(0, 1, 0);
const _altUp = new THREE.Vector3(0, 0, 1);

function orientLightMinusZ(light: THREE.Object3D, pos: Vec3, target: Vec3): void {
  _eye.set(pos[0], pos[1], pos[2]);
  _target.set(target[0], target[1], target[2]);
  const dir = _target.clone().sub(_eye);
  if (dir.lengthSq() < 1e-6) {
    light.position.copy(_eye);
    return;
  }
  dir.normalize();
  const upVec = Math.abs(dir.y) > 0.98 ? _altUp : _up;
  // Matrix4.lookAt aligns local -Z from eye toward target, matching KHR_lights_punctual.
  _lookMat.lookAt(_eye, _target, upVec);
  light.position.copy(_eye);
  light.quaternion.setFromRotationMatrix(_lookMat);
}

export async function parseGLBFile(file: File): Promise<{
  gltf: GLTF;
  sizeBytes: number;
  importedLights: LightConfig[];
  studioExtras: GlbStudioExtras | null;
  customJson: CustomEmbeddedJson | null;
}> {
  const buffer = await file.arrayBuffer();
  const loader = new GLTFLoader();

  const gltf = await new Promise<GLTF>((resolve, reject) => {
    loader.parse(
      buffer,
      '',
      (result) => resolve(result),
      (err) => reject(err instanceof Error ? err : new Error(String(err))),
    );
  });

  // Check for embedded LumenGLB studio extras and any attached custom JSON
  let studioExtras: GlbStudioExtras | null = null;
  const rawExtras = gltf.scene.userData?.glbStudio;
  if (rawExtras && rawExtras.generator === 'LumenGLB' && rawExtras.version === 1) {
    studioExtras = rawExtras as GlbStudioExtras;
  }

  let customJson: CustomEmbeddedJson | null = null;
  const rawCustom = gltf.scene.userData?.customJson ?? studioExtras?.customJson;
  if (rawCustom && typeof rawCustom === 'object' && 'data' in rawCustom) {
    const candidate = rawCustom as Partial<CustomEmbeddedJson>;
    customJson = {
      fileName: typeof candidate.fileName === 'string' ? candidate.fileName : 'embedded.json',
      data: candidate.data,
      byteLength:
        typeof candidate.byteLength === 'number'
          ? candidate.byteLength
          : new Blob([JSON.stringify(candidate.data)]).size,
    };
  }

  // Extract native KHR_lights_punctual lights if present (and no studioExtras override)
  const importedLights: LightConfig[] = [];
  gltf.scene.updateWorldMatrix(true, true);
  let lightIdx = 0;
  const toRemove: THREE.Object3D[] = [];

  gltf.scene.traverse((obj) => {
    if (
      obj instanceof THREE.DirectionalLight ||
      obj instanceof THREE.PointLight ||
      obj instanceof THREE.SpotLight
    ) {
      const light = obj;
      const worldPos = new THREE.Vector3();
      const worldQuat = new THREE.Quaternion();
      light.getWorldPosition(worldPos);
      light.getWorldQuaternion(worldQuat);

      // Direction is local -Z rotated by world quaternion
      const dir = new THREE.Vector3(0, 0, -1).applyQuaternion(worldQuat).normalize();
      const tgt = worldPos.clone().addScaledVector(dir, 5.0);

      let type: LightConfig['type'] = 'directional';
      let distance = 0;
      let angle = Math.PI / 5;
      let penumbra = 0.45;
      let targetVec: Vec3 = [
        Number(tgt.x.toFixed(2)),
        Number(tgt.y.toFixed(2)),
        Number(tgt.z.toFixed(2)),
      ];

      if (light instanceof THREE.PointLight) {
        type = 'point';
        distance = light.distance || 0;
        targetVec = [0, 0, 0];
      } else if (light instanceof THREE.SpotLight) {
        type = 'spot';
        distance = light.distance || 0;
        angle = light.angle || Math.PI / 5;
        penumbra = light.penumbra ?? 0.45;
      }

      lightIdx++;
      importedLights.push({
        id: `imported-light-${lightIdx}-${Date.now()}`,
        name: light.name || `${type[0].toUpperCase()}${type.slice(1)} ${lightIdx}`,
        type,
        color: `#${light.color.getHexString()}`,
        intensity: Number(light.intensity.toFixed(2)),
        position: [
          Number(worldPos.x.toFixed(2)),
          Number(worldPos.y.toFixed(2)),
          Number(worldPos.z.toFixed(2)),
        ],
        target: targetVec,
        distance,
        angle,
        penumbra,
        castShadow: lightIdx === 1,
        enabled: true,
      });

      // Remove imported light from model hierarchy so editor rig owns lighting cleanly
      toRemove.push(light);
    }
  });
  toRemove.forEach((l) => l.parent?.remove(l));

  return {
    gltf,
    sizeBytes: buffer.byteLength,
    importedLights,
    studioExtras,
    customJson,
  };
}

export interface ExportContext {
  modelRoot: THREE.Object3D;
  groundMesh: THREE.Mesh | null;
  lights: LightConfig[];
  sourceClips: Map<string, THREE.AnimationClip>;
  clipEdits: AnimationClipEdit[];
  extras: GlbStudioExtras;
  options: SceneExportOptions;
  autoDownload?: boolean;
  includeExcludedClips?: boolean;
}

export interface ExportResult {
  blob: Blob;
  buffer: ArrayBuffer;
  byteLength: number;
  exportedLightsCount: number;
  exportedClipsCount: number;
  fileName: string;
  report: GlbExportReport;
}

/**
 * Parses the binary GLB header and JSON chunk directly out of the exported
 * ArrayBuffer so the UI can report exact verified embedded contents.
 */
export function inspectGLBBinary(buffer: ArrayBuffer, fileName: string): GlbExportReport {
  const fallback: GlbExportReport = {
    fileName,
    byteLength: buffer.byteLength,
    lightsCount: 0,
    lightNames: [],
    clipsCount: 0,
    bakedColorPrimitives: 0,
    totalPrimitives: 0,
    texturesCount: 0,
    hasGroundShadowMap: false,
    hasStudioJson: false,
    hasCustomJson: false,
    rawJsonPreview: '',
  };

  try {
    if (buffer.byteLength < 20) return fallback;
    const view = new DataView(buffer);
    const magic = view.getUint32(0, true);
    if (magic !== 0x46546c67) return fallback; // 'glTF'
    const chunkLength = view.getUint32(12, true);
    const chunkType = view.getUint32(16, true);
    if (chunkType !== 0x4e4f534a) return fallback; // 'JSON'

    const jsonBytes = new Uint8Array(buffer, 20, chunkLength);
    const jsonText = new TextDecoder().decode(jsonBytes);
    const json = JSON.parse(jsonText) as Record<string, any>;

    const lights = (json.extensions?.KHR_lights_punctual?.lights ?? []) as Array<{
      name?: string;
      type?: string;
    }>;

    let totalPrimitives = 0;
    let bakedColorPrimitives = 0;
    const meshes = (json.meshes ?? []) as Array<{
      primitives?: Array<{ attributes?: Record<string, number> }>;
    }>;
    for (const m of meshes) {
      for (const p of m.primitives ?? []) {
        totalPrimitives++;
        if (p.attributes && p.attributes.COLOR_0 !== undefined) {
          bakedColorPrimitives++;
        }
      }
    }

    const materials = (json.materials ?? []) as Array<{
      name?: string;
      pbrMetallicRoughness?: { baseColorTexture?: unknown };
    }>;
    const hasGroundShadowMap = materials.some(
      (mat) =>
        mat.name === 'BakedGroundShadow' &&
        Boolean(mat.pbrMetallicRoughness?.baseColorTexture),
    );

    const sceneExtras = json.scenes?.[0]?.extras as Record<string, unknown> | undefined;
    const formatted = JSON.stringify(json, null, 2);

    return {
      fileName,
      byteLength: buffer.byteLength,
      lightsCount: lights.length,
      lightNames: lights.map((l, idx) => `${l.name || `Light ${idx + 1}`} (${l.type || 'light'})`),
      clipsCount: Array.isArray(json.animations) ? json.animations.length : 0,
      bakedColorPrimitives,
      totalPrimitives,
      texturesCount: Array.isArray(json.textures) ? json.textures.length : 0,
      hasGroundShadowMap,
      hasStudioJson: Boolean(sceneExtras?.glbStudio),
      hasCustomJson: Boolean(sceneExtras?.customJson),
      rawJsonPreview:
        formatted.length > 24000 ? `${formatted.slice(0, 24000)}\n… (truncated)` : formatted,
    };
  } catch {
    return fallback;
  }
}

/**
 * Strips non-JSON-serializable editor cache keys (like vertex AO backup TypedArrays)
 * during GLTFExporter serialization, then restores them cleanly.
 */
function stripEditorUserData(root: THREE.Object3D): Array<() => void> {
  const restores: Array<() => void> = [];

  const stripObj = (target: { userData: Record<string, unknown> }) => {
    const saved: Record<string, unknown> = {};
    for (const k of Object.keys(target.userData)) {
      if (k.startsWith('_')) {
        saved[k] = target.userData[k];
        delete target.userData[k];
      }
    }
    if (Object.keys(saved).length > 0) {
      restores.push(() => {
        Object.assign(target.userData, saved);
      });
    }
  };

  root.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (mesh.isMesh && mesh.geometry) {
      stripObj(mesh.geometry);
      const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
      for (const mat of mats) {
        if (!mat || !mat.userData) continue;
        stripObj(mat);
      }
    }
  });

  return restores;
}

export async function exportSceneToGLB(ctx: ExportContext): Promise<ExportResult> {
  const {
    modelRoot,
    groundMesh,
    lights,
    sourceClips,
    clipEdits,
    extras,
    options,
  } = ctx;

  const exportScene = new THREE.Scene();
  exportScene.name = 'LumenGLBScene';

  // Remember original parent so we can cleanly restore modelRoot without breaking SkinnedMesh bones
  const originalParent = modelRoot.parent;
  const originalIndex = originalParent ? originalParent.children.indexOf(modelRoot) : -1;

  // Prepare animations array (keep excluded clips when saving a resumable project)
  const exportedClips: THREE.AnimationClip[] = [];
  for (const edit of clipEdits) {
    if (!edit.included && !ctx.includeExcludedClips) continue;
    let baseClip = sourceClips.get(edit.id);
    if (!baseClip && edit.isProcedural && edit.proceduralType) {
      baseClip = createProceduralClip(
        modelRoot.name || 'ModelRoot',
        modelRoot.position,
        modelRoot.quaternion,
        modelRoot.scale,
        edit.proceduralType,
        edit.originalDuration,
        edit.proceduralAmplitude ?? 1,
        edit.name,
      );
    }
    if (!baseClip) continue;

    if (options.bakeAnimationEdits) {
      exportedClips.push(bakeClipEdits(baseClip, edit));
    } else {
      const cloned = baseClip.clone();
      cloned.name = edit.name.trim() || baseClip.name;
      exportedClips.push(cloned);
    }
  }

  // Embed studio JSON (lights, shadows, AO, environment, camera, animations) and optional custom JSON directly inside glTF extras
  if (options.embedEffectsExtras) {
    const { customJson, ...studioOnly } = extras;
    exportScene.userData.glbStudio = JSON.parse(JSON.stringify(studioOnly));
    if (customJson) {
      exportScene.userData.customJson = JSON.parse(JSON.stringify(customJson));
    }
  } else if (extras.customJson) {
    exportScene.userData.customJson = JSON.parse(JSON.stringify(extras.customJson));
  }

  // Add optional studio floor plane with baked soft cast shadow & contact AO texture
  let clonedGround: THREE.Mesh | null = null;
  let groundShadowTex: THREE.CanvasTexture | null = null;
  if (options.includeGroundPlane && groundMesh) {
    const modelBox = new THREE.Box3().setFromObject(modelRoot);
    const modelSize = modelBox.getSize(new THREE.Vector3());
    const modelCenter = modelBox.getCenter(new THREE.Vector3());
    const span = Math.max(12, modelSize.x * 3.5, modelSize.z * 3.5, 4);

    groundShadowTex = bakeGroundShadowTexture(
      modelRoot,
      lights,
      extras.shadows.groundOpacity,
      extras.shadows.radius,
      span / 2,
    );

    const groundGeo = new THREE.PlaneGeometry(span, span);
    clonedGround = new THREE.Mesh(
      groundGeo,
      new THREE.MeshStandardMaterial({
        name: 'BakedGroundShadow',
        color: 0xffffff,
        map: groundShadowTex,
        transparent: true,
        opacity: 1.0,
        roughness: 1.0,
        metalness: 0.0,
        depthWrite: false,
      }),
    );
    clonedGround.position.set(modelCenter.x, modelBox.min.y - 0.002, modelCenter.z);
    clonedGround.rotation.x = -Math.PI / 2;
    clonedGround.name = 'StudioGroundPlane';
    exportScene.add(clonedGround);
  }

  // Add KHR_lights_punctual compliant lights
  let exportedLightsCount = 0;
  if (options.embedLights) {
    for (const cfg of lights) {
      if (!cfg.enabled) continue;
      const color = new THREE.Color(cfg.color);

      if (cfg.type === 'directional') {
        const dl = new THREE.DirectionalLight(color, cfg.intensity);
        dl.name = cfg.name;
        orientLightMinusZ(dl, cfg.position, cfg.target);
        // GLTFExporter expects light.target as child at (0, 0, -1) for exact direction export
        const t = new THREE.Object3D();
        t.position.set(0, 0, -1);
        dl.add(t);
        dl.target = t;
        exportScene.add(dl);
        exportedLightsCount++;
      } else if (cfg.type === 'point') {
        const pl = new THREE.PointLight(color, cfg.intensity, cfg.distance || 0, 2);
        pl.name = cfg.name;
        pl.position.set(cfg.position[0], cfg.position[1], cfg.position[2]);
        exportScene.add(pl);
        exportedLightsCount++;
      } else if (cfg.type === 'spot') {
        const sl = new THREE.SpotLight(
          color,
          cfg.intensity,
          cfg.distance || 0,
          cfg.angle,
          cfg.penumbra,
          2,
        );
        sl.name = cfg.name;
        orientLightMinusZ(sl, cfg.position, cfg.target);
        const t = new THREE.Object3D();
        t.position.set(0, 0, -1);
        sl.add(t);
        sl.target = t;
        exportScene.add(sl);
        exportedLightsCount++;
      }
    }
  }

  // Auto-bake smooth AO and soft raycast shadows directly into mesh COLOR_0 attributes
  // for universal viewer compatibility, then restore live viewport state cleanly in finally.
  const shouldAutoBakeAO = Boolean(
    options.bakeAoOnExport && (extras.ao.ssaoEnabled || extras.ao.bakedAoApplied),
  );
  const shouldAutoBakeShadows = Boolean(
    options.bakeShadowsOnExport && extras.shadows.enabled,
  );
  let restoreBake: (() => void) | null = null;
  if (shouldAutoBakeAO || shouldAutoBakeShadows) {
    restoreBake = snapshotVertexBakeState(modelRoot);
    bakeShadowsAndAO(modelRoot, {
      lights,
      bakeAO: shouldAutoBakeAO,
      aoStrength: extras.ao.bakedAoStrength,
      aoRadius: extras.ao.bakedAoRadius,
      bakeShadows: shouldAutoBakeShadows,
      shadowsEnabled: extras.shadows.enabled,
      shadowRadius: extras.shadows.radius,
    });
  }

  // Strip temporary editor backup arrays before serialization
  const restores = stripEditorUserData(modelRoot);

  // Move live modelRoot cleanly into exportScene and back in finally
  exportScene.add(modelRoot);

  let arrayBuffer: ArrayBuffer;
  try {
    const exporter = new GLTFExporter();
    const result = await exporter.parseAsync(exportScene, {
      binary: true,
      onlyVisible: true,
      animations: exportedClips,
      includeCustomExtensions: false,
    });
    if (!(result instanceof ArrayBuffer)) {
      throw new Error('Exporter did not produce binary GLB output.');
    }
    arrayBuffer = result;
  } finally {
    // Restore modelRoot to live scene at original index
    exportScene.remove(modelRoot);
    if (originalParent) {
      originalParent.add(modelRoot);
      if (originalIndex >= 0 && originalIndex < originalParent.children.length - 1) {
        originalParent.children.splice(originalParent.children.indexOf(modelRoot), 1);
        originalParent.children.splice(originalIndex, 0, modelRoot);
      }
    }
    restores.forEach((fn) => fn());
    if (restoreBake) restoreBake();
    if (groundShadowTex) groundShadowTex.dispose();
    if (clonedGround) {
      clonedGround.geometry.dispose();
      (clonedGround.material as THREE.Material).dispose();
    }
  }

  const baseName = options.fileName.trim().replace(/\.glb$/i, '') || 'lumen-scene';
  const finalName = `${baseName}.glb`;
  const blob = new Blob([arrayBuffer], { type: 'model/gltf-binary' });
  const report = inspectGLBBinary(arrayBuffer, finalName);

  // Trigger download unless saving an internal snapshot
  if (ctx.autoDownload !== false) {
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = finalName;
    document.body.appendChild(anchor);
    anchor.click();
    document.body.removeChild(anchor);
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  return {
    blob,
    buffer: arrayBuffer,
    byteLength: arrayBuffer.byteLength,
    exportedLightsCount,
    exportedClipsCount: exportedClips.length,
    fileName: finalName,
    report,
  };
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}
