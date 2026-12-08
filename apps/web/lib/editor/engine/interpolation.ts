import type { GradientStyle } from '../types';
import { clamp01 } from './easing';

export interface RgbaColor {
  r: number; // 0..255
  g: number; // 0..255
  b: number; // 0..255
  a: number; // 0..1
}

export function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

export function lerpClamped(a: number, b: number, t: number): number {
  return a + (b - a) * clamp01(t);
}

export function lerpAngleDeg(a: number, b: number, t: number): number {
  const delta = ((((b - a) % 360) + 540) % 360) - 180;
  return a + delta * t;
}

export function parseRgbaColor(input: string | undefined, fallback: RgbaColor = { r: 255, g: 255, b: 255, a: 1 }): RgbaColor {
  if (!input) return fallback;
  const s = input.trim().toLowerCase();
  if (s === 'transparent') return { r: 0, g: 0, b: 0, a: 0 };

  if (s.startsWith('#')) {
    const hex = s.slice(1);
    if (hex.length === 3 || hex.length === 4) {
      const r = parseInt(hex[0]! + hex[0]!, 16);
      const g = parseInt(hex[1]! + hex[1]!, 16);
      const b = parseInt(hex[2]! + hex[2]!, 16);
      const a = hex.length === 4 ? parseInt(hex[3]! + hex[3]!, 16) / 255 : 1;
      if (!Number.isNaN(r + g + b + a)) return { r, g, b, a };
    } else if (hex.length === 6 || hex.length === 8) {
      const r = parseInt(hex.slice(0, 2), 16);
      const g = parseInt(hex.slice(2, 4), 16);
      const b = parseInt(hex.slice(4, 6), 16);
      const a = hex.length === 8 ? parseInt(hex.slice(6, 8), 16) / 255 : 1;
      if (!Number.isNaN(r + g + b + a)) return { r, g, b, a };
    }
  }

  const rgbaMatch = s.match(/^rgba?\(\s*([0-9.]+)\s*[,\s]\s*([0-9.]+)\s*[,\s]\s*([0-9.]+)(?:\s*[,/]\s*([0-9.]+%?))?\s*\)$/);
  if (rgbaMatch) {
    const r = Math.min(255, Math.max(0, Number(rgbaMatch[1])));
    const g = Math.min(255, Math.max(0, Number(rgbaMatch[2])));
    const b = Math.min(255, Math.max(0, Number(rgbaMatch[3])));
    let a = 1;
    if (rgbaMatch[4] !== undefined) {
      a = rgbaMatch[4].endsWith('%')
        ? parseFloat(rgbaMatch[4]) / 100
        : Number(rgbaMatch[4]);
    }
    return { r, g, b, a: Math.min(1, Math.max(0, a)) };
  }

  return fallback;
}

export function formatRgbaColor(c: RgbaColor): string {
  return `rgba(${Math.round(c.r)}, ${Math.round(c.g)}, ${Math.round(c.b)}, ${Number(c.a.toFixed(4))})`;
}

export function lerpColor(c1: string, c2: string, t: number): string {
  const p = clamp01(t);
  const a = parseRgbaColor(c1);
  const b = parseRgbaColor(c2);
  return formatRgbaColor({
    r: lerp(a.r, b.r, p),
    g: lerp(a.g, b.g, p),
    b: lerp(a.b, b.b, p),
    a: lerp(a.a, b.a, p),
  });
}

export function gradientToCss(gradient?: GradientStyle, legacyColors?: [string, string]): string | undefined {
  if (gradient && gradient.stops.length > 0) {
    const stopsCss = gradient.stops
      .slice()
      .sort((a, b) => a.offset - b.offset)
      .map((st) => `${st.color} ${Math.round(st.offset * 100)}%`)
      .join(', ');
    if (gradient.type === 'radial') {
      return `radial-gradient(circle, ${stopsCss})`;
    }
    return `linear-gradient(${gradient.angle ?? 90}deg, ${stopsCss})`;
  }
  if (legacyColors) {
    return `linear-gradient(90deg, ${legacyColors[0]}, ${legacyColors[1]})`;
  }
  return undefined;
}

