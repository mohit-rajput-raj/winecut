import type { TimelineClip } from '../types';
import { evaluateClipState } from './animations';
import { clamp } from './easing';
import { renderSvgStickerToCanvas } from './export-raster';
import { CANONICAL_STAGE_HEIGHT } from './text-renderer';

const stickerCanvasCache = new Map<string, HTMLCanvasElement>();

export async function getCachedStickerCanvas(
  stickerSvg: string,
  rasterSize: number,
): Promise<HTMLCanvasElement> {
  const key = `${stickerSvg}__${rasterSize}`;
  const cached = stickerCanvasCache.get(key);
  if (cached) return cached;
  const rendered = await renderSvgStickerToCanvas(stickerSvg, rasterSize);
  stickerCanvasCache.set(key, rendered);
  return rendered;
}

/**
 * Deterministically renders an animated sticker or motion graphic shape clip onto a 2D canvas context
 * at `(stageW, stageH)` using the shared `evaluateClipState` engine.
 */
export function renderStickerClipOnCanvas(
  ctx: CanvasRenderingContext2D,
  clip: TimelineClip,
  stickerSource: HTMLCanvasElement | HTMLImageElement,
  localTime: number,
  stageW: number,
  stageH: number,
): void {
  const state = evaluateClipState(clip, localTime);
  if (state.opacity <= 0.002) return;

  const stageScale = stageH / CANONICAL_STAGE_HEIGHT;
  const cx = stageW * 0.5 + state.x * stageScale;
  const cy = stageH * 0.5 + state.y * stageScale;

  // Base scale matches VideoPreviewCanvas (360px base canvas or canonical stage equivalent)
  const baseScale = clip.transform.scale || 0.45;
  const drawScaleX = state.scaleX === 0 ? baseScale : state.scaleX;
  const drawScaleY = state.scaleY === 0 ? baseScale : state.scaleY;

  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate((state.rotation * Math.PI) / 180);
  ctx.scale(drawScaleX, drawScaleY);
  if (state.blur > 0.05) {
    ctx.filter = `blur(${(state.blur * stageScale).toFixed(2)}px)`;
  }
  ctx.globalAlpha = clamp(state.opacity, 0, 1);

  const srcW =
    stickerSource instanceof HTMLCanvasElement
      ? stickerSource.width
      : stickerSource.naturalWidth || Math.round(stageH * 0.5);
  const srcH =
    stickerSource instanceof HTMLCanvasElement
      ? stickerSource.height
      : stickerSource.naturalHeight || Math.round(stageH * 0.5);

  ctx.drawImage(stickerSource, -srcW * 0.5, -srcH * 0.5, srcW, srcH);
  ctx.restore();
}

