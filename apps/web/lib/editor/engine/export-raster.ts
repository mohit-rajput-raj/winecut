import { TimelineClip } from '../types';
import { computeSafeAnimatedBoundingBox, renderTextClipOnCanvas } from './text-renderer';

/**
 * Renders any rich text clip (custom fonts, stroke, glow, drop shadow, rounded pill background, gradient)
 * into a tight transparent canvas ready for Canvas2D / WebCodecs or FFmpeg PNG overlay.
 * Shares the exact same TextRenderer engine used by Live Preview & ExportAnimationAdapter.
 */
export function renderRichTextToCanvas(
  clip: TimelineClip,
  exportH: number,
  localTime: number = 0.5 * (clip.duration || 4),
  exportW: number = Math.round((exportH * 16) / 9),
): HTMLCanvasElement {
  const safeW = Math.max(120, exportW);
  const safeH = Math.max(120, exportH);
  const box = computeSafeAnimatedBoundingBox(clip, safeW, safeH, [localTime]);

  const canvas = document.createElement('canvas');
  canvas.width = Math.max(64, box.width);
  canvas.height = Math.max(48, box.height);
  const ctx = canvas.getContext('2d');
  if (!ctx) return canvas;

  ctx.clearRect(0, 0, canvas.width, canvas.height);
  ctx.save();
  ctx.translate(-box.x, -box.y);
  renderTextClipOnCanvas(ctx, clip, localTime, safeW, safeH);
  ctx.restore();

  return canvas;
}

export async function renderSvgStickerToCanvas(
  svg: string,
  sizePx: number = 320,
): Promise<HTMLCanvasElement> {
  const canvas = document.createElement('canvas');
  canvas.width = sizePx;
  canvas.height = sizePx;
  const ctx = canvas.getContext('2d');
  if (!ctx || !svg) return canvas;

  const img = new Image();
  img.src = `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`;
  await new Promise<void>((resolve) => {
    const timer = setTimeout(resolve, 1000);
    img.onload = () => {
      clearTimeout(timer);
      resolve();
    };
    img.onerror = () => {
      clearTimeout(timer);
      resolve();
    };
  });

  if (img.naturalWidth > 0 && img.naturalHeight > 0) {
    const ratio = Math.min(sizePx / img.naturalWidth, sizePx / img.naturalHeight);
    const dw = img.naturalWidth * ratio;
    const dh = img.naturalHeight * ratio;
    ctx.drawImage(img, (sizePx - dw) / 2, (sizePx - dh) / 2, dw, dh);
  }
  return canvas;
}

export async function canvasToPngBytes(canvas: HTMLCanvasElement): Promise<Uint8Array> {
  const blob = await new Promise<Blob | null>((resolve) =>
    canvas.toBlob((b) => resolve(b), 'image/png'),
  );
  if (!blob) return new Uint8Array();
  const ab = await blob.arrayBuffer();
  return new Uint8Array(ab);
}

/**
 * Generates an anti-aliased grayscale mask canvas with rounded corners for FFmpeg `alphamerge`.
 */
export function renderRoundedAlphaMaskCanvas(
  width: number,
  height: number,
  radiusPx: number,
): HTMLCanvasElement {
  const w = Math.max(2, Math.round(width));
  const h = Math.max(2, Math.round(height));
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) return canvas;

  ctx.fillStyle = '#000000';
  ctx.fillRect(0, 0, w, h);

  ctx.fillStyle = '#ffffff';
  const r = Math.max(0, Math.min(Math.min(w, h) / 2, radiusPx));
  ctx.beginPath();
  if (r > 0) {
    ctx.roundRect(0, 0, w, h, r);
  } else {
    ctx.rect(0, 0, w, h);
  }
  ctx.fill();
  return canvas;
}

/**
 * Renders a transparent border + outer neon glow halo overlay PNG for PIP / rounded video slots.
 * Punches out the interior cleanly so only the outer halo and border stroke sit over the video.
 */
export function renderPipBorderGlowFrameCanvas(
  slotW: number,
  slotH: number,
  padPx: number,
  radiusPx: number,
  borderWidth: number,
  borderColor: string,
  glowColor: string,
  glowBlurPx: number,
): HTMLCanvasElement {
  const w = Math.max(2, Math.round(slotW));
  const h = Math.max(2, Math.round(slotH));
  const pad = Math.max(0, Math.round(padPx));
  const totalW = w + pad * 2;
  const totalH = h + pad * 2;
  const canvas = document.createElement('canvas');
  canvas.width = totalW;
  canvas.height = totalH;
  const ctx = canvas.getContext('2d');
  if (!ctx) return canvas;

  ctx.clearRect(0, 0, totalW, totalH);
  const r = Math.max(0, Math.min(Math.min(w, h) / 2, radiusPx));

  if (glowBlurPx > 0) {
    ctx.save();
    ctx.shadowColor = glowColor;
    ctx.shadowBlur = glowBlurPx;
    ctx.fillStyle = glowColor;
    ctx.beginPath();
    if (r > 0) ctx.roundRect(pad, pad, w, h, r);
    else ctx.rect(pad, pad, w, h);
    ctx.fill();
    ctx.restore();

    ctx.save();
    ctx.globalCompositeOperation = 'destination-out';
    ctx.fillStyle = '#000000';
    ctx.beginPath();
    if (r > 0) ctx.roundRect(pad, pad, w, h, r);
    else ctx.rect(pad, pad, w, h);
    ctx.fill();
    ctx.restore();
  }

  if (borderWidth > 0) {
    ctx.save();
    ctx.strokeStyle = borderColor;
    ctx.lineWidth = borderWidth;
    if (glowBlurPx > 0) {
      ctx.shadowColor = glowColor;
      ctx.shadowBlur = Math.max(2, glowBlurPx * 0.45);
    }
    ctx.beginPath();
    if (r > 0) ctx.roundRect(pad, pad, w, h, r);
    else ctx.rect(pad, pad, w, h);
    ctx.stroke();
    ctx.restore();
  }

  return canvas;
}
