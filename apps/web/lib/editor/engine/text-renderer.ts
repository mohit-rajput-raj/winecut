import type {
  AspectRatio,
  GradientStyle,
  TextAlignMode,
  TextTransformCase,
  TimelineClip,
} from '../types';
import {
  EvaluatedClipState,
  evaluateClipState,
  evaluateSplitUnitStates,
} from './animations';
import { clamp } from './easing';

export const CANONICAL_STAGE_HEIGHT = 382;

export function getCanonicalStageSize(aspectRatio: AspectRatio): { width: number; height: number } {
  let targetAspect = 16 / 9;
  if (aspectRatio === '9:16') targetAspect = 9 / 16;
  else if (aspectRatio === '1:1') targetAspect = 1;
  else if (aspectRatio === '4:5') targetAspect = 4 / 5;

  if (aspectRatio === '16:9') {
    return { width: 680, height: CANONICAL_STAGE_HEIGHT };
  }
  return {
    width: Math.max(180, Math.round(CANONICAL_STAGE_HEIGHT * targetAspect)),
    height: CANONICAL_STAGE_HEIGHT,
  };
}

export function applyTextTransformCase(text: string, mode?: TextTransformCase): string {
  if (!mode || mode === 'none') return text;
  if (mode === 'uppercase') return text.toUpperCase();
  if (mode === 'lowercase') return text.toLowerCase();
  if (mode === 'capitalize') {
    return text.replace(/\b\w/g, (ch) => ch.toUpperCase());
  }
  return text;
}

export function getEffectiveTextAnchor(
  clip: TimelineClip,
  stageW: number,
  stageH: number,
): { anchorX: number; anchorY: number } {
  if (clip.anchorPoint) {
    return {
      anchorX: stageW * clamp(clip.anchorPoint.x, 0, 1),
      anchorY: stageH * clamp(clip.anchorPoint.y, 0, 1),
    };
  }
  return {
    anchorX: stageW * 0.5,
    anchorY: stageH * 0.84,
  };
}

function buildCanvasGradient(
  ctx: CanvasRenderingContext2D,
  x0: number,
  y0: number,
  w: number,
  h: number,
  gradient?: GradientStyle,
  legacyPair?: [string, string],
): CanvasGradient | string | undefined {
  if (gradient && gradient.stops.length > 0) {
    const stops = gradient.stops.slice().sort((a, b) => a.offset - b.offset);
    if (gradient.type === 'radial') {
      const cx = x0 + w * 0.5;
      const cy = y0 + h * 0.5;
      const r = Math.max(w, h) * 0.65;
      const grad = ctx.createRadialGradient(cx, cy, 0, cx, cy, Math.max(1, r));
      for (const st of stops) {
        grad.addColorStop(clamp(st.offset, 0, 1), st.color);
      }
      return grad;
    }
    const angleRad = (((gradient.angle ?? 90) - 90) * Math.PI) / 180;
    const cx = x0 + w * 0.5;
    const cy = y0 + h * 0.5;
    const halfDiag = Math.sqrt(w * w + h * h) * 0.5;
    const dx = Math.cos(angleRad) * halfDiag;
    const dy = Math.sin(angleRad) * halfDiag;
    const grad = ctx.createLinearGradient(cx - dx, cy - dy, cx + dx, cy + dy);
    for (const st of stops) {
      grad.addColorStop(clamp(st.offset, 0, 1), st.color);
    }
    return grad;
  }
  if (legacyPair) {
    const grad = ctx.createLinearGradient(x0, y0, x0 + Math.max(1, w), y0);
    grad.addColorStop(0, legacyPair[0]);
    grad.addColorStop(1, legacyPair[1]);
    return grad;
  }
  return undefined;
}

function measureTrackedTextWidth(
  ctx: CanvasRenderingContext2D,
  text: string,
  letterSpacingPx: number,
): number {
  if (!text.length) return 0;
  if (Math.abs(letterSpacingPx) < 0.05) {
    return ctx.measureText(text).width;
  }
  let width = 0;
  for (let i = 0; i < text.length; i++) {
    width += ctx.measureText(text[i]!).width;
    if (i < text.length - 1) width += letterSpacingPx;
  }
  return width;
}

function drawTrackedLineText(
  ctx: CanvasRenderingContext2D,
  text: string,
  centerX: number,
  centerY: number,
  align: TextAlignMode,
  blockWidth: number,
  letterSpacingPx: number,
  strokeWidthPx: number,
  strokeColor: string,
  fillStyle: string | CanvasGradient,
): void {
  const lineWidth = measureTrackedTextWidth(ctx, text, letterSpacingPx);
  let startX = centerX - lineWidth * 0.5;
  if (align === 'left') {
    startX = centerX - blockWidth * 0.5;
  } else if (align === 'right') {
    startX = centerX + blockWidth * 0.5 - lineWidth;
  }

  ctx.textBaseline = 'middle';
  ctx.lineJoin = 'round';
  ctx.miterLimit = 2;

  if (Math.abs(letterSpacingPx) < 0.05) {
    ctx.textAlign = 'left';
    if (strokeWidthPx > 0) {
      ctx.strokeStyle = strokeColor;
      ctx.lineWidth = strokeWidthPx * 2;
      ctx.strokeText(text, startX, centerY);
    }
    ctx.fillStyle = fillStyle;
    ctx.fillText(text, startX, centerY);
    return;
  }

  let cursor = startX;
  ctx.textAlign = 'left';
  for (let i = 0; i < text.length; i++) {
    const ch = text[i]!;
    if (strokeWidthPx > 0) {
      ctx.strokeStyle = strokeColor;
      ctx.lineWidth = strokeWidthPx * 2;
      ctx.strokeText(ch, cursor, centerY);
    }
    ctx.fillStyle = fillStyle;
    ctx.fillText(ch, cursor, centerY);
    cursor += ctx.measureText(ch).width + letterSpacingPx;
  }
}

export function wrapStyledLines(
  ctx: CanvasRenderingContext2D,
  rawText: string,
  maxLineWidthPx: number,
  letterSpacingPx: number,
): string[] {
  const paragraphs = rawText.split(/\r?\n/);
  const lines: string[] = [];

  for (const para of paragraphs) {
    if (!para.trim()) {
      lines.push('');
      continue;
    }
    const words = para.split(/\s+/);
    let current = '';
    for (const word of words) {
      const candidate = current ? `${current} ${word}` : word;
      if (!current || measureTrackedTextWidth(ctx, candidate, letterSpacingPx) <= maxLineWidthPx) {
        current = candidate;
      } else {
        lines.push(current);
        current = word;
      }
    }
    if (current) lines.push(current);
  }
  return lines.length > 0 ? lines : [''];
}

export interface TextLayoutMetrics {
  canonicalFontPx: number;
  scaledFontPx: number;
  lines: string[];
  lineHeightPx: number;
  letterSpacingPx: number;
  contentWidth: number;
  contentHeight: number;
  padX: number;
  padY: number;
  boxWidth: number;
  boxHeight: number;
  fontString: string;
}

/**
 * Computes deterministic typography metrics matched identically between canonical stage (H=382) and any export resolution.
 */
export function measureStyledTextLayout(
  ctx: CanvasRenderingContext2D,
  clip: TimelineClip,
  stageW: number,
  stageH: number,
  state?: EvaluatedClipState,
): TextLayoutMetrics {
  const scaleFactor = stageH / CANONICAL_STAGE_HEIGHT;
  const effectiveFontSize = state?.fontSizeOverride ?? clip.fontSize ?? 32;
  // Keep exact canonical scale parity with VideoPreviewCanvas (Math.max(14, fontSize * 0.45) on 382px stage)
  const canonicalFontPx = Math.max(14, effectiveFontSize * 0.45);
  const scaledFontPx = Math.max(8, canonicalFontPx * scaleFactor);

  const fontWeight = clip.fontWeight || '800';
  const fontStyle = clip.fontItalic ? 'italic ' : '';
  const fontFamily = clip.fontFamily || 'Inter, system-ui, sans-serif';
  const fontString = `${fontStyle}${fontWeight} ${scaledFontPx.toFixed(2)}px ${fontFamily}`;

  ctx.save();
  ctx.font = fontString;

  const baseTracking = clip.letterSpacing ?? 0;
  const letterSpacingPx = (baseTracking + (state?.trackingOffset ?? 0)) * scaleFactor;
  const rawTransformed = applyTextTransformCase(clip.textContent || '', clip.textCase);
  const maxWrapW = stageW * 0.88;
  const lines = wrapStyledLines(ctx, rawTransformed, maxWrapW, letterSpacingPx);

  let maxLineW = 0;
  for (const line of lines) {
    maxLineW = Math.max(maxLineW, measureTrackedTextWidth(ctx, line, letterSpacingPx));
  }

  const lineHeightRatio = clip.lineHeight ?? 1.18;
  const lineHeightPx = scaledFontPx * lineHeightRatio;
  const contentWidth = Math.max(scaledFontPx * 0.6, maxLineW);
  const contentHeight = Math.max(scaledFontPx, lines.length * lineHeightPx);

  const canonicalPadY = clip.bgPadding ?? 6;
  const padY = canonicalPadY * scaleFactor;
  const padX = canonicalPadY * 1.8 * scaleFactor;
  const boxWidth = contentWidth + padX * 2;
  const boxHeight = contentHeight + padY * 2;

  ctx.restore();

  return {
    canonicalFontPx,
    scaledFontPx,
    lines,
    lineHeightPx,
    letterSpacingPx,
    contentWidth,
    contentHeight,
    padX,
    padY,
    boxWidth,
    boxHeight,
    fontString,
  };
}

function drawRoundedRectPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  radius: number,
): void {
  const r = Math.min(radius, w * 0.5, h * 0.5);
  ctx.beginPath();
  if (typeof ctx.roundRect === 'function') {
    ctx.roundRect(x, y, w, h, r);
  } else {
    ctx.moveTo(x + r, y);
    ctx.lineTo(x + w - r, y);
    ctx.quadraticCurveTo(x + w, y, x + w, y + r);
    ctx.lineTo(x + w, y + h - r);
    ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
    ctx.lineTo(x + r, y + h);
    ctx.quadraticCurveTo(x, y + h, x, y + h - r);
    ctx.lineTo(x, y + r);
    ctx.quadraticCurveTo(x, y, x + r, y);
  }
  ctx.closePath();
}

/**
 * Draws compound vector elements bundled with an editable motion template (badges, accent bars, callout lines).
 */
function drawMotionElements(
  ctx: CanvasRenderingContext2D,
  clip: TimelineClip,
  scaleFactor: number,
): void {
  if (!clip.motionElements || clip.motionElements.length === 0) return;
  for (const el of clip.motionElements) {
    ctx.save();
    ctx.globalAlpha *= clamp(el.opacity ?? 1, 0, 1);
    const x = el.x * scaleFactor;
    const y = el.y * scaleFactor;
    const w = (el.width ?? 120) * scaleFactor;
    const h = (el.height ?? 4) * scaleFactor;

    if (el.kind === 'line') {
      ctx.strokeStyle = el.strokeColor || el.fill || '#38bdf8';
      ctx.lineWidth = Math.max(1, (el.strokeWidth ?? 3) * scaleFactor);
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(x - w * 0.5, y);
      ctx.lineTo(x + w * 0.5, y);
      ctx.stroke();
    } else if (el.kind === 'circle') {
      const r = Math.max(2, w * 0.5);
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      if (el.fill || el.gradient) {
        const g = buildCanvasGradient(ctx, x - r, y - r, r * 2, r * 2, el.gradient);
        ctx.fillStyle = g || el.fill || '#ffffff';
        ctx.fill();
      }
      if (el.strokeColor && el.strokeWidth) {
        ctx.strokeStyle = el.strokeColor;
        ctx.lineWidth = el.strokeWidth * scaleFactor;
        ctx.stroke();
      }
    } else if (el.kind === 'rect' || el.kind === 'pill') {
      const rx = el.kind === 'pill' ? h * 0.5 : (el.borderRadius ?? 6) * scaleFactor;
      drawRoundedRectPath(ctx, x - w * 0.5, y - h * 0.5, w, h, rx);
      if (el.fill || el.gradient) {
        const g = buildCanvasGradient(ctx, x - w * 0.5, y - h * 0.5, w, h, el.gradient);
        ctx.fillStyle = g || el.fill || 'rgba(255,255,255,0.14)';
        ctx.fill();
      }
      if (el.strokeColor && el.strokeWidth) {
        ctx.strokeStyle = el.strokeColor;
        ctx.lineWidth = el.strokeWidth * scaleFactor;
        ctx.stroke();
      }
    } else if (el.kind === 'text' && el.text) {
      const fs = Math.max(8, (el.fontSize ?? 14) * 0.45 * scaleFactor);
      ctx.font = `${el.fontWeight ?? '700'} ${fs.toFixed(1)}px ${el.fontFamily || clip.fontFamily || 'Inter, sans-serif'}`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      if (el.shadowBlur) {
        ctx.shadowBlur = el.shadowBlur * scaleFactor;
        ctx.shadowColor = el.shadowColor || 'rgba(0,0,0,0.8)';
      }
      ctx.fillStyle = el.color || '#ffffff';
      ctx.fillText(el.text, x, y);
    }
    ctx.restore();
  }
}

function drawClipInteriorAtOrigin(
  ctx: CanvasRenderingContext2D,
  clip: TimelineClip,
  metrics: TextLayoutMetrics,
  state: EvaluatedClipState,
  localTime: number,
  stageScale: number,
  overrideFillColor?: string,
  extraOffsetX: number = 0,
): void {
  const { boxWidth, boxHeight, lines, lineHeightPx, letterSpacingPx, contentWidth, contentHeight, fontString } =
    metrics;
  const left = -boxWidth * 0.5 + extraOffsetX;
  const top = -boxHeight * 0.5;
  const radiusPx = (clip.bgRadius ?? 8) * stageScale;

  // Clip-mask wipe / iris circle if active on this animation state
  if (state.clipMask) {
    const m = state.clipMask;
    const mx = left + boxWidth * m.left;
    const my = top + boxHeight * m.top;
    const mw = Math.max(0, boxWidth * (1 - m.left - m.right));
    const mh = Math.max(0, boxHeight * (1 - m.top - m.bottom));
    ctx.beginPath();
    ctx.rect(mx - 4, my - 4, mw + 8, mh + 8);
    ctx.clip();
  } else if (state.irisRadius !== null) {
    const maxR = Math.sqrt(boxWidth * boxWidth + boxHeight * boxHeight) * 0.55;
    ctx.beginPath();
    ctx.arc(extraOffsetX, 0, Math.max(1, maxR * state.irisRadius), 0, Math.PI * 2);
    ctx.clip();
  }

  // Optional Blur filter matching CSS filter blur()
  if (state.blur > 0.05) {
    const blurPx = (state.blur * stageScale).toFixed(2);
    ctx.filter = `blur(${blurPx}px)`;
  }

  // Draw compound vector motion elements attached to template
  if (!overrideFillColor) {
    drawMotionElements(ctx, clip, stageScale);
  }

  // Draw Background Pill / Box if opaque or has border
  if (!overrideFillColor) {
    const hasBgFill =
      Boolean(clip.bgGradient) ||
      (Boolean(clip.textBgColor) &&
        clip.textBgColor !== 'transparent' &&
        clip.textBgColor !== 'rgba(0,0,0,0)' &&
        clip.textBgColor !== 'rgba(0, 0, 0, 0)');
    const hasBorder = Boolean(clip.boxBorderWidth && clip.boxBorderWidth > 0);
    if (hasBgFill || hasBorder) {
      drawRoundedRectPath(ctx, left, top, boxWidth, boxHeight, radiusPx);
      if (hasBgFill) {
        const bgGrad = buildCanvasGradient(ctx, left, top, boxWidth, boxHeight, clip.bgGradient);
        ctx.fillStyle = bgGrad || clip.textBgColor || 'rgba(0,0,0,0.7)';
        ctx.fill();
      }
      if (hasBorder) {
        ctx.strokeStyle = clip.boxBorderColor || 'rgba(255,255,255,0.22)';
        ctx.lineWidth = Math.max(1, (clip.boxBorderWidth ?? 1) * stageScale);
        ctx.stroke();
      }
    }
  }

  ctx.font = fontString;

  // Typewriter reveal character limit across all lines
  const fullJoined = lines.join('');
  const maxRevealChars =
    state.revealProgress < 0.999
      ? Math.max(0, Math.round(fullJoined.length * clamp(state.revealProgress, 0, 1)))
      : fullJoined.length;

  const hasSplitUnits =
    !overrideFillColor &&
    clip.animations?.in?.split &&
    clip.animations.in.split !== 'none' &&
    lines.length === 1;

  const align: TextAlignMode = clip.textAlign || 'center';
  const strokeW = (clip.strokeWidth ?? 0) * 0.5 * stageScale;
  const strokeColor = clip.strokeColor || '#000000';

  const effectiveGlowBlur = state.glowBlurOverride ?? clip.glowBlur ?? 0;

  if (effectiveGlowBlur > 0 && !overrideFillColor) {
    ctx.save();
    ctx.shadowColor = clip.glowColor || clip.textColor || '#38bdf8';
    ctx.shadowBlur = effectiveGlowBlur * stageScale;
    ctx.shadowOffsetX = 0;
    ctx.shadowOffsetY = 0;
    const fill =
      buildCanvasGradient(
        ctx,
        -contentWidth * 0.5,
        -contentHeight * 0.5,
        contentWidth,
        contentHeight,
        clip.textGradient,
        clip.gradientColors,
      ) ||
      clip.textColor ||
      '#ffffff';
    lines.forEach((lineText, idx) => {
      const y = -contentHeight * 0.5 + lineHeightPx * (idx + 0.5);
      drawTrackedLineText(ctx, lineText, extraOffsetX, y, align, contentWidth, letterSpacingPx, 0, strokeColor, fill);
    });
    ctx.restore();
  }

  if (clip.shadowBlur && clip.shadowBlur > 0 && !overrideFillColor) {
    ctx.shadowColor = clip.shadowColor || 'rgba(0,0,0,0.85)';
    ctx.shadowBlur = clip.shadowBlur * stageScale;
    ctx.shadowOffsetX = (clip.shadowOffsetX ?? 0) * stageScale;
    ctx.shadowOffsetY = (clip.shadowOffsetY ?? 2) * stageScale;
  }

  const fillStyle =
    overrideFillColor ||
    buildCanvasGradient(
      ctx,
      -contentWidth * 0.5,
      -contentHeight * 0.5,
      contentWidth,
      contentHeight,
      clip.textGradient,
      clip.gradientColors,
    ) ||
    clip.textColor ||
    '#ffffff';

  if (hasSplitUnits) {
    const unitStates = evaluateSplitUnitStates(lines[0] || '', clip, localTime);
    const totalW = measureTrackedTextWidth(ctx, lines[0] || '', letterSpacingPx);
    let cursorX = extraOffsetX - totalW * 0.5;
    if (align === 'left') cursorX = extraOffsetX - contentWidth * 0.5;
    else if (align === 'right') cursorX = extraOffsetX + contentWidth * 0.5 - totalW;

    for (const unit of unitStates) {
      const unitW = measureTrackedTextWidth(ctx, unit.text, letterSpacingPx);
      ctx.save();
      ctx.globalAlpha *= clamp(unit.opacity, 0, 1);
      ctx.translate(
        cursorX + unitW * 0.5 + unit.dx * stageScale,
        unit.dy * stageScale,
      );
      ctx.rotate((unit.rotation * Math.PI) / 180);
      ctx.scale(unit.scaleX, unit.scaleY);
      if (unit.blur > 0.05) {
        ctx.filter = `blur(${(unit.blur * stageScale).toFixed(2)}px)`;
      }
      drawTrackedLineText(
        ctx,
        unit.text,
        0,
        0,
        'center',
        unitW,
        letterSpacingPx,
        strokeW,
        strokeColor,
        fillStyle,
      );
      ctx.restore();
      cursorX += unitW + (unit.text.length > 0 ? letterSpacingPx : 0);
    }
    return;
  }

  let remainingChars = maxRevealChars;
  lines.forEach((lineText, idx) => {
    const visibleLine =
      state.revealProgress < 0.999
        ? lineText.slice(0, Math.max(0, remainingChars))
        : lineText;
    remainingChars -= lineText.length;
    if (!visibleLine && state.revealProgress < 0.999) return;
    const y = -contentHeight * 0.5 + lineHeightPx * (idx + 0.5);
    drawTrackedLineText(
      ctx,
      visibleLine,
      extraOffsetX,
      y,
      align,
      contentWidth,
      letterSpacingPx,
      strokeW,
      strokeColor,
      fillStyle,
    );
  });
}

/**
 * Deterministic unified full-frame / canvas Text Clip Renderer shared by both Live Preview and Native Export.
 * Zero CSS transition side-effects: pure function of `(clip, localTime, stageW, stageH)`.
 */
export function renderTextClipOnCanvas(
  ctx: CanvasRenderingContext2D,
  clip: TimelineClip,
  localTime: number,
  stageW: number,
  stageH: number,
): void {
  if (!clip.textContent && (!clip.motionElements || clip.motionElements.length === 0)) return;
  const state = evaluateClipState(clip, localTime);
  if (state.opacity <= 0.002) return;

  const stageScale = stageH / CANONICAL_STAGE_HEIGHT;
  const metrics = measureStyledTextLayout(ctx, clip, stageW, stageH, state);
  const { anchorX, anchorY } = getEffectiveTextAnchor(clip, stageW, stageH);
  const centerX = anchorX + state.x * stageScale;
  const centerY = anchorY + state.y * stageScale;

  ctx.save();
  ctx.translate(centerX, centerY);
  ctx.rotate((state.rotation * Math.PI) / 180);
  ctx.scale(state.scaleX, state.scaleY);

  // Chromatic RGB aberration channels during glitch presets
  if (state.glitch) {
    ctx.save();
    ctx.globalAlpha = clamp(state.opacity * 0.55, 0, 1);
    ctx.globalCompositeOperation = 'screen';
    drawClipInteriorAtOrigin(
      ctx,
      clip,
      metrics,
      state,
      localTime,
      stageScale,
      '#ff2a6d',
      state.glitch.redOffsetPx * stageScale,
    );
    drawClipInteriorAtOrigin(
      ctx,
      clip,
      metrics,
      state,
      localTime,
      stageScale,
      '#05d9e8',
      state.glitch.cyanOffsetPx * stageScale,
    );
    ctx.restore();
  }

  ctx.globalAlpha = clamp(state.opacity, 0, 1);
  drawClipInteriorAtOrigin(ctx, clip, metrics, state, localTime, stageScale);
  ctx.restore();
}

/**
 * Computes a tight cropped RGBA bounding box around an animated text clip across its active time window
 * so ExportAnimationAdapter only writes minimal PNG pixels instead of full 4K transparent frames.
 */
export function computeSafeAnimatedBoundingBox(
  clip: TimelineClip,
  stageW: number,
  stageH: number,
  sampleTimes: number[],
): { x: number; y: number; width: number; height: number } {
  const probeCanvas = document.createElement('canvas');
  probeCanvas.width = 16;
  probeCanvas.height = 16;
  const ctx = probeCanvas.getContext('2d');
  const stageScale = stageH / CANONICAL_STAGE_HEIGHT;
  const { anchorX, anchorY } = getEffectiveTextAnchor(clip, stageW, stageH);

  let minX = Number.POSITIVE_INFINITY;
  let minY = Number.POSITIVE_INFINITY;
  let maxX = Number.NEGATIVE_INFINITY;
  let maxY = Number.NEGATIVE_INFINITY;

  const times = sampleTimes.length > 0 ? sampleTimes : [0, clip.duration * 0.5, clip.duration];
  for (const t of times) {
    const st = evaluateClipState(clip, t);
    const metrics = ctx
      ? measureStyledTextLayout(ctx, clip, stageW, stageH, st)
      : { boxWidth: stageW * 0.5, boxHeight: stageH * 0.2 };

    const extraPad = Math.max(48, (st.blur + (clip.glowBlur ?? 0) + (clip.shadowBlur ?? 0) + 28) * 2.5) * stageScale;
    const halfW = metrics.boxWidth * 0.5 * Math.max(st.scaleX, 1) + extraPad;
    const halfH = metrics.boxHeight * 0.5 * Math.max(st.scaleY, 1) + extraPad;
    // Account for rotation expansion cleanly
    const diag = Math.sqrt(halfW * halfW + halfH * halfH);
    const cx = anchorX + st.x * stageScale;
    const cy = anchorY + st.y * stageScale;

    minX = Math.min(minX, cx - diag);
    minY = Math.min(minY, cy - diag);
    maxX = Math.max(maxX, cx + diag);
    maxY = Math.max(maxY, cy + diag);
  }

  // Clamp box strictly inside frame bounds with even integer dimensions for FFmpeg
  const left = Math.max(0, Math.floor(minX));
  const top = Math.max(0, Math.floor(minY));
  const right = Math.min(stageW, Math.ceil(maxX));
  const bottom = Math.min(stageH, Math.ceil(maxY));

  let width = Math.max(4, right - left);
  let height = Math.max(4, bottom - top);
  if (width % 2 !== 0) width = Math.min(stageW - left, width + 1);
  if (height % 2 !== 0) height = Math.min(stageH - top, height + 1);
  width = Math.max(2, width - (width % 2));
  height = Math.max(2, height - (height % 2));

  return { x: left, y: top, width, height };
}

