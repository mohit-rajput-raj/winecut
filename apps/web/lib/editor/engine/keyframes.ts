import type { KeyframePoint, KeyframeProperty, KeyframeTrack } from '../types';
import { evaluateEasing } from './easing';
import { lerp, lerpAngleDeg } from './interpolation';

export function sortKeyframes(points: KeyframePoint[]): KeyframePoint[] {
  return [...points].sort((a, b) => a.time - b.time);
}

/**
 * Deterministically evaluates a single numeric keyframe track at `localTime` (seconds).
 * Handles empty tracks, before-first, after-last, zero-duration pairs, and per-segment easing.
 */
export function evaluateKeyframeTrack(
  track: KeyframeTrack | undefined,
  localTime: number,
  fallbackValue: number,
): number {
  if (!track || track.keyframes.length === 0) {
    return fallbackValue;
  }

  const pts = sortKeyframes(track.keyframes);
  const t = Number.isFinite(localTime) ? localTime : 0;

  if (t <= pts[0]!.time) {
    return pts[0]!.value;
  }
  const last = pts[pts.length - 1]!;
  if (t >= last.time) {
    return last.value;
  }

  for (let i = 0; i < pts.length - 1; i++) {
    const k0 = pts[i]!;
    const k1 = pts[i + 1]!;
    if (t >= k0.time && t <= k1.time) {
      const span = k1.time - k0.time;
      if (span <= 1e-6) {
        return k1.value;
      }
      const rawProgress = (t - k0.time) / span;
      const easedProgress = evaluateEasing(
        rawProgress,
        k0.easing ?? 'easeOutCubic',
        k0.bezier,
        k0.spring,
      );
      if (track.property === 'rotation') {
        return lerpAngleDeg(k0.value, k1.value, easedProgress);
      }
      return lerp(k0.value, k1.value, easedProgress);
    }
  }

  return last.value;
}

export type KeyframeEvaluationMap = Partial<Record<KeyframeProperty, number>>;

/**
 * Evaluates all keyframe tracks for a clip at `localTime` and returns overridden property values.
 */
export function evaluateKeyframeTracks(
  tracks: KeyframeTrack[] | undefined,
  localTime: number,
): KeyframeEvaluationMap {
  if (!tracks || tracks.length === 0) return {};
  const result: KeyframeEvaluationMap = {};
  for (const track of tracks) {
    if (!track.keyframes || track.keyframes.length === 0) continue;
    result[track.property] = evaluateKeyframeTrack(track, localTime, track.keyframes[0]!.value);
  }
  return result;
}

