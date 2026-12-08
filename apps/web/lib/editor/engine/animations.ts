import type {
  AnimationSlot,
  EasingName,
  TimelineClip,
} from '../types';
import {
  clamp,
  clamp01,
  deterministicNoise,
  evaluateEasing,
  smoothDeterministicNoise,
} from './easing';
import { lerp } from './interpolation';
import { evaluateKeyframeTracks, type KeyframeEvaluationMap } from './keyframes';

export type AnimationDirection = 'in' | 'out' | 'middle';

export interface AnimationPresetDef {
  id: string;
  label: string;
  direction: AnimationDirection;
  defaultDuration: number;
  defaultEasing?: EasingName;
  description?: string;
}

export const ANIMATION_BUNDLES: AnimationPresetDef[] = [
  { id: 'none', label: 'None', direction: 'in', defaultDuration: 0 },
  // ── IN PRESETS ──
  { id: 'fade-in', label: 'Fade In', direction: 'in', defaultDuration: 0.45, defaultEasing: 'easeOutCubic' },
  { id: 'rise-in', label: 'Rise Blur', direction: 'in', defaultDuration: 0.5, defaultEasing: 'easeOutCubic' },
  { id: 'pop-in', label: 'Pop Bounce', direction: 'in', defaultDuration: 0.45, defaultEasing: 'easeOutBack' },
  { id: 'elastic-pop', label: 'Elastic Overshoot', direction: 'in', defaultDuration: 0.6, defaultEasing: 'easeOutElastic' },
  { id: 'spring-in', label: 'Spring Physics', direction: 'in', defaultDuration: 0.65, defaultEasing: 'spring' },
  { id: 'slam-in', label: 'Slam Impact', direction: 'in', defaultDuration: 0.35, defaultEasing: 'easeOutExpo' },
  { id: 'slide-up', label: 'Slide Up', direction: 'in', defaultDuration: 0.45, defaultEasing: 'easeOutCubic' },
  { id: 'slide-down', label: 'Slide Down', direction: 'in', defaultDuration: 0.45, defaultEasing: 'easeOutCubic' },
  { id: 'slide-left', label: 'Slide Left', direction: 'in', defaultDuration: 0.45, defaultEasing: 'easeOutCubic' },
  { id: 'slide-right', label: 'Slide Right', direction: 'in', defaultDuration: 0.45, defaultEasing: 'easeOutCubic' },
  { id: 'zoom-in', label: 'Zoom In', direction: 'in', defaultDuration: 0.5, defaultEasing: 'easeOutCubic' },
  { id: 'whip-zoom', label: 'Whip Zoom', direction: 'in', defaultDuration: 0.35, defaultEasing: 'easeOutExpo' },
  { id: 'drop-bounce', label: 'Drop Bounce', direction: 'in', defaultDuration: 0.65, defaultEasing: 'easeOutBounce' },
  { id: 'spin-in', label: 'Spin In', direction: 'in', defaultDuration: 0.5, defaultEasing: 'easeOutCubic' },
  { id: 'roll-in', label: 'Roll Spin', direction: 'in', defaultDuration: 0.55, defaultEasing: 'easeOutCubic' },
  { id: 'swing-in', label: 'Pendulum Swing', direction: 'in', defaultDuration: 0.6, defaultEasing: 'easeOutElastic' },
  { id: 'stretch-in', label: 'Stretch Snap', direction: 'in', defaultDuration: 0.4, defaultEasing: 'easeOutExpo' },
  { id: 'blur-in', label: 'Rack Focus Blur', direction: 'in', defaultDuration: 0.45, defaultEasing: 'easeOutCubic' },
  { id: 'typewriter', label: 'Typewriter Reveal', direction: 'in', defaultDuration: 0.85, defaultEasing: 'linear' },
  { id: 'glitch-in', label: 'Cyber Glitch', direction: 'in', defaultDuration: 0.4, defaultEasing: 'linear' },
  { id: 'mask-up', label: 'Mask Up Reveal', direction: 'in', defaultDuration: 0.45, defaultEasing: 'easeOutCubic' },
  { id: 'wipe-right', label: 'Wipe Right', direction: 'in', defaultDuration: 0.45, defaultEasing: 'easeOutCubic' },
  { id: 'wipe-left', label: 'Wipe Left', direction: 'in', defaultDuration: 0.45, defaultEasing: 'easeOutCubic' },
  { id: 'reveal-center', label: 'Center Split', direction: 'in', defaultDuration: 0.45, defaultEasing: 'easeOutCubic' },
  { id: 'iris-in', label: 'Iris Circle', direction: 'in', defaultDuration: 0.5, defaultEasing: 'easeOutCubic' },

  // ── OUT PRESETS ──
  { id: 'fade-out', label: 'Fade Out', direction: 'out', defaultDuration: 0.45, defaultEasing: 'easeInCubic' },
  { id: 'shrink-out', label: 'Shrink Out', direction: 'out', defaultDuration: 0.4, defaultEasing: 'easeInBack' },
  { id: 'slide-out-down', label: 'Slide Down', direction: 'out', defaultDuration: 0.45, defaultEasing: 'easeInCubic' },
  { id: 'slide-out-up', label: 'Slide Up', direction: 'out', defaultDuration: 0.45, defaultEasing: 'easeInCubic' },
  { id: 'slide-out-left', label: 'Slide Left', direction: 'out', defaultDuration: 0.45, defaultEasing: 'easeInCubic' },
  { id: 'slide-out-right', label: 'Slide Right', direction: 'out', defaultDuration: 0.45, defaultEasing: 'easeInCubic' },
  { id: 'zoom-out', label: 'Zoom Out', direction: 'out', defaultDuration: 0.5, defaultEasing: 'easeInCubic' },
  { id: 'whip-exit', label: 'Whip Exit', direction: 'out', defaultDuration: 0.3, defaultEasing: 'easeInExpo' },
  { id: 'spin-out', label: 'Spin Out', direction: 'out', defaultDuration: 0.5, defaultEasing: 'easeInCubic' },
  { id: 'blur-out', label: 'Blur Dissolve', direction: 'out', defaultDuration: 0.45, defaultEasing: 'easeInCubic' },
  { id: 'glitch-out', label: 'Glitch Exit', direction: 'out', defaultDuration: 0.35, defaultEasing: 'linear' },
  { id: 'wipe-out', label: 'Wipe Out', direction: 'out', defaultDuration: 0.45, defaultEasing: 'easeInCubic' },
  { id: 'disintegrate', label: 'Drift Disintegrate', direction: 'out', defaultDuration: 0.55, defaultEasing: 'easeInCubic' },

  // ── MIDDLE LOOP PRESETS ──
  { id: 'pulse', label: 'Beat Pulse', direction: 'middle', defaultDuration: 0.8 },
  { id: 'breathe', label: 'Soft Breathe', direction: 'middle', defaultDuration: 2.2 },
  { id: 'float', label: 'Gentle Float', direction: 'middle', defaultDuration: 2.0 },
  { id: 'pendulum', label: 'Pendulum Sway', direction: 'middle', defaultDuration: 1.6 },
  { id: 'heartbeat', label: 'Heartbeat Thump', direction: 'middle', defaultDuration: 1.0 },
  { id: 'jitter-shake', label: 'Camera Shake', direction: 'middle', defaultDuration: 0.4 },
  { id: 'slow-zoom', label: 'Slow Push Zoom', direction: 'middle', defaultDuration: 4.0 },
  { id: 'wave', label: 'Kinetic Wave', direction: 'middle', defaultDuration: 1.4 },
  { id: 'flicker', label: 'Neon Flicker', direction: 'middle', defaultDuration: 1.2 },
  { id: 'spin-loop', label: 'Slow Spin', direction: 'middle', defaultDuration: 3.0 },
  { id: 'glitch-loop', label: 'Digital Glitch', direction: 'middle', defaultDuration: 1.0 },
];

export interface ClipRectInsets {
  top: number; // 0..1 fraction cropped from top
  right: number;
  bottom: number;
  left: number;
}

export interface GlitchEffectState {
  jitterX: number;
  redOffsetPx: number;
  cyanOffsetPx: number;
  hueRotateDeg: number;
}

export interface MotionDelta {
  dx: number;
  dy: number;
  scaleX: number;
  scaleY: number;
  rotation: number;
  opacity: number;
  blur: number;
  revealProgress: number; // 0..1 (1 = full text visible; <1 for typewriter)
  clipMask: ClipRectInsets | null;
  irisRadius: number | null; // 0..1.5 normalized radius fraction
  glitch: GlitchEffectState | null;
}

export interface UnitMotionDelta extends MotionDelta {
  index: number;
  text: string;
}

export interface EvaluatedClipState {
  x: number;
  y: number;
  scaleX: number;
  scaleY: number;
  rotation: number;
  opacity: number;
  blur: number;
  trackingOffset: number;
  fontSizeOverride?: number;
  glowBlurOverride?: number;
  revealProgress: number;
  clipMask: ClipRectInsets | null;
  irisRadius: number | null;
  glitch: GlitchEffectState | null;
  motion: MotionDelta;
  keyframeValues: KeyframeEvaluationMap;
}

export function createNeutralMotion(): MotionDelta {
  return {
    dx: 0,
    dy: 0,
    scaleX: 1,
    scaleY: 1,
    rotation: 0,
    opacity: 1,
    blur: 0,
    revealProgress: 1,
    clipMask: null,
    irisRadius: null,
    glitch: null,
  };
}

function resolveLegacyPresetIn(clip: TimelineClip): AnimationSlot | undefined {
  if (clip.animations?.in && clip.animations.in.presetId !== 'none') {
    return clip.animations.in;
  }
  switch (clip.animationPreset) {
    case 'fade':
      return { presetId: 'fade-in', duration: Math.max(0.2, clip.fadeIn || 0.35), intensity: 1 };
    case 'pop':
      return { presetId: 'pop-in', duration: Math.max(0.25, clip.fadeIn || 0.35), intensity: 1 };
    case 'typewriter':
      return { presetId: 'typewriter', duration: Math.max(0.4, Math.min(clip.duration * 0.6, 1.0)), intensity: 1 };
    case 'bounce':
      return { presetId: 'drop-bounce', duration: Math.max(0.35, clip.fadeIn || 0.5), intensity: 1 };
    default:
      return undefined;
  }
}

export function orderedStaggerSlot(
  index: number,
  total: number,
  order: AnimationSlot['order'] = 'forward',
): number {
  if (total <= 1) return 0;
  switch (order) {
    case 'reverse':
      return total - 1 - index;
    case 'center':
      return Math.abs(index - (total - 1) / 2);
    case 'edges':
      return (total - 1) / 2 - Math.abs(index - (total - 1) / 2);
    case 'random': {
      const indices = Array.from({ length: total }, (_, i) => i).sort(
        (a, b) => deterministicNoise(a, 11) - deterministicNoise(b, 11),
      );
      return indices.indexOf(index);
    }
    default:
      return index;
  }
}

export function applySlotDelta(
  slot: AnimationSlot | undefined,
  dir: AnimationDirection,
  progress: number, // 0..1 for in/out (where 0 = start of in or start of out), or seconds for middle
  outMotion: MotionDelta,
  seedIndex: number = 0,
): void {
  if (!slot || slot.presetId === 'none') return;
  const k = clamp(slot.intensity ?? 1, 0.1, 2.5);
  const p = clamp01(progress);

  if (dir === 'in') {
    const inv = 1 - p;
    const defaultEase =
      ANIMATION_BUNDLES.find((b) => b.id === slot.presetId)?.defaultEasing ?? 'easeOutCubic';
    const e = slot.easing
      ? evaluateEasing(p, slot.easing, slot.bezier, slot.spring)
      : evaluateEasing(p, defaultEase, slot.bezier, slot.spring);

    switch (slot.presetId) {
      case 'fade-in':
        outMotion.opacity *= e;
        break;
      case 'rise-in':
        outMotion.opacity *= e;
        outMotion.dy += 56 * k * (1 - e);
        outMotion.blur += 10 * k * (1 - e);
        break;
      case 'pop-in': {
        const s = lerp(0.35, 1, slot.easing ? e : evaluateEasing(p, 'easeOutBack'));
        outMotion.scaleX *= Math.max(0.05, s);
        outMotion.scaleY *= Math.max(0.05, s);
        outMotion.opacity *= clamp01(p * 3.2);
        break;
      }
      case 'elastic-pop': {
        const s = lerp(0.3, 1, evaluateEasing(p, 'easeOutElastic'));
        outMotion.scaleX *= Math.max(0.05, s);
        outMotion.scaleY *= Math.max(0.05, s);
        outMotion.opacity *= clamp01(p * 3.5);
        break;
      }
      case 'spring-in': {
        const sp = evaluateEasing(p, 'spring', slot.bezier, slot.spring ?? { stiffness: 210, damping: 14 });
        outMotion.scaleX *= lerp(0.55, 1, sp);
        outMotion.scaleY *= lerp(0.55, 1, sp);
        outMotion.dy += 34 * k * (1 - sp);
        outMotion.opacity *= clamp01(p * 3.0);
        break;
      }
      case 'slam-in': {
        const slamEase = evaluateEasing(p, slot.easing ?? 'easeOutExpo');
        outMotion.scaleX *= lerp(1 + 1.15 * k, 1, slamEase);
        outMotion.scaleY *= lerp(1 + 1.15 * k, 1, slamEase);
        outMotion.opacity *= clamp01(p * 4);
        break;
      }
      case 'slide-up':
        outMotion.dy += 110 * k * (1 - e);
        outMotion.opacity *= clamp01(p * 2.5);
        break;
      case 'slide-down':
        outMotion.dy -= 110 * k * (1 - e);
        outMotion.opacity *= clamp01(p * 2.5);
        break;
      case 'slide-left':
        outMotion.dx += 160 * k * (1 - e);
        outMotion.opacity *= clamp01(p * 2.5);
        break;
      case 'slide-right':
        outMotion.dx -= 160 * k * (1 - e);
        outMotion.opacity *= clamp01(p * 2.5);
        break;
      case 'zoom-in': {
        const s = lerp(0.38, 1, e);
        outMotion.scaleX *= s;
        outMotion.scaleY *= s;
        outMotion.opacity *= clamp01(p * 2.2);
        break;
      }
      case 'whip-zoom': {
        const s = lerp(1 + 0.85 * k, 1, evaluateEasing(p, 'easeOutExpo'));
        outMotion.scaleX *= s;
        outMotion.scaleY *= s;
        outMotion.blur += 12 * k * inv * inv;
        outMotion.opacity *= clamp01(p * 3);
        break;
      }
      case 'drop-bounce': {
        const b = evaluateEasing(p, 'easeOutBounce');
        outMotion.dy -= 170 * k * (1 - b);
        outMotion.opacity *= clamp01(p * 3.5);
        break;
      }
      case 'spin-in':
        outMotion.rotation -= 180 * k * (1 - e);
        outMotion.scaleX *= lerp(0.25, 1, e);
        outMotion.scaleY *= lerp(0.25, 1, e);
        outMotion.opacity *= clamp01(p * 2.5);
        break;
      case 'roll-in':
        outMotion.dx -= 140 * k * (1 - e);
        outMotion.rotation -= 240 * k * (1 - e);
        outMotion.opacity *= clamp01(p * 2.2);
        break;
      case 'swing-in': {
        const el = evaluateEasing(p, 'easeOutElastic');
        outMotion.rotation += (1 - el) * 38 * k;
        outMotion.opacity *= clamp01(p * 3);
        break;
      }
      case 'stretch-in': {
        const ex = evaluateEasing(p, 'easeOutExpo');
        outMotion.scaleX *= lerp(1 + 1.2 * k, 1, ex);
        outMotion.scaleY *= lerp(0.65, 1, ex);
        outMotion.opacity *= clamp01(p * 2.8);
        break;
      }
      case 'blur-in':
        outMotion.opacity *= e;
        outMotion.blur += 16 * k * (1 - e);
        break;
      case 'typewriter':
        outMotion.revealProgress = Math.min(outMotion.revealProgress, clamp01(p));
        outMotion.opacity *= p > 0.001 ? 1 : 0;
        break;
      case 'glitch-in': {
        outMotion.opacity *= p > 0 ? 1 : 0;
        if (p < 0.99) {
          const step = Math.floor(p * 16);
          const amp = (1 - p) * 26 * k;
          const jx = deterministicNoise(step + seedIndex * 3, 4) * amp;
          outMotion.dx += jx;
          outMotion.glitch = {
            jitterX: jx,
            redOffsetPx: amp * 0.45,
            cyanOffsetPx: -amp * 0.45,
            hueRotateDeg: deterministicNoise(step, 9) * 50 * (1 - p),
          };
        }
        break;
      }
      case 'mask-up':
        outMotion.dy += 28 * k * (1 - e);
        outMotion.clipMask = { top: clamp01(1 - e), right: 0, bottom: 0, left: 0 };
        break;
      case 'wipe-right':
        outMotion.clipMask = { top: 0, right: clamp01(1 - e), bottom: 0, left: 0 };
        break;
      case 'wipe-left':
        outMotion.clipMask = { top: 0, right: 0, bottom: 0, left: clamp01(1 - e) };
        break;
      case 'reveal-center':
        outMotion.clipMask = {
          top: 0,
          right: clamp01((1 - e) * 0.5),
          bottom: 0,
          left: clamp01((1 - e) * 0.5),
        };
        break;
      case 'iris-in':
        outMotion.irisRadius = Math.max(0.01, e * 1.15);
        outMotion.opacity *= clamp01(p * 4);
        break;
    }
  } else if (dir === 'out') {
    const defaultEase =
      ANIMATION_BUNDLES.find((b) => b.id === slot.presetId)?.defaultEasing ?? 'easeInCubic';
    const e = slot.easing
      ? evaluateEasing(p, slot.easing, slot.bezier, slot.spring)
      : evaluateEasing(p, defaultEase, slot.bezier, slot.spring);

    switch (slot.presetId) {
      case 'fade-out':
        outMotion.opacity *= 1 - e;
        break;
      case 'shrink-out': {
        const s = lerp(1, 0.15, e);
        outMotion.scaleX *= Math.max(0.02, s);
        outMotion.scaleY *= Math.max(0.02, s);
        outMotion.opacity *= 1 - clamp01(p * 1.25);
        break;
      }
      case 'slide-out-down':
        outMotion.dy += 120 * k * e;
        outMotion.opacity *= 1 - p * 0.85;
        break;
      case 'slide-out-up':
        outMotion.dy -= 120 * k * e;
        outMotion.opacity *= 1 - p * 0.85;
        break;
      case 'slide-out-left':
        outMotion.dx -= 160 * k * e;
        outMotion.opacity *= 1 - p * 0.85;
        break;
      case 'slide-out-right':
        outMotion.dx += 160 * k * e;
        outMotion.opacity *= 1 - p * 0.85;
        break;
      case 'zoom-out': {
        const s = lerp(1, 0.2, e);
        outMotion.scaleX *= s;
        outMotion.scaleY *= s;
        outMotion.opacity *= 1 - e;
        break;
      }
      case 'whip-exit': {
        const s = lerp(1, 1 + 0.9 * k, evaluateEasing(p, 'easeInExpo'));
        outMotion.scaleX *= s;
        outMotion.scaleY *= s;
        outMotion.blur += 14 * k * p;
        outMotion.opacity *= 1 - p;
        break;
      }
      case 'spin-out':
        outMotion.rotation += 180 * k * e;
        outMotion.scaleX *= Math.max(0.05, 1 - e * 0.8);
        outMotion.scaleY *= Math.max(0.05, 1 - e * 0.8);
        outMotion.opacity *= 1 - e;
        break;
      case 'blur-out':
        outMotion.opacity *= 1 - e;
        outMotion.blur += 16 * k * e;
        break;
      case 'glitch-out': {
        outMotion.opacity *= 1 - p;
        if (p > 0.01) {
          const step = Math.floor(p * 16);
          const amp = p * 28 * k;
          outMotion.dx += deterministicNoise(step + seedIndex * 5, 12) * amp;
          outMotion.glitch = {
            jitterX: deterministicNoise(step, 3) * amp,
            redOffsetPx: amp * 0.5,
            cyanOffsetPx: -amp * 0.5,
            hueRotateDeg: deterministicNoise(step, 8) * 70 * p,
          };
        }
        break;
      }
      case 'wipe-out':
        outMotion.clipMask = { top: 0, right: 0, bottom: 0, left: clamp01(e) };
        break;
      case 'disintegrate':
        outMotion.opacity *= 1 - e;
        outMotion.dx += 32 * k * e;
        outMotion.dy -= 26 * k * e;
        outMotion.rotation += 14 * k * e;
        outMotion.blur += 12 * k * e;
        break;
    }
  } else if (dir === 'middle') {
    const t = progress; // local seconds
    const period = Math.max(0.25, slot.duration || 1.2);
    const omega = (Math.PI * 2) / period;

    switch (slot.presetId) {
      case 'pulse': {
        const s = 1 + Math.sin(t * omega) * 0.08 * k;
        outMotion.scaleX *= s;
        outMotion.scaleY *= s;
        break;
      }
      case 'breathe': {
        const s = 1 + Math.sin(t * omega) * 0.045 * k;
        outMotion.scaleX *= s;
        outMotion.scaleY *= s;
        break;
      }
      case 'float':
        outMotion.dy += Math.sin(t * omega) * 9 * k;
        outMotion.dx += Math.cos(t * omega * 0.5) * 4 * k;
        break;
      case 'pendulum':
        outMotion.rotation += Math.sin(t * omega) * 5.5 * k;
        break;
      case 'heartbeat': {
        const phase = (t % period) / period;
        const beat = Math.exp(-Math.pow((phase - 0.16) * 14, 2)) * 0.14
          + Math.exp(-Math.pow((phase - 0.34) * 14, 2)) * 0.09;
        const s = 1 + beat * k;
        outMotion.scaleX *= s;
        outMotion.scaleY *= s;
        break;
      }
      case 'jitter-shake': {
        const nX = smoothDeterministicNoise(t * 22, 2);
        const nY = smoothDeterministicNoise(t * 24, 7);
        const nR = smoothDeterministicNoise(t * 18, 13);
        outMotion.dx += nX * 7.5 * k;
        outMotion.dy += nY * 6.5 * k;
        outMotion.rotation += nR * 1.8 * k;
        break;
      }
      case 'slow-zoom': {
        const ramp = Math.min(0.4 * k, t * 0.04 * k);
        outMotion.scaleX *= 1 + ramp;
        outMotion.scaleY *= 1 + ramp;
        break;
      }
      case 'wave':
        outMotion.dy += Math.sin(t * omega + seedIndex * 0.65) * 10 * k;
        break;
      case 'flicker':
        if (deterministicNoise(Math.floor(t * 16), seedIndex + 2) < -0.55) {
          outMotion.opacity *= 0.25;
        }
        break;
      case 'spin-loop':
        outMotion.rotation += (t / period) * 360 * k;
        break;
      case 'glitch-loop': {
        const g = deterministicNoise(Math.floor(t * 18), seedIndex + 9);
        if (g > 0.68) {
          const amp = 14 * k;
          outMotion.dx += deterministicNoise(Math.floor(t * 36), seedIndex + 1) * amp;
          outMotion.glitch = {
            jitterX: amp * 0.5,
            redOffsetPx: 5 * k,
            cyanOffsetPx: -5 * k,
            hueRotateDeg: 85,
          };
        }
        break;
      }
    }
  }
}

/**
 * Pure deterministic evaluator of clip motion, transform, keyframes, and reveal state
 * at `localTime` (seconds relative to `clip.timelineStart`). Identical in preview and export.
 */
export function evaluateClipState(clip: TimelineClip, localTime: number): EvaluatedClipState {
  const m = createNeutralMotion();
  const dur = Math.max(0.05, clip.duration || 4);
  const t = clamp(Number.isFinite(localTime) ? localTime : 0, 0, dur);

  const inSlot = resolveLegacyPresetIn(clip);
  const outSlot = clip.animations?.out;
  const middleSlot = clip.animations?.middle;

  // Proportionally bound In & Out durations so short clips never divide by zero or glitch
  let inDur = inSlot && inSlot.presetId !== 'none' ? Math.max(0.05, inSlot.duration || 0.45) : 0;
  let outDur = outSlot && outSlot.presetId !== 'none' ? Math.max(0.05, outSlot.duration || 0.45) : 0;
  if (inDur + outDur > dur && inDur > 0 && outDur > 0) {
    const scaleDown = dur / (inDur + outDur);
    inDur *= scaleDown;
    outDur *= scaleDown;
  } else {
    if (inDur > dur) inDur = dur;
    if (outDur > dur) outDur = dur;
  }

  // Fallback simple fadeIn/fadeOut if no explicit clip.animations In/Out exist
  if (!inSlot && clip.type === 'text' && clip.fadeIn > 0 && t < Math.min(clip.fadeIn, dur)) {
    m.opacity *= clamp01(t / Math.max(0.01, Math.min(clip.fadeIn, dur)));
  }
  if (!outSlot && clip.type === 'text' && clip.fadeOut > 0 && t > dur - Math.min(clip.fadeOut, dur)) {
    const rem = Math.max(0, dur - t);
    m.opacity *= clamp01(rem / Math.max(0.01, Math.min(clip.fadeOut, dur)));
  }

  // Evaluate In slot
  const inDelay = inSlot?.delay ?? 0;
  if (inSlot && inDur > 0) {
    if (t < inDelay) {
      applySlotDelta(inSlot, 'in', 0, m, 0);
    } else if (t < inDelay + inDur) {
      applySlotDelta(inSlot, 'in', (t - inDelay) / inDur, m, 0);
    }
  }

  // Evaluate Middle Loop slot
  if (middleSlot && middleSlot.presetId !== 'none') {
    applySlotDelta(middleSlot, 'middle', t, m, 0);
  }

  // Evaluate Out slot
  if (outSlot && outDur > 0) {
    const outStart = dur - outDur;
    if (t >= outStart) {
      applySlotDelta(outSlot, 'out', (t - outStart) / outDur, m, 0);
    }
  }

  // Evaluate Keyframe overrides
  const kf = evaluateKeyframeTracks(clip.animations?.keyframes, t);

  const baseX = kf.x ?? clip.transform.x ?? 0;
  const baseY = kf.y ?? clip.transform.y ?? 0;
  const baseScale = kf.scale ?? clip.transform.scale ?? 1;
  const baseScaleX = kf.scaleX ?? baseScale;
  const baseScaleY = kf.scaleY ?? baseScale;
  const baseRot = kf.rotation ?? clip.transform.rotation ?? 0;
  const baseOp = kf.opacity ?? clip.transform.opacity ?? 1;

  return {
    x: baseX + m.dx,
    y: baseY + m.dy,
    scaleX: Math.max(0.01, baseScaleX * m.scaleX),
    scaleY: Math.max(0.01, baseScaleY * m.scaleY),
    rotation: baseRot + m.rotation,
    opacity: clamp01(baseOp * m.opacity),
    blur: Math.max(0, (kf.blur ?? 0) + m.blur),
    trackingOffset: kf.tracking ?? 0,
    fontSizeOverride: kf.fontSize,
    glowBlurOverride: kf.glowBlur,
    revealProgress: m.revealProgress,
    clipMask: m.clipMask,
    irisRadius: m.irisRadius,
    glitch: m.glitch,
    motion: m,
    keyframeValues: kf,
  };
}

/**
 * Evaluates per-unit (`words` or `chars`) staggered animation states when `animations.in.split` is enabled.
 */
export function evaluateSplitUnitStates(
  text: string,
  clip: TimelineClip,
  localTime: number,
): UnitMotionDelta[] {
  const inSlot = resolveLegacyPresetIn(clip);
  const split = inSlot?.split ?? 'none';
  if (split === 'none') {
    return [
      {
        ...evaluateClipMotion(clip, localTime),
        index: 0,
        text,
      },
    ];
  }

  const units =
    split === 'chars'
      ? Array.from(text)
      : text.split(/(\s+)/).filter((part) => part.length > 0);

  const dur = Math.max(0.05, clip.duration || 4);
  const t = clamp(Number.isFinite(localTime) ? localTime : 0, 0, dur);
  const stagger = inSlot?.stagger ?? (split === 'chars' ? 0.035 : 0.08);
  const unitInDur = Math.max(0.08, inSlot?.duration ?? 0.35);
  const outSlot = clip.animations?.out;
  const outDur = outSlot && outSlot.presetId !== 'none' ? Math.max(0.05, outSlot.duration || 0.4) : 0;

  return units.map((unitText, idx) => {
    const m = createNeutralMotion();
    const orderIdx = orderedStaggerSlot(idx, units.length, inSlot?.order ?? 'forward');
    const unitStart = (inSlot?.delay ?? 0) + orderIdx * stagger;
    if (inSlot && inSlot.presetId !== 'none') {
      const unitP = clamp01((t - unitStart) / unitInDur);
      if (unitP < 1) {
        applySlotDelta(inSlot, 'in', unitP, m, idx);
      }
    }
    if (clip.animations?.middle && clip.animations.middle.presetId !== 'none') {
      applySlotDelta(clip.animations.middle, 'middle', t, m, idx);
    }
    if (outSlot && outDur > 0 && t >= dur - outDur) {
      applySlotDelta(outSlot, 'out', (t - (dur - outDur)) / outDur, m, idx);
    }
    return {
      ...m,
      index: idx,
      text: unitText,
    };
  });
}

/**
 * Backward-compatible motion delta helper used across preview and export compositors.
 */
export function evaluateClipMotion(clip: TimelineClip, localTime: number): MotionDelta {
  return evaluateClipState(clip, localTime).motion;
}

/**
 * Determines whether a text or sticker clip has ANY time-varying animation (keyframes, In/Out/Middle motion)
 * so export can decide between static-image fast-path vs per-frame animated RGBA sequence rendering.
 */
export function hasTimeVaryingAnimation(clip: TimelineClip): boolean {
  if (clip.animations?.keyframes && clip.animations.keyframes.some((tr) => tr.keyframes.length > 1)) {
    return true;
  }
  const hasIn =
    (clip.animations?.in && clip.animations.in.presetId !== 'none') ||
    Boolean(clip.animationPreset);
  const hasOut = Boolean(clip.animations?.out && clip.animations.out.presetId !== 'none');
  const hasMiddle = Boolean(
    clip.animations?.middle && clip.animations.middle.presetId !== 'none',
  );
  const hasSimpleFades = clip.type === 'text' && ((clip.fadeIn || 0) > 0.01 || (clip.fadeOut || 0) > 0.01);
  return Boolean(hasIn || hasOut || hasMiddle || hasSimpleFades);
}
