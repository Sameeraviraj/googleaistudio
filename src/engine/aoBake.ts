import * as THREE from 'three';

/**
 * Pass 1: Clean view-space hemisphere SSAO computation using a 24-sample
 * golden-angle Vogel disc with zero high-frequency hash speckle.
 */
export const SSAORawShader = {
  uniforms: {
    tDepth: { value: null as THREE.Texture | null },
    tNormal: { value: null as THREE.Texture | null },
    sceneProjectionMatrix: { value: new THREE.Matrix4() },
    sceneInverseProjectionMatrix: { value: new THREE.Matrix4() },
    resolution: { value: new THREE.Vector2(1280, 720) },
    aoRadius: { value: 0.45 },
    aoBias: { value: 0.025 },
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDepth;
    uniform sampler2D tNormal;
    uniform mat4 sceneProjectionMatrix;
    uniform mat4 sceneInverseProjectionMatrix;
    uniform vec2 resolution;
    uniform float aoRadius;
    uniform float aoBias;

    varying vec2 vUv;

    vec3 viewPosFromDepth(vec2 uv, float depth) {
      float z = depth * 2.0 - 1.0;
      vec4 clipPos = vec4(uv * 2.0 - 1.0, z, 1.0);
      vec4 viewPos = sceneInverseProjectionMatrix * clipPos;
      return viewPos.xyz / max(viewPos.w, 1e-6);
    }

    // Smooth 4x4 ordered Bayer rotation (eliminates random white noise completely)
    float bayerAngle(vec2 fragCoord) {
      vec2 p = mod(floor(fragCoord), 4.0);
      float idx = mod(p.x + p.y * 4.0, 16.0);
      // Interleaved low-discrepancy angle spread across 16 steps
      return fract(idx * 0.61803398875) * 6.2831853;
    }

    void main() {
      float centerDepth = texture2D(tDepth, vUv).r;
      if (centerDepth >= 0.9999) {
        gl_FragColor = vec4(1.0, 1.0, 1.0, 1.0);
        return;
      }

      vec3 centerPos = viewPosFromDepth(vUv, centerDepth);
      vec3 rawNormal = texture2D(tNormal, vUv).xyz * 2.0 - 1.0;
      float normalLen = length(rawNormal);
      if (normalLen < 0.05) {
        gl_FragColor = vec4(1.0, 1.0, 1.0, 1.0);
        return;
      }
      vec3 normal = rawNormal / normalLen;

      float rot = bayerAngle(gl_FragCoord.xy);
      float cosR = cos(rot);
      float sinR = sin(rot);
      mat2 rotMat = mat2(cosR, -sinR, sinR, cosR);

      float radiusView = max(aoRadius, 0.05);
      float projScale = sceneProjectionMatrix[1][1] * 0.5;
      float viewDist = max(-centerPos.z, 0.25);
      float screenRadius = clamp((radiusView * projScale) / viewDist, 0.004, 0.09);
      float aspect = resolution.y / max(resolution.x, 1.0);

      // 24-sample Vogel spiral disc (uniform area coverage, zero clumping)
      float occlusion = 0.0;
      float weightSum = 0.0;
      const int SAMPLES = 24;
      const float GOLDEN_ANGLE = 2.39996323;

      for (int i = 0; i < SAMPLES; i++) {
        float fi = float(i) + 0.5;
        float r = sqrt(fi / float(SAMPLES));
        float theta = fi * GOLDEN_ANGLE;
        vec2 offset = rotMat * (vec2(cos(theta), sin(theta)) * r);
        vec2 sampleUv = vUv + offset * screenRadius * vec2(aspect, 1.0);

        if (sampleUv.x < 0.001 || sampleUv.x > 0.999 || sampleUv.y < 0.001 || sampleUv.y > 0.999) {
          continue;
        }

        float sampleDepth = texture2D(tDepth, sampleUv).r;
        if (sampleDepth >= 0.9999) {
          weightSum += 1.0;
          continue;
        }

        vec3 samplePos = viewPosFromDepth(sampleUv, sampleDepth);
        vec3 diff = samplePos - centerPos;
        float dist = length(diff);
        if (dist < 1e-4) {
          weightSum += 1.0;
          continue;
        }

        // Smooth distance falloff so distant silhouettes never cast dark halos
        float rangeCheck = smoothstep(radiusView * 1.35, radiusView * 0.1, dist);
        float horizon = dot(normal, diff / dist);
        float contrib = smoothstep(aoBias, aoBias + 0.22, horizon) * rangeCheck;
        occlusion += contrib;
        weightSum += 1.0;
      }

      float ao = weightSum > 0.0 ? 1.0 - (occlusion / weightSum) : 1.0;
      ao = clamp(ao, 0.0, 1.0);
      gl_FragColor = vec4(ao, ao, ao, 1.0);
    }
  `,
};

/**
 * Pass 2 & 3: Separable edge-preserving bilateral Gaussian blur.
 * Completely removes ordered-dither pattern while keeping silhouettes razor-sharp.
 */
export const SSAOBilateralBlurShader = {
  uniforms: {
    tAO: { value: null as THREE.Texture | null },
    tDepth: { value: null as THREE.Texture | null },
    tNormal: { value: null as THREE.Texture | null },
    sceneInverseProjectionMatrix: { value: new THREE.Matrix4() },
    resolution: { value: new THREE.Vector2(1280, 720) },
    direction: { value: new THREE.Vector2(1, 0) },
    depthSigma: { value: 0.18 },
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: /* glsl */ `
    uniform sampler2D tAO;
    uniform sampler2D tDepth;
    uniform sampler2D tNormal;
    uniform mat4 sceneInverseProjectionMatrix;
    uniform vec2 resolution;
    uniform vec2 direction;
    uniform float depthSigma;

    varying vec2 vUv;

    float linearViewZ(vec2 uv, float depth) {
      float z = depth * 2.0 - 1.0;
      vec4 viewPos = sceneInverseProjectionMatrix * vec4(uv * 2.0 - 1.0, z, 1.0);
      return viewPos.z / max(viewPos.w, 1e-6);
    }

    void main() {
      float centerDepth = texture2D(tDepth, vUv).r;
      if (centerDepth >= 0.9999) {
        gl_FragColor = vec4(1.0);
        return;
      }

      float centerZ = linearViewZ(vUv, centerDepth);
      vec3 centerN = normalize(texture2D(tNormal, vUv).xyz * 2.0 - 1.0 + vec3(0.0, 0.0, 1e-5));
      float centerAO = texture2D(tAO, vUv).r;

      vec2 stepUv = (direction * 1.5) / resolution;

      // 9-tap separable Gaussian weights
      const float gWeights[5] = float[5](0.227027, 0.1945946, 0.1216216, 0.054054, 0.016216);

      float sum = centerAO * gWeights[0];
      float wSum = gWeights[0];
      float invZVar = 1.0 / max(depthSigma * depthSigma, 0.0004);

      for (int i = 1; i <= 4; i++) {
        float fi = float(i);
        float gw = gWeights[i];

        vec2 uvP = vUv + stepUv * fi;
        if (uvP.x >= 0.0 && uvP.x <= 1.0 && uvP.y >= 0.0 && uvP.y <= 1.0) {
          float dP = texture2D(tDepth, uvP).r;
          if (dP < 0.9999) {
            float dz = linearViewZ(uvP, dP) - centerZ;
            vec3 nP = normalize(texture2D(tNormal, uvP).xyz * 2.0 - 1.0 + vec3(0.0, 0.0, 1e-5));
            float nw = pow(max(dot(centerN, nP), 0.0), 4.0);
            float w = gw * exp(-dz * dz * invZVar) * nw;
            sum += texture2D(tAO, uvP).r * w;
            wSum += w;
          }
        }

        vec2 uvN = vUv - stepUv * fi;
        if (uvN.x >= 0.0 && uvN.x <= 1.0 && uvN.y >= 0.0 && uvN.y <= 1.0) {
          float dN = texture2D(tDepth, uvN).r;
          if (dN < 0.9999) {
            float dz = linearViewZ(uvN, dN) - centerZ;
            vec3 nN = normalize(texture2D(tNormal, uvN).xyz * 2.0 - 1.0 + vec3(0.0, 0.0, 1e-5));
            float nw = pow(max(dot(centerN, nN), 0.0), 4.0);
            float w = gw * exp(-dz * dz * invZVar) * nw;
            sum += texture2D(tAO, uvN).r * w;
            wSum += w;
          }
        }
      }

      float blurred = wSum > 0.0 ? sum / wSum : centerAO;
      gl_FragColor = vec4(blurred, blurred, blurred, 1.0);
    }
  `,
};

/**
 * Pass 4: Composites the smoothed bilateral AO texture gently over the lit beauty buffer.
 */
export const SSAOCompositeShader = {
  uniforms: {
    tDiffuse: { value: null as THREE.Texture | null },
    tAO: { value: null as THREE.Texture | null },
    aoEnabled: { value: 1.0 },
    aoIntensity: { value: 1.1 },
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform sampler2D tAO;
    uniform float aoEnabled;
    uniform float aoIntensity;

    varying vec2 vUv;

    void main() {
      vec4 baseColor = texture2D(tDiffuse, vUv);
      if (aoEnabled < 0.5 || aoIntensity <= 0.001) {
        gl_FragColor = baseColor;
        return;
      }

      float rawAO = texture2D(tAO, vUv).r;
      // Smooth shaped AO curve preventing muddy blacks while grounding crevices
      float aoFactor = pow(clamp(rawAO, 0.0, 1.0), aoIntensity * 1.35);
      aoFactor = mix(0.24, 1.0, aoFactor);

      // Slightly preserve bright specular highlights
      float luma = dot(baseColor.rgb, vec3(0.2126, 0.7152, 0.0722));
      float specProtect = smoothstep(0.65, 1.45, luma) * 0.45;
      vec3 result = baseColor.rgb * mix(aoFactor, 1.0, specProtect);

      gl_FragColor = vec4(result, baseColor.a);
    }
  `,
};

/**
 * Smooth topological pass to eliminate per-vertex speckle/faceting in baked AO.
 */
function smoothVertexAO(
  geometry: THREE.BufferGeometry,
  aoValues: Float32Array,
  iterations = 2,
): Float32Array {
  const pos = geometry.getAttribute('position');
  if (!pos) return aoValues;
  const count = pos.count;
  const index = geometry.index;

  // Build adjacency via welded spatial keys so split-normal seams stay seamless
  const keyToVerts = new Map<string, number[]>();
  const vertKey = new Array<string>(count);
  for (let i = 0; i < count; i++) {
    const qx = Math.round(pos.getX(i) * 1000);
    const qy = Math.round(pos.getY(i) * 1000);
    const qz = Math.round(pos.getZ(i) * 1000);
    const k = `${qx},${qy},${qz}`;
    vertKey[i] = k;
    let list = keyToVerts.get(k);
    if (!list) {
      list = [];
      keyToVerts.set(k, list);
    }
    list.push(i);
  }

  const adj: Array<Set<number>> = Array.from({ length: count }, () => new Set<number>());
  const triCount = index ? Math.floor(index.count / 3) : Math.floor(count / 3);
  for (let t = 0; t < triCount; t++) {
    const a = index ? index.getX(t * 3) : t * 3;
    const b = index ? index.getX(t * 3 + 1) : t * 3 + 1;
    const c = index ? index.getX(t * 3 + 2) : t * 3 + 2;
    if (a < count && b < count && c < count) {
      adj[a].add(b).add(c);
      adj[b].add(a).add(c);
      adj[c].add(a).add(b);
    }
  }

  let cur = new Float32Array(aoValues);
  let next = new Float32Array(count);

  for (let iter = 0; iter < iterations; iter++) {
    // First average welded seam groups
    keyToVerts.forEach((verts) => {
      if (verts.length < 2) return;
      let sum = 0;
      for (const vi of verts) sum += cur[vi];
      const avg = sum / verts.length;
      for (const vi of verts) cur[vi] = avg;
    });

    // Laplacian neighbor smoothing
    for (let i = 0; i < count; i++) {
      const neighbors = adj[i];
      if (neighbors.size === 0) {
        next[i] = cur[i];
        continue;
      }
      let sum = cur[i] * 2.0;
      let w = 2.0;
      neighbors.forEach((ni) => {
        sum += cur[ni];
        w += 1.0;
      });
      next[i] = sum / w;
    }

    const tmp = cur;
    cur = next;
    next = tmp;
  }

  return cur;
}

/**
 * Bakes smooth, noiseless crevice & ground-contact Ambient Occlusion directly into
 * mesh vertex colors so the AO effect embeds universally inside exported .glb files.
 */
export function bakeCreviceAO(
  root: THREE.Object3D,
  strength: number,
  radius: number,
): number {
  root.updateWorldMatrix(true, true);

  const box = new THREE.Box3().setFromObject(root);
  const minY = box.min.y;
  const sceneSize = box.getSize(new THREE.Vector3()).length() || 1;
  const effectiveRadius = Math.max(radius * (sceneSize * 0.17), 0.08);

  const samplePoints: number[] = [];
  const meshes: THREE.Mesh[] = [];

  const vTmp = new THREE.Vector3();
  const nTmp = new THREE.Vector3();
  const normalMat = new THREE.Matrix3();

  root.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (!mesh.isMesh || !mesh.geometry) return;
    const mat = mesh.material as THREE.MeshPhysicalMaterial;
    if (mat && mat.transparent && mat.transmission && mat.transmission > 0.5) return;
    meshes.push(mesh);

    const pos = mesh.geometry.getAttribute('position');
    if (!pos) return;
    const step = Math.max(1, Math.floor(pos.count / 320));
    for (let i = 0; i < pos.count; i += step) {
      vTmp.fromBufferAttribute(pos, i).applyMatrix4(mesh.matrixWorld);
      samplePoints.push(vTmp.x, vTmp.y, vTmp.z);
    }
  });

  const sampleCount = samplePoints.length / 3;
  const refStride = Math.max(1, Math.floor(sampleCount / 850));

  let totalBakedVerts = 0;

  for (const mesh of meshes) {
    const geo = mesh.geometry;
    const pos = geo.getAttribute('position');
    if (!pos) continue;
    if (!geo.getAttribute('normal')) {
      geo.computeVertexNormals();
    }
    const nor = geo.getAttribute('normal');
    normalMat.getNormalMatrix(mesh.matrixWorld);

    if (geo.userData._origHadColor === undefined) {
      const existing = geo.getAttribute('color');
      geo.userData._origHadColor = Boolean(existing);
      geo.userData._origColorArray = existing ? new Float32Array(existing.array) : null;
    }

    const baseColors = geo.userData._origColorArray as Float32Array | null;
    const rawAO = new Float32Array(pos.count);
    const invRadius = 1 / effectiveRadius;

    for (let i = 0; i < pos.count; i++) {
      vTmp.fromBufferAttribute(pos, i).applyMatrix4(mesh.matrixWorld);
      nTmp.fromBufferAttribute(nor, i).applyMatrix3(normalMat).normalize();

      const heightAboveFloor = Math.max(0, vTmp.y - minY);
      const floorFalloff = Math.max(0, 1 - heightAboveFloor / (effectiveRadius * 1.05));
      const groundOcc =
        floorFalloff * floorFalloff * (0.35 + 0.65 * Math.max(0, 0.45 - nTmp.y));

      let occSum = 0;
      let weightSum = 0;
      for (let j = 0; j < sampleCount; j += refStride) {
        const j3 = j * 3;
        const dx = samplePoints[j3] - vTmp.x;
        const dy = samplePoints[j3 + 1] - vTmp.y;
        const dz = samplePoints[j3 + 2] - vTmp.z;
        const dSq = dx * dx + dy * dy + dz * dz;
        if (dSq < 1e-5 || dSq > effectiveRadius * effectiveRadius) continue;

        const dist = Math.sqrt(dSq);
        const invDist = 1 / dist;
        const dot = (dx * nTmp.x + dy * nTmp.y + dz * nTmp.z) * invDist;
        const t = 1 - dist * invRadius;
        const w = t * t;
        if (dot > 0.05) {
          occSum += dot * w;
        }
        weightSum += w;
      }

      const geomOcc = weightSum > 0.001 ? Math.min(1, (occSum / (weightSum * 0.48)) * 0.85) : 0;
      const combinedOcc = Math.min(0.86, Math.max(groundOcc * 0.72, geomOcc));
      rawAO[i] = THREE.MathUtils.clamp(1 - combinedOcc * strength, 0.2, 1.0);
    }

    // 2-pass topological + welded-seam smoothing for completely smooth gradients
    const smoothedAO = smoothVertexAO(geo, rawAO, 2);

    const colors = new Float32Array(pos.count * 3);
    for (let i = 0; i < pos.count; i++) {
      const ao = smoothedAO[i];
      const i3 = i * 3;
      if (baseColors) {
        colors[i3] = baseColors[i3] * ao;
        colors[i3 + 1] = baseColors[i3 + 1] * ao;
        colors[i3 + 2] = baseColors[i3 + 2] * ao;
      } else {
        colors[i3] = ao;
        colors[i3 + 1] = ao;
        colors[i3 + 2] = ao;
      }
    }

    geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    geo.attributes.color.needsUpdate = true;

    const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    mats.forEach((m) => {
      const std = m as THREE.MeshStandardMaterial;
      if (std && 'vertexColors' in std) {
        if (std.userData._origVertexColors === undefined) {
          std.userData._origVertexColors = std.vertexColors;
        }
        std.vertexColors = true;
        std.needsUpdate = true;
      }
    });

    totalBakedVerts += pos.count;
  }

  return totalBakedVerts;
}

export function clearBakedAO(root: THREE.Object3D): void {
  root.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (!mesh.isMesh || !mesh.geometry) return;
    const geo = mesh.geometry;

    if (geo.userData._origHadColor !== undefined) {
      if (geo.userData._origHadColor && geo.userData._origColorArray) {
        geo.setAttribute(
          'color',
          new THREE.BufferAttribute(new Float32Array(geo.userData._origColorArray), 3),
        );
      } else {
        geo.deleteAttribute('color');
      }
      delete geo.userData._origHadColor;
      delete geo.userData._origColorArray;
    }

    const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    mats.forEach((m) => {
      const std = m as THREE.MeshStandardMaterial;
      if (std && std.userData._origVertexColors !== undefined) {
        std.vertexColors = std.userData._origVertexColors;
        delete std.userData._origVertexColors;
        std.needsUpdate = true;
      }
    });
  });
}

export interface LightShadowBakeOptions {
  lights: Array<{
    type: 'directional' | 'point' | 'spot';
    position: [number, number, number];
    target: [number, number, number];
    color: string;
    intensity: number;
    distance: number;
    angle: number;
    penumbra: number;
    castShadow: boolean;
    enabled: boolean;
  }>;
  bakeAO: boolean;
  aoStrength: number;
  aoRadius: number;
  bakeShadows: boolean;
  shadowsEnabled: boolean;
  shadowRadius: number;
  ambientFloor?: number; // minimum shadow brightness so darks never crush (default 0.28)
}

/**
 * Captures current geometry color attributes and material vertexColors flags so
 * an export-time bake can be cleanly reverted after GLB serialization.
 */
export function snapshotVertexBakeState(root: THREE.Object3D): () => void {
  const geoEntries: Array<{
    geo: THREE.BufferGeometry;
    hadColor: boolean;
    colorCopy: Float32Array | null;
    hadOrigFlag: boolean;
    origHadColor: unknown;
    origColorArray: unknown;
  }> = [];
  const matEntries: Array<{
    mat: THREE.MeshStandardMaterial;
    vertexColors: boolean;
    hadOrigFlag: boolean;
    origVertexColors: unknown;
  }> = [];
  const seenMats = new Set<THREE.Material>();

  root.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (!mesh.isMesh || !mesh.geometry) return;
    const geo = mesh.geometry;
    const existing = geo.getAttribute('color');
    geoEntries.push({
      geo,
      hadColor: Boolean(existing),
      colorCopy: existing ? new Float32Array(existing.array) : null,
      hadOrigFlag: geo.userData._origHadColor !== undefined,
      origHadColor: geo.userData._origHadColor,
      origColorArray: geo.userData._origColorArray,
    });

    const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    for (const m of mats) {
      if (!m || seenMats.has(m)) continue;
      seenMats.add(m);
      const std = m as THREE.MeshStandardMaterial;
      if ('vertexColors' in std) {
        matEntries.push({
          mat: std,
          vertexColors: std.vertexColors,
          hadOrigFlag: std.userData._origVertexColors !== undefined,
          origVertexColors: std.userData._origVertexColors,
        });
      }
    }
  });

  return () => {
    for (const e of geoEntries) {
      if (e.hadColor && e.colorCopy) {
        e.geo.setAttribute('color', new THREE.BufferAttribute(e.colorCopy, 3));
        e.geo.attributes.color.needsUpdate = true;
      } else {
        e.geo.deleteAttribute('color');
      }
      if (e.hadOrigFlag) {
        e.geo.userData._origHadColor = e.origHadColor;
        e.geo.userData._origColorArray = e.origColorArray;
      } else {
        delete e.geo.userData._origHadColor;
        delete e.geo.userData._origColorArray;
      }
    }
    for (const m of matEntries) {
      m.mat.vertexColors = m.vertexColors;
      if (m.hadOrigFlag) {
        m.mat.userData._origVertexColors = m.origVertexColors;
      } else {
        delete m.mat.userData._origVertexColors;
      }
      m.mat.needsUpdate = true;
    }
  };
}

/**
 * Bakes smooth crevice/contact AO AND soft raycast shadows from active lights directly
 * into mesh vertex colors (glTF COLOR_0) so every glTF viewer displays baked shadows
 * and ambient occlusion even without real-time shadow maps or SSAO.
 */
export function bakeShadowsAndAO(
  root: THREE.Object3D,
  opts: LightShadowBakeOptions,
): number {
  root.updateWorldMatrix(true, true);

  const box = new THREE.Box3().setFromObject(root);
  const minY = box.min.y;
  const sceneSize = box.getSize(new THREE.Vector3()).length() || 1;
  const effectiveRadius = Math.max(opts.aoRadius * (sceneSize * 0.17), 0.08);
  const eps = Math.max(sceneSize * 0.0045, 0.004);
  const ambientFloor = opts.ambientFloor ?? 0.34;

  const meshes: THREE.Mesh[] = [];
  const samplePoints: number[] = [];

  const vTmp = new THREE.Vector3();
  const nTmp = new THREE.Vector3();
  const normalMat = new THREE.Matrix3();

  // Temporarily ensure DoubleSide raycasting works cleanly for thin shells without mutating materials
  root.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (!mesh.isMesh || !mesh.geometry) return;
    const mat = mesh.material as THREE.MeshPhysicalMaterial;
    if (mat && mat.transparent && mat.transmission && mat.transmission > 0.5) return;
    meshes.push(mesh);

    if (opts.bakeAO) {
      const pos = mesh.geometry.getAttribute('position');
      if (pos) {
        const step = Math.max(1, Math.floor(pos.count / 320));
        for (let i = 0; i < pos.count; i += step) {
          vTmp.fromBufferAttribute(pos, i).applyMatrix4(mesh.matrixWorld);
          samplePoints.push(vTmp.x, vTmp.y, vTmp.z);
        }
      }
    }
  });

  const sampleCount = samplePoints.length / 3;
  const refStride = Math.max(1, Math.floor(sampleCount / 850));

  // Active lights for shadow & diffuse baking
  const activeLights = opts.lights.filter((l) => l.enabled && l.intensity > 0.01);
  const shadowLights = opts.bakeShadows && opts.shadowsEnabled
    ? activeLights.filter((l) => l.castShadow)
    : [];
  const rayLights = shadowLights.length > 0 ? shadowLights : (opts.bakeShadows ? activeLights.slice(0, 2) : []);

  // Precompute normalized directional vectors and weights
  const preparedLights = rayLights.map((l) => {
    const pos = new THREE.Vector3(l.position[0], l.position[1], l.position[2]);
    const tgt = new THREE.Vector3(l.target[0], l.target[1], l.target[2]);
    const dirToLight = pos.clone().sub(tgt).normalize();
    const spotDir = tgt.clone().sub(pos).normalize();
    const weight = l.type === 'directional' ? Math.max(l.intensity, 0.25) : Math.max(l.intensity / 10, 0.25);
    return { cfg: l, pos, dirToLight, spotDir, weight };
  });
  const totalLightWeight = preparedLights.reduce((s, p) => s + p.weight, 0) || 1;

  // Prepare small soft-penumbra jitter offsets (orthogonal tangent disc)
  const softJitter = Math.min(Math.max(opts.shadowRadius / 35, 0.015), 0.14);
  const jitterAngles = [0, 2.094, 4.188]; // 3-tap soft shadow disc

  const raycaster = new THREE.Raycaster();
  const rayOrigin = new THREE.Vector3();
  const rayDir = new THREE.Vector3();
  const tangent = new THREE.Vector3();
  const bitangent = new THREE.Vector3();
  const jitterDir = new THREE.Vector3();
  const upRef = new THREE.Vector3(0, 1, 0);
  const altUp = new THREE.Vector3(1, 0, 0);

  let totalBakedVerts = 0;

  for (const mesh of meshes) {
    const geo = mesh.geometry;
    const pos = geo.getAttribute('position');
    if (!pos) continue;
    if (!geo.getAttribute('normal')) {
      geo.computeVertexNormals();
    }
    const nor = geo.getAttribute('normal');
    normalMat.getNormalMatrix(mesh.matrixWorld);

    if (geo.userData._origHadColor === undefined) {
      const existing = geo.getAttribute('color');
      geo.userData._origHadColor = Boolean(existing);
      geo.userData._origColorArray = existing ? new Float32Array(existing.array) : null;
    }

    const baseColors = geo.userData._origColorArray as Float32Array | null;
    const rawShade = new Float32Array(pos.count);
    const invRadius = 1 / effectiveRadius;

    // Limit max raycast work on ultra-dense meshes cleanly
    const rayStride = pos.count > 6000 ? Math.ceil(pos.count / 3000) : 1;
    let lastShadowFactor = 1.0;

    for (let i = 0; i < pos.count; i++) {
      vTmp.fromBufferAttribute(pos, i).applyMatrix4(mesh.matrixWorld);
      nTmp.fromBufferAttribute(nor, i).applyMatrix3(normalMat).normalize();

      // 1. Crevice & ground-contact AO
      let aoFactor = 1.0;
      if (opts.bakeAO) {
        const heightAboveFloor = Math.max(0, vTmp.y - minY);
        const floorFalloff = Math.max(0, 1 - heightAboveFloor / (effectiveRadius * 1.05));
        const groundOcc =
          floorFalloff * floorFalloff * (0.35 + 0.65 * Math.max(0, 0.45 - nTmp.y));

        let occSum = 0;
        let weightSum = 0;
        for (let j = 0; j < sampleCount; j += refStride) {
          const j3 = j * 3;
          const dx = samplePoints[j3] - vTmp.x;
          const dy = samplePoints[j3 + 1] - vTmp.y;
          const dz = samplePoints[j3 + 2] - vTmp.z;
          const dSq = dx * dx + dy * dy + dz * dz;
          if (dSq < 1e-5 || dSq > effectiveRadius * effectiveRadius) continue;

          const dist = Math.sqrt(dSq);
          const invDist = 1 / dist;
          const dot = (dx * nTmp.x + dy * nTmp.y + dz * nTmp.z) * invDist;
          const t = 1 - dist * invRadius;
          const w = t * t;
          if (dot > 0.05) {
            occSum += dot * w;
          }
          weightSum += w;
        }

        const geomOcc = weightSum > 0.001 ? Math.min(1, (occSum / (weightSum * 0.48)) * 0.85) : 0;
        const combinedOcc = Math.min(0.86, Math.max(groundOcc * 0.72, geomOcc));
        aoFactor = THREE.MathUtils.clamp(1 - combinedOcc * opts.aoStrength, 0.22, 1.0);
      }

      // 2. Soft raycast shadows + direct light shading
      let shadowFactor = 1.0;
      if (opts.bakeShadows && preparedLights.length > 0 && i % rayStride === 0) {
        let litAccum = 0;
        rayOrigin.copy(vTmp).addScaledVector(nTmp, eps);

        for (const pl of preparedLights) {
          let maxDist = sceneSize * 2.5;
          let falloff = 1.0;

          if (pl.cfg.type === 'directional') {
            rayDir.copy(pl.dirToLight);
          } else {
            rayDir.copy(pl.pos).sub(rayOrigin);
            const dist = rayDir.length();
            if (dist < 1e-4) continue;
            rayDir.multiplyScalar(1 / dist);
            maxDist = dist - eps;
            if (pl.cfg.distance > 0) {
              const rangeT = Math.max(0, 1 - dist / pl.cfg.distance);
              falloff = rangeT * rangeT;
              if (falloff <= 0.005) continue;
            }
            if (pl.cfg.type === 'spot') {
              const lightToVertCos = -rayDir.dot(pl.spotDir);
              const outerCos = Math.cos(pl.cfg.angle);
              const innerCos = Math.cos(pl.cfg.angle * (1 - pl.cfg.penumbra));
              if (lightToVertCos <= outerCos) continue;
              const spotFalloff =
                innerCos > outerCos
                  ? THREE.MathUtils.clamp((lightToVertCos - outerCos) / (innerCos - outerCos), 0, 1)
                  : 1;
              falloff *= spotFalloff;
            }
          }

          const ndotl = nTmp.dot(rayDir);
          if (ndotl <= 0.02) continue;

          // Build tangent frame for soft 3-tap shadow jitter
          const ref = Math.abs(rayDir.y) > 0.9 ? altUp : upRef;
          tangent.crossVectors(rayDir, ref).normalize();
          bitangent.crossVectors(rayDir, tangent).normalize();

          let visibleTaps = 0;
          const taps = jitterAngles.length;
          for (let k = 0; k < taps; k++) {
            const ang = jitterAngles[k];
            jitterDir
              .copy(rayDir)
              .addScaledVector(tangent, Math.cos(ang) * softJitter)
              .addScaledVector(bitangent, Math.sin(ang) * softJitter)
              .normalize();
            raycaster.set(rayOrigin, jitterDir);
            raycaster.near = eps * 0.5;
            raycaster.far = Math.max(maxDist, eps * 2);
            const hits = raycaster.intersectObjects(meshes, false);
            if (hits.length === 0) {
              visibleTaps += 1;
            }
          }
          const visibility = visibleTaps / taps;
          // Smooth terminator curve so self-shading + cast shadows read naturally
          const diffuseTerm = Math.pow(THREE.MathUtils.clamp(ndotl, 0, 1), 0.45);
          litAccum += (pl.weight / totalLightWeight) * falloff * diffuseTerm * visibility;
        }

        shadowFactor = THREE.MathUtils.lerp(ambientFloor, 1.0, THREE.MathUtils.clamp(litAccum * 1.45, 0, 1));
        lastShadowFactor = shadowFactor;
      } else if (opts.bakeShadows && preparedLights.length > 0) {
        shadowFactor = lastShadowFactor;
      }

      rawShade[i] = THREE.MathUtils.clamp(aoFactor * shadowFactor, ambientFloor * 0.65, 1.0);
    }

    // 3-pass welded-seam Laplacian smoothing for silky-smooth, noiseless baked shadows & AO
    const smoothed = smoothVertexAO(geo, rawShade, 3);

    const colors = new Float32Array(pos.count * 3);
    for (let i = 0; i < pos.count; i++) {
      const s = smoothed[i];
      const i3 = i * 3;
      if (baseColors) {
        colors[i3] = baseColors[i3] * s;
        colors[i3 + 1] = baseColors[i3 + 1] * s;
        colors[i3 + 2] = baseColors[i3 + 2] * s;
      } else {
        colors[i3] = s;
        colors[i3 + 1] = s;
        colors[i3 + 2] = s;
      }
    }

    geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    geo.attributes.color.needsUpdate = true;

    const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    mats.forEach((m) => {
      const std = m as THREE.MeshStandardMaterial;
      if (std && 'vertexColors' in std) {
        if (std.userData._origVertexColors === undefined) {
          std.userData._origVertexColors = std.vertexColors;
        }
        std.vertexColors = true;
        std.needsUpdate = true;
      }
    });

    totalBakedVerts += pos.count;
  }

  return totalBakedVerts;
}

/**
 * Bakes a real soft-blurred ground shadow & contact-AO texture projected from the
 * active shadow-casting lights onto the studio floor plane for embedding in the GLB.
 */
export function bakeGroundShadowTexture(
  root: THREE.Object3D,
  lights: LightShadowBakeOptions['lights'],
  groundOpacity: number,
  shadowRadius: number,
  planeRadius = 6,
): THREE.CanvasTexture {
  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  ctx.clearRect(0, 0, size, size);

  root.updateWorldMatrix(true, true);
  const box = new THREE.Box3().setFromObject(root);
  const minY = box.min.y;
  const center = box.getCenter(new THREE.Vector3());
  const boxSize = box.getSize(new THREE.Vector3());
  const span = Math.max(planeRadius * 2, boxSize.x * 3.5, boxSize.z * 3.5, 4);

  const worldToPx = (wx: number, wz: number): [number, number] => [
    ((wx - center.x) / span + 0.5) * size,
    ((wz - center.z) / span + 0.5) * size,
  ];

  // 1. Soft radial contact AO directly beneath model footprint
  const [cx, cz] = worldToPx(center.x, center.z);
  const footprintPx = (Math.max(boxSize.x, boxSize.z, 0.8) / span) * size * 0.72;
  const contactGrad = ctx.createRadialGradient(cx, cz, footprintPx * 0.05, cx, cz, footprintPx);
  const contactAlpha = Math.min(0.65, groundOpacity * 0.85);
  contactGrad.addColorStop(0, `rgba(0, 0, 0, ${contactAlpha})`);
  contactGrad.addColorStop(0.55, `rgba(0, 0, 0, ${contactAlpha * 0.42})`);
  contactGrad.addColorStop(1, 'rgba(0, 0, 0, 0)');
  ctx.fillStyle = contactGrad;
  ctx.fillRect(0, 0, size, size);

  // 2. Projected cast shadows from active shadow-casting lights
  const activeShadows = lights.filter((l) => l.enabled && l.castShadow && l.intensity > 0.05);
  const castLights = activeShadows.length > 0 ? activeShadows : lights.filter((l) => l.enabled && l.intensity > 0.05).slice(0, 1);

  const meshes: THREE.Mesh[] = [];
  root.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (!mesh.isMesh || !mesh.geometry) return;
    const mat = mesh.material as THREE.MeshPhysicalMaterial;
    if (mat && mat.transparent && mat.transmission && mat.transmission > 0.5) return;
    meshes.push(mesh);
  });

  const blurPx = Math.max(2, Math.min(18, shadowRadius * 2.2));
  const vA = new THREE.Vector3();
  const vB = new THREE.Vector3();
  const vC = new THREE.Vector3();

  for (const light of castLights) {
    const lPos = new THREE.Vector3(light.position[0], light.position[1], light.position[2]);
    const lTgt = new THREE.Vector3(light.target[0], light.target[1], light.target[2]);
    const dir = lPos.clone().sub(lTgt).normalize();

    const perLightAlpha = Math.min(0.68, (groundOpacity * 0.95) / Math.max(castLights.length, 1));
    ctx.save();
    ctx.filter = `blur(${blurPx}px)`;
    ctx.fillStyle = `rgba(0, 0, 0, ${perLightAlpha.toFixed(3)})`;
    ctx.beginPath();

    for (const mesh of meshes) {
      const geo = mesh.geometry;
      const pos = geo.getAttribute('position');
      if (!pos) continue;
      const idx = geo.index;
      const triCount = idx ? Math.floor(idx.count / 3) : Math.floor(pos.count / 3);
      const triStride = triCount > 3500 ? Math.ceil(triCount / 2500) : 1;

      for (let t = 0; t < triCount; t += triStride) {
        const i0 = idx ? idx.getX(t * 3) : t * 3;
        const i1 = idx ? idx.getX(t * 3 + 1) : t * 3 + 1;
        const i2 = idx ? idx.getX(t * 3 + 2) : t * 3 + 2;

        vA.fromBufferAttribute(pos, i0).applyMatrix4(mesh.matrixWorld);
        vB.fromBufferAttribute(pos, i1).applyMatrix4(mesh.matrixWorld);
        vC.fromBufferAttribute(pos, i2).applyMatrix4(mesh.matrixWorld);

        const proj = (v: THREE.Vector3): [number, number] | null => {
          const dy = light.type === 'directional' ? dir.y : lPos.y - v.y;
          if (dy <= 0.05) return null;
          const dx = light.type === 'directional' ? dir.x : lPos.x - v.x;
          const dz = light.type === 'directional' ? dir.z : lPos.z - v.z;
          const h = Math.max(0, v.y - minY);
          const k = h / dy;
          return worldToPx(v.x - dx * k, v.z - dz * k);
        };

        const p0 = proj(vA);
        const p1 = proj(vB);
        const p2 = proj(vC);
        if (!p0 || !p1 || !p2) continue;

        ctx.moveTo(p0[0], p0[1]);
        ctx.lineTo(p1[0], p1[1]);
        ctx.lineTo(p2[0], p2[1]);
        ctx.closePath();
      }
    }

    ctx.fill();
    ctx.restore();
  }

  // Soft circular edge fade so the shadow texture never clips at plane borders
  ctx.save();
  ctx.globalCompositeOperation = 'destination-in';
  const fadeGrad = ctx.createRadialGradient(size / 2, size / 2, size * 0.28, size / 2, size / 2, size * 0.49);
  fadeGrad.addColorStop(0, 'rgba(0,0,0,1)');
  fadeGrad.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = fadeGrad;
  ctx.fillRect(0, 0, size, size);
  ctx.restore();

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.name = 'BakedGroundShadowMap';
  tex.needsUpdate = true;
  return tex;
}
