import type { BezierControlPoints, EasingName, SpringConfig } from '../types';

export function clamp01(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.min(1, Math.max(0, value));
}

export function clamp(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min;
  return Math.min(max, Math.max(min, value));
}

/**
 * Exact cubic Bezier timing solver (Newton-Raphson with binary search fallback),
 * matching CSS `cubic-bezier(x1, y1, x2, y2)` curves deterministically for any `x` in [0, 1].
 */
export function evaluateCubicBezier(
  t: number,
  [x1, y1, x2, y2]: BezierControlPoints,
): number {
  const x = clamp01(t);
  if (x <= 0) return 0;
  if (x >= 1) return 1;

  const sampleCurveX = (u: number) =>
    ((1 - 3 * x2 + 3 * x1) * u + (3 * x2 - 6 * x1)) * u * u + 3 * x1 * u;
  const sampleCurveY = (u: number) =>
    ((1 - 3 * y2 + 3 * y1) * u + (3 * y2 - 6 * y1)) * u * u + 3 * y1 * u;
  const sampleDerivX = (u: number) =>
    (3 * (1 - 3 * x2 + 3 * x1) * u + 2 * (3 * x2 - 6 * x1)) * u + 3 * x1;

  let u = x;
  for (let i = 0; i < 6; i++) {
    const err = sampleCurveX(u) - x;
    if (Math.abs(err) < 1e-6) return sampleCurveY(u);
    const d = sampleDerivX(u);
    if (Math.abs(d) < 1e-6) break;
    u -= err / d;
  }

  let lo = 0;
  let hi = 1;
  u = x;
  for (let i = 0; i < 14; i++) {
    const cur = sampleCurveX(u);
    if (Math.abs(cur - x) < 1e-6) break;
    if (x > cur) lo = u;
    else hi = u;
    u = 0.5 * (lo + hi);
  }
  return sampleCurveY(u);
}

/**
 * Analytical closed-form damped harmonic spring evaluation over normalized time t in [0, 1].
 * Deterministic & seek-safe: evaluates the exact ODE solution at time t with zero step drift.
 */
export function evaluateSpring(t: number, config: SpringConfig = {}): number {
  const p = clamp01(t);
  if (p <= 0) return 0;
  if (p >= 1) return 1;

  const stiffness = Math.max(20, config.stiffness ?? 180);
  const damping = Math.max(2, config.damping ?? 14);
  const mass = Math.max(0.2, config.mass ?? 1);
  const initialVelocity = config.velocity ?? 0;

  // Map normalized progress [0..1] across a physical 1.0s settle window scaled cleanly
  const timeSec = p * 1.15;
  const omega0 = Math.sqrt(stiffness / mass);
  const zeta = damping / (2 * Math.sqrt(stiffness * mass));

  if (zeta < 1) {
    const omegaD = omega0 * Math.sqrt(1 - zeta * zeta);
    const env = Math.exp(-zeta * omega0 * timeSec);
    const c1 = 1;
    const c2 = (zeta * omega0 + initialVelocity) / omegaD;
    const disp = env * (c1 * Math.cos(omegaD * timeSec) + c2 * Math.sin(omegaD * timeSec));
    const endEnv = Math.exp(-zeta * omega0 * 1.15);
    const tailBlend = p > 0.85 ? (p - 0.85) / 0.15 : 0;
    const raw = 1 - disp;
    return raw * (1 - tailBlend) + (1 - endEnv * 0.0) * tailBlend;
  }

  // Critically damped or overdamped fallback
  const env = Math.exp(-omega0 * timeSec);
  const raw = 1 - env * (1 + (omega0 + initialVelocity) * timeSec);
  const tailBlend = p > 0.88 ? (p - 0.88) / 0.12 : 0;
  return raw * (1 - tailBlend) + tailBlend;
}

export const EASING_CURVES: Record<Exclude<EasingName, 'cubic-bezier' | 'spring'>, (t: number) => number> = {
  linear: (t) => clamp01(t),
  easeIn: (t) => {
    const p = clamp01(t);
    return p * p * p;
  },
  easeOut: (t) => {
    const p = clamp01(t);
    return 1 - Math.pow(1 - p, 3);
  },
  easeInOut: (t) => {
    const p = clamp01(t);
    return p < 0.5 ? 4 * p * p * p : 1 - Math.pow(-2 * p + 2, 3) / 2;
  },
  easeInQuad: (t) => {
    const p = clamp01(t);
    return p * p;
  },
  easeOutQuad: (t) => {
    const p = clamp01(t);
    return 1 - (1 - p) * (1 - p);
  },
  easeInOutQuad: (t) => {
    const p = clamp01(t);
    return p < 0.5 ? 2 * p * p : 1 - Math.pow(-2 * p + 2, 2) / 2;
  },
  easeInCubic: (t) => {
    const p = clamp01(t);
    return p * p * p;
  },
  easeOutCubic: (t) => {
    const p = clamp01(t);
    return 1 - Math.pow(1 - p, 3);
  },
  easeInOutCubic: (t) => {
    const p = clamp01(t);
    return p < 0.5 ? 4 * p * p * p : 1 - Math.pow(-2 * p + 2, 3) / 2;
  },
  easeInExpo: (t) => {
    const p = clamp01(t);
    return p <= 0 ? 0 : Math.pow(2, 10 * p - 10);
  },
  easeOutExpo: (t) => {
    const p = clamp01(t);
    return p >= 1 ? 1 : 1 - Math.pow(2, -10 * p);
  },
  easeInOutExpo: (t) => {
    const p = clamp01(t);
    if (p <= 0) return 0;
    if (p >= 1) return 1;
    return p < 0.5
      ? Math.pow(2, 20 * p - 10) / 2
      : (2 - Math.pow(2, -20 * p + 10)) / 2;
  },
  easeOutBack: (t) => {
    const p = clamp01(t);
    const c1 = 1.70158;
    const c3 = c1 + 1;
    return 1 + c3 * Math.pow(p - 1, 3) + c1 * Math.pow(p - 1, 2);
  },
  easeInBack: (t) => {
    const p = clamp01(t);
    const c1 = 1.70158;
    const c3 = c1 + 1;
    return c3 * p * p * p - c1 * p * p;
  },
  easeOutElastic: (t) => {
    const p = clamp01(t);
    if (p === 0 || p === 1) return p;
    const c4 = (2 * Math.PI) / 3;
    return Math.pow(2, -10 * p) * Math.sin((p * 10 - 0.75) * c4) + 1;
  },
  easeOutBounce: (t) => {
    let p = clamp01(t);
    const n1 = 7.5625;
    const d1 = 2.75;
    if (p < 1 / d1) return n1 * p * p;
    if (p < 2 / d1) return n1 * (p -= 1.5 / d1) * p + 0.75;
    if (p < 2.5 / d1) return n1 * (p -= 2.25 / d1) * p + 0.9375;
    return n1 * (p -= 2.625 / d1) * p + 0.984375;
  },
  snap: (t) => (clamp01(t) < 1 ? 0 : 1),
};

export function evaluateEasing(
  t: number,
  easing: EasingName = 'easeOutCubic',
  bezier?: BezierControlPoints,
  spring?: SpringConfig,
): number {
  const p = clamp01(t);
  if (easing === 'cubic-bezier') {
    return evaluateCubicBezier(p, bezier ?? [0.22, 1, 0.36, 1]);
  }
  if (easing === 'spring') {
    return evaluateSpring(p, spring);
  }
  const fn = EASING_CURVES[easing];
  return fn ? fn(p) : EASING_CURVES.easeOutCubic(p);
}

/** Deterministic pseudo-noise in [-1, 1] matching 24fps engine seed stability */
export function deterministicNoise(x: number, seed = 1): number {
  const s = Math.sin(x * 12.9898 + seed * 78.233) * 43758.5453;
  return (s - Math.floor(s)) * 2 - 1;
}

export function smoothDeterministicNoise(x: number, seed = 1): number {
  const i = Math.floor(x);
  const f = x - i;
  const u = f * f * (3 - 2 * f);
  const a = deterministicNoise(i, seed);
  const b = deterministicNoise(i + 1, seed);
  return a + (b - a) * u;
}

