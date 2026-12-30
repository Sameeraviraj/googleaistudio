import * as THREE from 'three';

function createDialTexture(maxAnisotropy: number): THREE.CanvasTexture {
  const width = 1024;
  const height = 128;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#1f242c';
  ctx.fillRect(0, 0, width, height);

  // Brushed horizontal grain
  for (let y = 0; y < height; y += 2) {
    const shade = 28 + Math.floor(Math.sin(y * 0.7) * 5 + (y % 4));
    ctx.fillStyle = `rgb(${shade}, ${shade + 4}, ${shade + 10})`;
    ctx.fillRect(0, y, width, 1);
  }

  // Engraved degree ticks
  ctx.strokeStyle = '#d4b375';
  ctx.fillStyle = '#e5cfa0';
  ctx.font = '600 22px monospace';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  for (let i = 0; i < 72; i++) {
    const x = (i / 72) * width;
    const isMajor = i % 6 === 0;
    const isMid = i % 3 === 0;
    ctx.lineWidth = isMajor ? 3 : 1.5;
    ctx.beginPath();
    ctx.moveTo(x, height - (isMajor ? 48 : isMid ? 34 : 22));
    ctx.lineTo(x, height - 6);
    ctx.stroke();

    if (isMajor) {
      const deg = (i * 5) % 360;
      ctx.fillText(String(deg).padStart(3, '0'), x, 42);
    }
  }

  // Top amber accent pinstripe
  ctx.fillStyle = '#d98a2b';
  ctx.fillRect(0, 6, width, 4);

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.ClampToEdgeWrapping;
  texture.anisotropy = Math.min(maxAnisotropy, 8);
  texture.needsUpdate = true;
  return texture;
}

function createCeramicTexture(maxAnisotropy: number): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#d8d5ce';
  ctx.fillRect(0, 0, size, size);

  // Subtle mineral speckles
  let seed = 4219;
  const rand = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };
  for (let i = 0; i < 1800; i++) {
    const x = rand() * size;
    const y = rand() * size;
    const r = 0.6 + rand() * 1.4;
    const alpha = 0.04 + rand() * 0.08;
    ctx.fillStyle = rand() > 0.5 ? `rgba(110,104,96,${alpha})` : `rgba(255,252,245,${alpha})`;
    ctx.fillRect(x, y, r, r);
  }

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.repeat.set(2, 2);
  texture.anisotropy = Math.min(maxAnisotropy, 8);
  return texture;
}

export interface DefaultModelBundle {
  scene: THREE.Group;
  animations: THREE.AnimationClip[];
}

/**
 * Builds a composite procedural PBR studio gimbal sculpture with calibrated
 * material roughness contrast, crevices for ambient occlusion inspection,
 * brushed brass highlights, optical glass dome, and two embedded keyframe animations.
 */
export function buildDefaultStudioModel(
  maxAnisotropy: number,
  isSoftwareGl: boolean,
): DefaultModelBundle {
  const root = new THREE.Group();
  root.name = 'StudioGimbalSculpture';

  const dialMap = createDialTexture(maxAnisotropy);
  const ceramicMap = createCeramicTexture(maxAnisotropy);

  // Materials with intentional roughness contrast (>= 0.25 between adjacent parts)
  const anodizedDark = new THREE.MeshStandardMaterial({
    name: 'AnodizedSlate',
    color: 0x262b34,
    metalness: 0.72,
    roughness: 0.42,
  });

  const brushedBrass = new THREE.MeshStandardMaterial({
    name: 'BrushedBrass',
    color: 0xcfa360,
    metalness: 0.92,
    roughness: 0.22,
  });

  const satinCopper = new THREE.MeshStandardMaterial({
    name: 'SatinCopper',
    color: 0xb8704a,
    metalness: 0.88,
    roughness: 0.34,
  });

  const matteCeramic = new THREE.MeshStandardMaterial({
    name: 'MatteCeramic',
    color: 0xdedad2,
    map: ceramicMap,
    metalness: 0.04,
    roughness: 0.78,
  });

  const rubberMat = new THREE.MeshStandardMaterial({
    name: 'VulcanizedRubber',
    color: 0x1b1e23,
    metalness: 0.0,
    roughness: 0.88,
  });

  const dialMat = new THREE.MeshStandardMaterial({
    name: 'CalibratedDial',
    map: dialMap,
    metalness: 0.45,
    roughness: 0.48,
  });

  const opticsMat = new THREE.MeshPhysicalMaterial({
    name: 'OpticalGlass',
    color: 0xdcebf7,
    metalness: 0.0,
    roughness: 0.06,
    transmission: isSoftwareGl ? 0 : 0.88,
    transparent: true,
    opacity: isSoftwareGl ? 0.36 : 1.0,
    ior: 1.54,
    thickness: 0.45,
    clearcoat: 1.0,
    clearcoatRoughness: 0.05,
    depthWrite: false,
  });

  const irisEmissive = new THREE.MeshStandardMaterial({
    name: 'ApertureCore',
    color: 0x20150c,
    emissive: 0xf59e0b,
    emissiveIntensity: 1.65,
    metalness: 0.2,
    roughness: 0.28,
  });

  // 1. Stepped Lathe Base Plinth (bottom strictly at y = 0)
  const plinthPoints = [
    new THREE.Vector2(0.0, 0.0),
    new THREE.Vector2(1.12, 0.0),
    new THREE.Vector2(1.16, 0.04),
    new THREE.Vector2(1.14, 0.14),
    new THREE.Vector2(1.06, 0.20),
    new THREE.Vector2(0.96, 0.20),
    new THREE.Vector2(0.96, 0.28),
    new THREE.Vector2(0.84, 0.36),
    new THREE.Vector2(0.66, 0.36),
    new THREE.Vector2(0.62, 0.42),
    new THREE.Vector2(0.0, 0.42),
  ];
  const plinthGeo = new THREE.LatheGeometry(plinthPoints, 56);
  const plinth = new THREE.Mesh(plinthGeo, anodizedDark);
  plinth.name = 'BasePlinth';
  root.add(plinth);

  // 2. Rubber cushion feet ring inset at bottom
  const footGeo = new THREE.TorusGeometry(1.02, 0.032, 12, 48);
  const footRing = new THREE.Mesh(footGeo, rubberMat);
  footRing.rotation.x = Math.PI / 2;
  footRing.position.y = 0.032;
  footRing.name = 'BaseCushionRing';
  root.add(footRing);

  // 3. Instanced Brass Fasteners around plinth terrace
  const boltGeo = new THREE.CylinderGeometry(0.032, 0.036, 0.045, 6);
  const boltCount = 12;
  const bolts = new THREE.InstancedMesh(boltGeo, brushedBrass, boltCount);
  bolts.name = 'PlinthFasteners';
  const dummy = new THREE.Object3D();
  for (let i = 0; i < boltCount; i++) {
    const a = (i / boltCount) * Math.PI * 2;
    dummy.position.set(Math.cos(a) * 0.90, 0.295, Math.sin(a) * 0.90);
    dummy.rotation.set(0, -a, 0);
    dummy.scale.setScalar(1);
    dummy.updateMatrix();
    bolts.setMatrixAt(i, dummy.matrix);
  }
  bolts.instanceMatrix.needsUpdate = true;
  bolts.computeBoundingSphere();
  root.add(bolts);

  // 4. Rotating Azimuth Turret
  const azimuth = new THREE.Group();
  azimuth.name = 'AzimuthStage';
  azimuth.position.y = 0.42;
  root.add(azimuth);

  // Calibrated dial cylinder
  const dialGeo = new THREE.CylinderGeometry(0.64, 0.64, 0.16, 56, 1, true);
  const dial = new THREE.Mesh(dialGeo, dialMat);
  dial.position.y = 0.08;
  dial.name = 'DegreeDialBand';
  azimuth.add(dial);

  // Brass upper collar flange
  const collarGeo = new THREE.CylinderGeometry(0.66, 0.68, 0.05, 56);
  const collar = new THREE.Mesh(collarGeo, brushedBrass);
  collar.position.y = 0.185;
  collar.name = 'AzimuthCollar';
  azimuth.add(collar);

  // Chamfered Extruded Yoke Arms (left & right)
  const armShape = new THREE.Shape();
  armShape.moveTo(-0.16, 0);
  armShape.lineTo(0.16, 0);
  armShape.lineTo(0.19, 0.25);
  armShape.quadraticCurveTo(0.15, 0.85, 0.0, 1.06);
  armShape.quadraticCurveTo(-0.15, 0.85, -0.19, 0.25);
  armShape.closePath();

  const armHole = new THREE.Path();
  armHole.absarc(0, 0.78, 0.075, 0, Math.PI * 2, true);
  armShape.holes.push(armHole);

  const armGeo = new THREE.ExtrudeGeometry(armShape, {
    depth: 0.11,
    bevelEnabled: true,
    bevelThickness: 0.025,
    bevelSize: 0.02,
    bevelSegments: 3,
    curveSegments: 20,
  });
  armGeo.center();

  const armPositions = [-0.66, 0.66];
  armPositions.forEach((x, idx) => {
    const arm = new THREE.Mesh(armGeo, matteCeramic);
    arm.position.set(x, 0.66, 0);
    arm.rotation.y = Math.PI / 2;
    arm.name = idx === 0 ? 'YokeArmLeft' : 'YokeArmRight';
    azimuth.add(arm);

    // Pivot brass bearing cap
    const bearing = new THREE.Mesh(
      new THREE.CylinderGeometry(0.12, 0.12, 0.09, 28),
      brushedBrass,
    );
    bearing.rotation.z = Math.PI / 2;
    bearing.position.set(x + (idx === 0 ? -0.075 : 0.075), 0.90, 0);
    bearing.name = idx === 0 ? 'BearingCapLeft' : 'BearingCapRight';
    azimuth.add(bearing);
  });

  // Ceramic cross bridge supporting the yoke arms
  const bridge = new THREE.Mesh(
    new THREE.BoxGeometry(1.42, 0.12, 0.38),
    anodizedDark,
  );
  bridge.position.y = 0.22;
  bridge.name = 'YokeBridge';
  azimuth.add(bridge);

  // 5. Pitch Gimbal Cradle
  const gimbal = new THREE.Group();
  gimbal.name = 'GimbalCradle';
  gimbal.position.set(0, 0.90, 0);
  azimuth.add(gimbal);

  // Main ceramic optical sphere/shell
  const coreShell = new THREE.Mesh(
    new THREE.SphereGeometry(0.49, 44, 32),
    matteCeramic,
  );
  coreShell.scale.set(1.0, 0.96, 0.92);
  coreShell.name = 'CeramicHousing';
  gimbal.add(coreShell);

  // Rear brass heat-sink / counterweight cap
  const backCap = new THREE.Mesh(
    new THREE.CylinderGeometry(0.28, 0.34, 0.22, 32),
    satinCopper,
  );
  backCap.rotation.x = Math.PI / 2;
  backCap.position.z = -0.39;
  backCap.name = 'RearCounterweight';
  gimbal.add(backCap);

  // Cooling fin rings on rear cap
  for (let i = 0; i < 3; i++) {
    const fin = new THREE.Mesh(
      new THREE.TorusGeometry(0.295 - i * 0.015, 0.018, 10, 36),
      anodizedDark,
    );
    fin.position.z = -0.36 - i * 0.065;
    fin.name = `CoolingFin${i + 1}`;
    gimbal.add(fin);
  }

  // Forward optical barrel assembly (animated along Z for "Lens Focus")
  const barrelGroup = new THREE.Group();
  barrelGroup.name = 'OpticalBarrel';
  barrelGroup.position.z = 0.30;
  gimbal.add(barrelGroup);

  const outerBarrel = new THREE.Mesh(
    new THREE.CylinderGeometry(0.32, 0.36, 0.34, 40),
    anodizedDark,
  );
  outerBarrel.rotation.x = Math.PI / 2;
  outerBarrel.position.z = 0.08;
  outerBarrel.name = 'LensBarrelOuter';
  barrelGroup.add(outerBarrel);

  const focusRing = new THREE.Mesh(
    new THREE.TorusGeometry(0.33, 0.032, 16, 48),
    brushedBrass,
  );
  focusRing.position.z = 0.12;
  focusRing.name = 'FocusRing';
  barrelGroup.add(focusRing);

  const irisRing = new THREE.Mesh(
    new THREE.TorusGeometry(0.18, 0.022, 12, 36),
    irisEmissive,
  );
  irisRing.position.z = 0.24;
  irisRing.name = 'ApertureRing';
  barrelGroup.add(irisRing);

  // Optical glass front dome
  const lensDome = new THREE.Mesh(
    new THREE.SphereGeometry(0.24, 36, 24, 0, Math.PI * 2, 0, Math.PI * 0.46),
    opticsMat,
  );
  lensDome.rotation.x = Math.PI / 2;
  lensDome.position.z = 0.17;
  lensDome.renderOrder = 2;
  lensDome.name = 'OpticalLensDome';
  barrelGroup.add(lensDome);

  // Dark inner optical backing
  const innerBacking = new THREE.Mesh(
    new THREE.CircleGeometry(0.22, 32),
    rubberMat,
  );
  innerBacking.position.z = 0.22;
  innerBacking.name = 'OpticalBacking';
  barrelGroup.add(innerBacking);

  // 6. Tilted Outer Orbital Ring with satin counterweight sphere
  const orbitRing = new THREE.Group();
  orbitRing.name = 'OrbitalRing';
  orbitRing.position.set(0, 1.32, 0);
  orbitRing.rotation.z = THREE.MathUtils.degToRad(22);
  root.add(orbitRing);

  const ringMesh = new THREE.Mesh(
    new THREE.TorusGeometry(0.92, 0.022, 16, 72),
    brushedBrass,
  );
  ringMesh.rotation.x = Math.PI / 2;
  ringMesh.name = 'BrassOrbitTorus';
  orbitRing.add(ringMesh);

  const satelliteNode = new THREE.Mesh(
    new THREE.SphereGeometry(0.085, 24, 20),
    satinCopper,
  );
  satelliteNode.position.set(0.92, 0, 0);
  satelliteNode.name = 'OrbitCounterweight';
  orbitRing.add(satelliteNode);

  // Enable shadow flags on all solid meshes (skip glass dome cast)
  root.traverse((obj) => {
    if ((obj as THREE.Mesh).isMesh) {
      const m = obj as THREE.Mesh;
      const isGlass = m.material === opticsMat;
      m.castShadow = !isGlass;
      m.receiveShadow = !isGlass;
    }
  });

  // Built-in AnimationClip 1: "Gimbal Sweep"
  const sweepTimes = [0, 2, 4, 6, 8];
  const azQuats: number[] = [];
  const azAngles = [0, 0.55, 0, -0.55, 0];
  const qTmp = new THREE.Quaternion();
  const eTmp = new THREE.Euler();
  for (const ang of azAngles) {
    qTmp.setFromEuler(eTmp.set(0, ang, 0));
    azQuats.push(qTmp.x, qTmp.y, qTmp.z, qTmp.w);
  }

  const pitchQuats: number[] = [];
  const pitchAngles = [0, -0.18, 0.12, -0.14, 0];
  for (const ang of pitchAngles) {
    qTmp.setFromEuler(eTmp.set(ang, 0, 0));
    pitchQuats.push(qTmp.x, qTmp.y, qTmp.z, qTmp.w);
  }

  const ringQuats: number[] = [];
  const ringTimes = [0, 2, 4, 6, 8];
  for (let i = 0; i < ringTimes.length; i++) {
    const yaw = (i / 4) * Math.PI * 2;
    qTmp.setFromEuler(eTmp.set(0, yaw, THREE.MathUtils.degToRad(22)));
    ringQuats.push(qTmp.x, qTmp.y, qTmp.z, qTmp.w);
  }

  const clipSweep = new THREE.AnimationClip('Gimbal Sweep', 8, [
    new THREE.QuaternionKeyframeTrack('AzimuthStage.quaternion', sweepTimes, azQuats),
    new THREE.QuaternionKeyframeTrack('GimbalCradle.quaternion', sweepTimes, pitchQuats),
    new THREE.QuaternionKeyframeTrack('OrbitalRing.quaternion', ringTimes, ringQuats),
  ]);

  // Built-in AnimationClip 2: "Lens Focus"
  const focusTimes = [0, 1.5, 3.0, 4.5, 6.0];
  const barrelPositions = [
    0, 0, 0.30,
    0, 0, 0.43,
    0, 0, 0.28,
    0, 0, 0.40,
    0, 0, 0.30,
  ];
  const focusScales = [
    1.0, 1.0, 1.0,
    1.06, 1.06, 1.06,
    0.97, 0.97, 0.97,
    1.04, 1.04, 1.04,
    1.0, 1.0, 1.0,
  ];
  const clipFocus = new THREE.AnimationClip('Lens Focus', 6, [
    new THREE.VectorKeyframeTrack('OpticalBarrel.position', focusTimes, barrelPositions),
    new THREE.VectorKeyframeTrack('FocusRing.scale', focusTimes, focusScales),
  ]);

  return {
    scene: root,
    animations: [clipSweep, clipFocus],
  };
}
