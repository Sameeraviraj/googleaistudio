export type LightType = 'directional' | 'point' | 'spot';

export type Vec3 = [number, number, number];

export interface LightConfig {
  id: string;
  name: string;
  type: LightType;
  color: string;
  intensity: number;
  position: Vec3;
  target: Vec3;
  distance: number; // 0 = infinite
  angle: number; // Spot light cone half-angle in radians
  penumbra: number; // Spot light soft edge 0-1
  castShadow: boolean;
  enabled: boolean;
}

export interface ShadowSettings {
  enabled: boolean;
  mapSize: 512 | 1024 | 2048 | 4096;
  bias: number;
  normalBias: number;
  radius: number;
  groundOpacity: number;
  showGround: boolean;
  showGrid: boolean;
}

export interface AOSettings {
  ssaoEnabled: boolean;
  ssaoIntensity: number; // 0 - 3
  ssaoRadius: number; // 0.05 - 1.5
  ssaoBias: number; // 0.001 - 0.1
  materialAoIntensity: number; // 0 - 2
  bakedAoApplied: boolean;
  bakedAoStrength: number; // 0 - 1
  bakedAoRadius: number; // 0.2 - 3
}

export interface EnvironmentSettings {
  backgroundColor: string;
  exposure: number;
  envIntensity: number;
  hemiSkyColor: string;
  hemiGroundColor: string;
  hemiIntensity: number;
}

export type LoopMode = 'repeat' | 'once' | 'pingpong';

export type ProceduralMotionType = 'turntable' | 'hover' | 'pulse' | 'pendulum';

export interface AnimationClipEdit {
  id: string;
  name: string;
  originalDuration: number;
  trimStart: number;
  trimEnd: number;
  speed: number;
  loopMode: LoopMode;
  reverse: boolean;
  included: boolean;
  isProcedural: boolean;
  proceduralType?: ProceduralMotionType;
  proceduralAmplitude?: number;
  trackCount: number;
}

export interface ModelStats {
  name: string;
  vertices: number;
  triangles: number;
  meshes: number;
  materials: number;
  hasEmbeddedAoMap: boolean;
  clipCount: number;
  sizeBytes?: number;
  isDemo: boolean;
  restoredFromGlbStudio: boolean;
}

export interface SceneExportOptions {
  fileName: string;
  embedLights: boolean;
  embedEffectsExtras: boolean;
  bakeAnimationEdits: boolean;
  includeGroundPlane: boolean;
  bakeAoOnExport: boolean;
  bakeShadowsOnExport: boolean;
}

export interface GlbExportReport {
  fileName: string;
  byteLength: number;
  lightsCount: number;
  lightNames: string[];
  clipsCount: number;
  bakedColorPrimitives: number;
  totalPrimitives: number;
  texturesCount: number;
  hasGroundShadowMap: boolean;
  hasStudioJson: boolean;
  hasCustomJson: boolean;
  rawJsonPreview: string;
}

export interface CameraState {
  position: Vec3;
  target: Vec3;
}

export interface CustomEmbeddedJson {
  fileName: string;
  data: unknown;
  byteLength: number;
}

export interface GlbStudioExtras {
  version: 1;
  generator: 'LumenGLB';
  lights: LightConfig[];
  shadows: ShadowSettings;
  ao: AOSettings;
  environment: EnvironmentSettings;
  camera?: CameraState;
  customJson?: CustomEmbeddedJson | null;
  animations: Array<{
    name: string;
    speed: number;
    loopMode: LoopMode;
    reverse: boolean;
    trimStart: number;
    trimEnd: number;
    included?: boolean;
    isProcedural: boolean;
    proceduralType?: ProceduralMotionType;
    proceduralAmplitude?: number;
  }>;
  activeClipName: string | null;
}

export interface SavedProjectSummary {
  id: string;
  name: string;
  fileName: string;
  triangles: number;
  lightCount: number;
  clipCount: number;
  byteLength: number;
  thumbnailDataUrl: string | null;
  updatedAt: number;
  isAutoSave: boolean;
}

export interface LightingPreset {
  id: string;
  label: string;
  description: string;
  lights: LightConfig[];
  environment: EnvironmentSettings;
  shadows?: Partial<ShadowSettings>;
  ao?: Partial<AOSettings>;
}

export type DockTab = 'lights' | 'effects' | 'material' | 'animation' | 'export';

export type GizmoMode = 'off' | 'translate' | 'rotate';

export type MaterialTextureChannel =
  | 'map'
  | 'normalMap'
  | 'roughnessMap'
  | 'metalnessMap'
  | 'aoMap'
  | 'emissiveMap';

export interface MaterialTextureInfo {
  name: string;
  previewUrl: string | null;
  flipY: boolean;
}

export interface MaterialSnapshot {
  uuid: string;
  name: string;
  meshUuid: string | null;
  meshName: string;
  isShared: boolean;
  isPhysical: boolean;
  hasUv1: boolean;
  color: string;
  metalness: number;
  roughness: number;
  normalScale: number;
  aoMapIntensity: number;
  emissive: string;
  emissiveIntensity: number;
  opacity: number;
  alphaTest: number;
  transparent: boolean;
  doubleSided: boolean;
  clearcoat: number;
  clearcoatRoughness: number;
  tilingX: number;
  tilingY: number;
  offsetX: number;
  offsetY: number;
  flipY: boolean;
  textures: Record<MaterialTextureChannel, MaterialTextureInfo | null>;
}

export interface SceneMaterialSummary {
  uuid: string;
  name: string;
  color: string;
  meshCount: number;
}

export interface MaterialPatch {
  name?: string;
  color?: string;
  metalness?: number;
  roughness?: number;
  normalScale?: number;
  aoMapIntensity?: number;
  emissive?: string;
  emissiveIntensity?: number;
  opacity?: number;
  alphaTest?: number;
  transparent?: boolean;
  doubleSided?: boolean;
  clearcoat?: number;
  clearcoatRoughness?: number;
  tilingX?: number;
  tilingY?: number;
  offsetX?: number;
  offsetY?: number;
  flipY?: boolean;
}
