import type { CropRegionRect, FramerBox, FramerSettings } from '../types';

export interface CropDrawRects {
  sx: number;
  sy: number;
  sw: number;
  sh: number;
  dx: number;
  dy: number;
  dw: number;
  dh: number;
}

export function clampPctRect(rect: CropRegionRect): CropRegionRect {
  const w = Math.max(1, Math.min(100, Number.isFinite(rect.width) ? rect.width : 100));
  const h = Math.max(1, Math.min(100, Number.isFinite(rect.height) ? rect.height : 100));
  const x = Math.max(0, Math.min(100 - w, Number.isFinite(rect.x) ? rect.x : 0));
  const y = Math.max(0, Math.min(100 - h, Number.isFinite(rect.y) ? rect.y : 0));
  return { x, y, width: w, height: h };
}

export function getTargetAspectFloat(
  aspectRatio: FramerSettings['targetAspectRatio'] | '16:9' | '9:16' | '1:1' | '4:5',
): number {
  switch (aspectRatio) {
    case '16:9':
      return 16 / 9;
    case '1:1':
      return 1;
    case '4:5':
      return 4 / 5;
    case '9:16':
    default:
      return 9 / 16;
  }
}

export function getSlotRectsFromFramer(fs: FramerSettings): {
  topSlot: CropRegionRect;
  bottomSlot: CropRegionRect | null;
} {
  const ratioPct = Math.max(20, Math.min(80, (fs.splitRatio ?? 0.5) * 100));
  if (fs.layout === 'single') {
    return {
      topSlot: { x: 0, y: 0, width: 100, height: 100 },
      bottomSlot: null,
    };
  }
  if (fs.layout === 'horizontal_split') {
    return {
      topSlot: { x: 0, y: 0, width: ratioPct, height: 100 },
      bottomSlot: { x: ratioPct, y: 0, width: 100 - ratioPct, height: 100 },
    };
  }
  if (fs.layout === 'pip') {
    const pos = fs.pipPosition ?? 'top-right';
    const pipW = Math.max(20, Math.min(48, fs.pipSize ?? 34));
    const pipH = Math.max(15, Math.min(42, Math.round(pipW * 0.76)));
    const padX = 4;
    const padY = 4;
    const pipX = pos.endsWith('left') ? padX : 100 - pipW - padX;
    const pipY = pos.startsWith('top') ? padY : 100 - pipH - padY;
    // Note: in pip mode, topBox is drawn above bottomBox (main full background)
    return {
      topSlot: { x: pipX, y: pipY, width: pipW, height: pipH },
      bottomSlot: { x: 0, y: 0, width: 100, height: 100 },
    };
  }
  // vertical_split (default): topBox in top region, bottomBox in bottom region
  return {
    topSlot: { x: 0, y: 0, width: 100, height: ratioPct },
    bottomSlot: { x: 0, y: ratioPct, width: 100, height: 100 - ratioPct },
  };
}

/**
 * Compute exact pixel source sub-rect `(sx, sy, sw, sh)` and destination rect
 * `(dx, dy, dw, dh)` when mapping `cropPct` from a source frame `(srcW, srcH)`
 * into a destination slot `(dstX, dstY, dstW, dstH)` without aspect distortion.
 *
 * - `'cover'`: selects the largest centered sub-rect of `cropPct` whose pixel
 *   aspect ratio matches `dstW / dstH`, and fills `(dstX, dstY, dstW, dstH)`
 *   completely (no stretching, no black dead zones).
 * - `'contain'`: keeps all of `cropPct` and centers it proportionally inside
 *   `(dstX, dstY, dstW, dstH)`.
 */
export function computeCropToSlotCoverRect(
  srcW: number,
  srcH: number,
  cropPct: CropRegionRect,
  dstX: number,
  dstY: number,
  dstW: number,
  dstH: number,
  fitMode: 'cover' | 'contain' = 'cover',
): CropDrawRects {
  const safeSrcW = Math.max(1, srcW);
  const safeSrcH = Math.max(1, srcH);
  const safeDstW = Math.max(1, dstW);
  const safeDstH = Math.max(1, dstH);

  const clamped = clampPctRect(cropPct);
  const rawSx = (clamped.x / 100) * safeSrcW;
  const rawSy = (clamped.y / 100) * safeSrcH;
  const rawSw = Math.max(1, (clamped.width / 100) * safeSrcW);
  const rawSh = Math.max(1, (clamped.height / 100) * safeSrcH);

  const cropAspect = rawSw / rawSh;
  const dstAspect = safeDstW / safeDstH;

  if (fitMode === 'contain') {
    let dw = safeDstW;
    let dh = safeDstH;
    let dx = dstX;
    let dy = dstY;
    if (cropAspect > dstAspect) {
      dh = safeDstW / cropAspect;
      dy = dstY + (safeDstH - dh) / 2;
    } else {
      dw = safeDstH * cropAspect;
      dx = dstX + (safeDstW - dw) / 2;
    }
    return {
      sx: rawSx,
      sy: rawSy,
      sw: rawSw,
      sh: rawSh,
      dx,
      dy,
      dw,
      dh,
    };
  }

  // 'cover': trim excess source axis centered within cropPct so sw/sh === dstAspect
  let sx = rawSx;
  let sy = rawSy;
  let sw = rawSw;
  let sh = rawSh;
  if (cropAspect > dstAspect) {
    sw = rawSh * dstAspect;
    sx = rawSx + (rawSw - sw) / 2;
  } else if (cropAspect < dstAspect) {
    sh = rawSw / dstAspect;
    sy = rawSy + (rawSh - sh) / 2;
  }

  return {
    sx: Math.max(0, Math.min(safeSrcW - 1, sx)),
    sy: Math.max(0, Math.min(safeSrcH - 1, sy)),
    sw: Math.max(1, Math.min(safeSrcW - Math.max(0, sx), sw)),
    sh: Math.max(1, Math.min(safeSrcH - Math.max(0, sy), sh)),
    dx: dstX,
    dy: dstY,
    dw: safeDstW,
    dh: safeDstH,
  };
}

/**
 * Given source dims `(srcW, srcH)`, output aspect ratio, a slot percentage rect,
 * and a raw crop box (in 0..100 source percentages), returns the effective
 * percentage box inside `cropPct` that actually fills the slot under `'cover'`.
 */
export function computeEffectiveCoverBoxPct(
  srcW: number,
  srcH: number,
  cropPct: CropRegionRect,
  targetStageAspectFloat: number,
  slotRectPct: CropRegionRect,
): CropRegionRect {
  const safeSrcW = Math.max(1, srcW);
  const safeSrcH = Math.max(1, srcH);
  const slotAspect =
    targetStageAspectFloat *
    (Math.max(1, slotRectPct.width) / Math.max(1, slotRectPct.height));
  const rects = computeCropToSlotCoverRect(
    safeSrcW,
    safeSrcH,
    cropPct,
    0,
    0,
    slotAspect * 1000,
    1000,
    'cover',
  );
  return {
    x: (rects.sx / safeSrcW) * 100,
    y: (rects.sy / safeSrcH) * 100,
    width: (rects.sw / safeSrcW) * 100,
    height: (rects.sh / safeSrcH) * 100,
  };
}

/**
 * Adjusts a FramerBox around its center so its source aspect matches the target slot aspect.
 */
export function snapBoxToSlotAspect(
  box: FramerBox,
  srcW: number,
  srcH: number,
  targetStageAspectFloat: number,
  slotRectPct: CropRegionRect,
): FramerBox {
  const safeSrcW = Math.max(1, srcW);
  const safeSrcH = Math.max(1, srcH);
  const srcAspect = safeSrcW / safeSrcH;
  const slotAspect =
    targetStageAspectFloat *
    (Math.max(1, slotRectPct.width) / Math.max(1, slotRectPct.height));

  // In % space: (wPct / 100 * srcW) / (hPct / 100 * srcH) = slotAspect
  // => wPct / hPct = slotAspect / srcAspect
  const desiredPctRatio = slotAspect / srcAspect;
  const cx = box.x + box.width / 2;
  const cy = box.y + box.height / 2;

  let newW = box.width;
  let newH = newW / desiredPctRatio;
  if (newH > 96) {
    newH = 96;
    newW = newH * desiredPctRatio;
  }
  if (newW > 96) {
    newW = 96;
    newH = newW / desiredPctRatio;
  }
  newW = Math.max(12, newW);
  newH = Math.max(12, newH);

  const clampedX = Math.max(0, Math.min(100 - newW, cx - newW / 2));
  const clampedY = Math.max(0, Math.min(100 - newH, cy - newH / 2));
  return {
    ...box,
    x: Number(clampedX.toFixed(1)),
    y: Number(clampedY.toFixed(1)),
    width: Number(newW.toFixed(1)),
    height: Number(newH.toFixed(1)),
  };
}

/**
 * Generates aspect-preserving FFmpeg `crop -> scale -> center-crop` filters
 * matching `computeCropToSlotCoverRect` pixel-for-pixel.
 */
export function buildFFmpegCropToSlotFilters(
  cropPct: CropRegionRect,
  slotW: number,
  slotH: number,
  scaleQualityFlags: string,
  fitMode: 'cover' | 'contain' = 'cover',
): string[] {
  const c = clampPctRect(cropPct);
  const wEven = Math.max(2, Math.round(slotW / 2) * 2);
  const hEven = Math.max(2, Math.round(slotH / 2) * 2);
  const cropFilter = `crop=w='max(2,trunc(iw*${(c.width / 100).toFixed(5)}/2)*2)':h='max(2,trunc(ih*${(c.height / 100).toFixed(5)}/2)*2)':x='trunc(iw*${(c.x / 100).toFixed(5)})':y='trunc(ih*${(c.y / 100).toFixed(5)})'`;

  if (fitMode === 'contain') {
    return [
      cropFilter,
      `scale=${wEven}:${hEven}:force_original_aspect_ratio=decrease:${scaleQualityFlags}`,
      `pad=${wEven}:${hEven}:(ow-iw)/2:(oh-ih)/2:black`,
      'setsar=1',
    ];
  }
  return [
    cropFilter,
    `scale=${wEven}:${hEven}:force_original_aspect_ratio=increase:${scaleQualityFlags}`,
    `crop=${wEven}:${hEven}:(iw-${wEven})/2:(ih-${hEven})/2`,
    'setsar=1',
  ];
}

export interface PipFrameStyle {
  radiusPct: number;
  borderWidth: number;
  borderColor: string;
  neonGlow: number;
}

export function resolvePipStyle(fs: FramerSettings): PipFrameStyle {
  return {
    radiusPct: Math.max(0, Math.min(100, fs.pipRadius ?? 18)),
    borderWidth: Math.max(0, Math.min(12, fs.pipBorderWidth ?? Math.max(1, Math.min(4, fs.dividerWidth || 2)))),
    borderColor: fs.pipBorderColor || (fs.dividerColor && fs.dividerColor !== '#000000' ? fs.dividerColor : '#ffffff'),
    neonGlow: Math.max(0, Math.min(100, fs.pipNeonGlow ?? 0)),
  };
}

/**
 * Converts a 0..100 corner roundness percentage (or fixed canonical px fallback)
 * into a crisp corner radius in pixels for a rectangle of size `w x h`.
 */
export function computeCornerRadiusPx(
  w: number,
  h: number,
  radiusPct?: number,
  fixedRadiusPx?: number,
): number {
  const halfMin = Math.max(0, Math.min(w, h) / 2);
  if (typeof radiusPct === 'number' && Number.isFinite(radiusPct)) {
    return Math.min(halfMin, (Math.max(0, Math.min(100, radiusPct)) / 100) * halfMin);
  }
  return Math.min(halfMin, Math.max(0, fixedRadiusPx ?? 0));
}
