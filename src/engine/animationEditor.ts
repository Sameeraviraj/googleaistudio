import * as THREE from 'three';
import type { AnimationClipEdit, ProceduralMotionType } from '../types/editor';

function lerpValue(
  values: ArrayLike<number>,
  i0: number,
  i1: number,
  stride: number,
  alpha: number,
  isQuaternion: boolean,
): number[] {
  if (isQuaternion && stride === 4) {
    const q0 = new THREE.Quaternion(
      values[i0 * 4],
      values[i0 * 4 + 1],
      values[i0 * 4 + 2],
      values[i0 * 4 + 3],
    );
    const q1 = new THREE.Quaternion(
      values[i1 * 4],
      values[i1 * 4 + 1],
      values[i1 * 4 + 2],
      values[i1 * 4 + 3],
    );
    q0.slerp(q1, alpha);
    return [q0.x, q0.y, q0.z, q0.w];
  }
  const out: number[] = [];
  for (let k = 0; k < stride; k++) {
    const a = values[i0 * stride + k];
    const b = values[i1 * stride + k];
    out.push(a + (b - a) * alpha);
  }
  return out;
}

function sampleTrackAt(
  track: THREE.KeyframeTrack,
  time: number,
): number[] {
  const times = track.times;
  const values = track.values;
  const stride = track.getValueSize();
  const isQuat = track instanceof THREE.QuaternionKeyframeTrack;

  if (times.length === 0) return new Array(stride).fill(0);
  if (time <= times[0]) {
    return Array.from({ length: stride }, (_, k) => values[k]);
  }
  const last = times.length - 1;
  if (time >= times[last]) {
    return Array.from({ length: stride }, (_, k) => values[last * stride + k]);
  }

  // Binary search segment
  let lo = 0;
  let hi = last;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (times[mid] <= time) lo = mid;
    else hi = mid;
  }
  const t0 = times[lo];
  const t1 = times[hi];
  const alpha = t1 > t0 ? (time - t0) / (t1 - t0) : 0;
  return lerpValue(values, lo, hi, stride, alpha, isQuat);
}

/**
 * Bakes trim range, reverse flag, ping-pong mirroring, speed scaling, and rename
 * directly into a standard THREE.AnimationClip ready for GLTFExporter embedding.
 */
export function bakeClipEdits(
  sourceClip: THREE.AnimationClip,
  edit: AnimationClipEdit,
): THREE.AnimationClip {
  const origDur = Math.max(sourceClip.duration, 0.001);
  const start = THREE.MathUtils.clamp(edit.trimStart, 0, origDur);
  const end = THREE.MathUtils.clamp(Math.max(edit.trimEnd, start + 0.02), start + 0.02, origDur);
  const trimDuration = Math.max(0.02, end - start);
  const speed = THREE.MathUtils.clamp(edit.speed, 0.1, 4.0);

  const newTracks: THREE.KeyframeTrack[] = [];

  for (const track of sourceClip.tracks) {
    const stride = track.getValueSize();
    const isDiscrete = track instanceof THREE.BooleanKeyframeTrack || track instanceof THREE.StringKeyframeTrack;

    if (isDiscrete) {
      // Preserve discrete tracks within trim bounds
      const keptTimes: number[] = [];
      const keptVals: (number | string | boolean)[] = [];
      for (let i = 0; i < track.times.length; i++) {
        const t = track.times[i];
        if (t >= start && t <= end) {
          keptTimes.push((t - start) / speed);
          for (let k = 0; k < stride; k++) {
            keptVals.push(track.values[i * stride + k]);
          }
        }
      }
      if (keptTimes.length > 0) {
        const TrackCtor = track.constructor as new (
          name: string,
          times: ArrayLike<number>,
          values: ArrayLike<number | string | boolean>,
        ) => THREE.KeyframeTrack;
        newTracks.push(new TrackCtor(track.name, keptTimes, keptVals));
      }
      continue;
    }

    // Collect trimmed times & interpolated boundary keyframes
    let segTimes: number[] = [0];
    let segVals: number[] = [...sampleTrackAt(track, start)];

    for (let i = 0; i < track.times.length; i++) {
      const t = track.times[i];
      if (t > start + 1e-4 && t < end - 1e-4) {
        segTimes.push(t - start);
        for (let k = 0; k < stride; k++) {
          segVals.push(track.values[i * stride + k]);
        }
      }
    }

    segTimes.push(trimDuration);
    segVals.push(...sampleTrackAt(track, end));

    // Apply reverse
    if (edit.reverse) {
      const revTimes: number[] = [];
      const revVals: number[] = [];
      for (let i = segTimes.length - 1; i >= 0; i--) {
        revTimes.push(trimDuration - segTimes[i]);
        for (let k = 0; k < stride; k++) {
          revVals.push(segVals[i * stride + k]);
        }
      }
      segTimes = revTimes;
      segVals = revVals;
    }

    // Apply ping-pong mirror so external GLB viewers loop seamlessly forward+back
    if (edit.loopMode === 'pingpong' && segTimes.length >= 2) {
      const mirrorTimes = [...segTimes];
      const mirrorVals = [...segVals];
      for (let i = segTimes.length - 2; i >= 0; i--) {
        mirrorTimes.push(trimDuration + (trimDuration - segTimes[i]));
        for (let k = 0; k < stride; k++) {
          mirrorVals.push(segVals[i * stride + k]);
        }
      }
      segTimes = mirrorTimes;
      segVals = mirrorVals;
    }

    // Apply speed (time scaling baked directly into keyframe timestamps)
    const scaledTimes = segTimes.map((t) => t / speed);

    let outTrack: THREE.KeyframeTrack;
    if (track instanceof THREE.QuaternionKeyframeTrack) {
      outTrack = new THREE.QuaternionKeyframeTrack(track.name, scaledTimes, segVals);
    } else if (track instanceof THREE.VectorKeyframeTrack) {
      outTrack = new THREE.VectorKeyframeTrack(track.name, scaledTimes, segVals);
    } else if (track instanceof THREE.ColorKeyframeTrack) {
      outTrack = new THREE.ColorKeyframeTrack(track.name, scaledTimes, segVals);
    } else {
      outTrack = new THREE.NumberKeyframeTrack(track.name, scaledTimes, segVals);
    }
    outTrack.setInterpolation(track.getInterpolation());
    newTracks.push(outTrack);
  }

  const finalDuration =
    (edit.loopMode === 'pingpong' ? trimDuration * 2 : trimDuration) / speed;

  const baked = new THREE.AnimationClip(
    edit.name.trim() || sourceClip.name || 'Animation',
    Math.max(finalDuration, 0.02),
    newTracks,
  );
  return baked;
}

/**
 * Generates a real baked THREE.AnimationClip targeting a specific Object3D node
 * so users can embed motion even on static GLB files.
 */
export function createProceduralClip(
  targetNodeName: string,
  basePosition: THREE.Vector3,
  baseQuaternion: THREE.Quaternion,
  baseScale: THREE.Vector3,
  type: ProceduralMotionType,
  duration = 4,
  amplitude = 1,
  customName?: string,
): THREE.AnimationClip {
  const safeName = targetNodeName || '';
  const prefix = safeName ? `${safeName}.` : '.';
  const samples = 25;
  const times: number[] = [];
  const qTmp = new THREE.Quaternion();
  const deltaQ = new THREE.Quaternion();
  const euler = new THREE.Euler();

  if (type === 'turntable') {
    const quats: number[] = [];
    for (let i = 0; i < samples; i++) {
      const u = i / (samples - 1);
      times.push(u * duration);
      deltaQ.setFromEuler(euler.set(0, u * Math.PI * 2, 0));
      qTmp.copy(baseQuaternion).multiply(deltaQ);
      quats.push(qTmp.x, qTmp.y, qTmp.z, qTmp.w);
    }
    return new THREE.AnimationClip(
      customName || 'Turntable Spin',
      duration,
      [new THREE.QuaternionKeyframeTrack(`${prefix}quaternion`, times, quats)],
    );
  }

  if (type === 'hover') {
    const positions: number[] = [];
    const offset = 0.22 * amplitude;
    for (let i = 0; i < samples; i++) {
      const u = i / (samples - 1);
      times.push(u * duration);
      const y = basePosition.y + Math.sin(u * Math.PI * 2) * offset;
      positions.push(basePosition.x, y, basePosition.z);
    }
    return new THREE.AnimationClip(
      customName || 'Gentle Hover',
      duration,
      [new THREE.VectorKeyframeTrack(`${prefix}position`, times, positions)],
    );
  }

  if (type === 'pulse') {
    const scales: number[] = [];
    const amount = 0.08 * amplitude;
    for (let i = 0; i < samples; i++) {
      const u = i / (samples - 1);
      times.push(u * duration);
      const f = 1 + Math.sin(u * Math.PI * 2) * amount;
      scales.push(baseScale.x * f, baseScale.y * f, baseScale.z * f);
    }
    return new THREE.AnimationClip(
      customName || 'Breathing Pulse',
      duration,
      [new THREE.VectorKeyframeTrack(`${prefix}scale`, times, scales)],
    );
  }

  // Pendulum sway
  const quats: number[] = [];
  const maxAngle = THREE.MathUtils.degToRad(18 * amplitude);
  for (let i = 0; i < samples; i++) {
    const u = i / (samples - 1);
    times.push(u * duration);
    deltaQ.setFromEuler(euler.set(0, Math.sin(u * Math.PI * 2) * maxAngle, 0));
    qTmp.copy(baseQuaternion).multiply(deltaQ);
    quats.push(qTmp.x, qTmp.y, qTmp.z, qTmp.w);
  }
  return new THREE.AnimationClip(
    customName || 'Pendulum Sway',
    duration,
    [new THREE.QuaternionKeyframeTrack(`${prefix}quaternion`, times, quats)],
  );
}
