import type { TimelineClip } from '../types';
import { hasTimeVaryingAnimation } from './animations';
import { clamp } from './easing';
import { canvasToPngBytes } from './export-raster';
import { computeSafeAnimatedBoundingBox, renderTextClipOnCanvas } from './text-renderer';

export interface AnimatedOverlaySegment {
  kind: 'static-png' | 'png-sequence';
  /** For static-png: file path. For png-sequence: sprintf pattern e.g. `frame_%05d.png` */
  pathOrPattern: string;
  startSec: number;
  endSec: number;
  x: number;
  y: number;
  width: number;
  height: number;
  fps: number;
  frameCount: number;
  tempFilesCreated: string[];
}

export interface OverlayRenderSegmentPlan {
  segments: AnimatedOverlaySegment[];
}

/**
 * Generates deterministic frame-accurate FFmpeg overlay segments for animated text / motion-graphic clips.
 * - Strictly static clips emit 1 tight PNG (fast-path).
 * - Clips with In/Out only and an idle middle >= 0.25s emit 3 segments:
 *   [animated In sequence] -> [1 static hold PNG] -> [animated Out sequence]
 *   so even 60s clips render instantaneously without thousands of duplicate PNGs.
 * - Clips with Middle loop animations, Keyframes, split word/char staggers, or short durations emit 1 unified sequence.
 */
export async function buildTextOverlaySegments(params: {
  clip: TimelineClip;
  exportW: number;
  exportH: number;
  fps: number;
  scratchDir: string;
  writeBinary: (path: string, bytes: Uint8Array) => Promise<unknown>;
  joinPath: (dir: string, file: string) => string;
  onProgress?: (fraction: number) => void;
}): Promise<OverlayRenderSegmentPlan> {
  const { clip, exportW, exportH, fps, scratchDir, writeBinary, joinPath, onProgress } = params;
  const dur = Math.max(0.05, clip.duration || 4);
  const clipStart = Math.max(0, clip.timelineStart);
  const totalFrames = Math.max(1, Math.round(dur * fps));
  const animated = hasTimeVaryingAnimation(clip);

  // Sample timestamps across clip duration to compute a rock-solid tight bounding box
  const sampleCount = animated ? Math.min(25, Math.max(7, Math.ceil(dur * 6))) : 1;
  const sampleTimes = Array.from({ length: sampleCount }, (_, i) =>
    sampleCount === 1 ? dur * 0.5 : (i / (sampleCount - 1)) * dur,
  );
  const box = computeSafeAnimatedBoundingBox(clip, exportW, exportH, sampleTimes);

  const renderCroppedFrameBytes = async (localT: number): Promise<Uint8Array> => {
    const canvas = document.createElement('canvas');
    canvas.width = box.width;
    canvas.height = box.height;
    const ctx = canvas.getContext('2d');
    if (ctx) {
      ctx.clearRect(0, 0, box.width, box.height);
      ctx.save();
      ctx.translate(-box.x, -box.y);
      renderTextClipOnCanvas(ctx, clip, localT, exportW, exportH);
      ctx.restore();
    }
    return canvasToPngBytes(canvas);
  };

  const uniqueTag = `${clip.id.replace(/[^a-zA-Z0-9_-]/g, '_')}_${Date.now()}`;
  const tempFilesCreated: string[] = [];

  if (!animated) {
    const pngPath = joinPath(scratchDir, `__wc_txt_static_${uniqueTag}.png`);
    const bytes = await renderCroppedFrameBytes(dur * 0.5);
    await writeBinary(pngPath, bytes);
    tempFilesCreated.push(pngPath);
    return {
      segments: [
        {
          kind: 'static-png',
          pathOrPattern: pngPath,
          startSec: clipStart,
          endSec: clipStart + dur,
          x: box.x,
          y: box.y,
          width: box.width,
          height: box.height,
          fps,
          frameCount: 1,
          tempFilesCreated,
        },
      ],
    };
  }

  // Determine whether we can optimize an idle middle hold window cleanly
  const hasLoopOrKeyframes =
    Boolean(clip.animations?.middle && clip.animations.middle.presetId !== 'none') ||
    Boolean(clip.animations?.keyframes && clip.animations.keyframes.some((t) => t.keyframes.length > 1));

  const inSlot = clip.animations?.in && clip.animations.in.presetId !== 'none' ? clip.animations.in : undefined;
  const outSlot = clip.animations?.out && clip.animations.out.presetId !== 'none' ? clip.animations.out : undefined;

  const splitStaggerExtra =
    inSlot?.split && inSlot.split !== 'none'
      ? Math.max(0, (clip.textContent || '').length * (inSlot.stagger ?? 0.04))
      : 0;

  let inWindowDur = inSlot
    ? (inSlot.delay ?? 0) + Math.max(0.05, inSlot.duration || 0.45) + splitStaggerExtra
    : clip.fadeIn > 0.01
      ? clip.fadeIn
      : clip.animationPreset
        ? Math.max(0.4, clip.fadeIn || 0.5)
        : 0;

  let outWindowDur = outSlot
    ? Math.max(0.05, outSlot.duration || 0.45)
    : clip.fadeOut > 0.01
      ? clip.fadeOut
      : 0;

  if (inWindowDur + outWindowDur > dur) {
    const ratio = dur / Math.max(0.01, inWindowDur + outWindowDur);
    inWindowDur *= ratio;
    outWindowDur *= ratio;
  }

  const holdDur = dur - inWindowDur - outWindowDur;
  const canSplitStaticHold = !hasLoopOrKeyframes && holdDur >= 0.3 && totalFrames > 36;

  if (!canSplitStaticHold) {
    // Render unified contiguous frame-accurate PNG sequence
    const seqPrefix = `__wc_txt_seq_${uniqueTag}_`;
    for (let f = 0; f < totalFrames; f++) {
      const localT = clamp(f / fps, 0, dur);
      const framePath = joinPath(scratchDir, `${seqPrefix}${String(f).padStart(5, '0')}.png`);
      const bytes = await renderCroppedFrameBytes(localT);
      await writeBinary(framePath, bytes);
      tempFilesCreated.push(framePath);
      if (onProgress && f % 5 === 0) onProgress((f + 1) / totalFrames);
    }
    return {
      segments: [
        {
          kind: 'png-sequence',
          pathOrPattern: joinPath(scratchDir, `${seqPrefix}%05d.png`),
          startSec: clipStart,
          endSec: clipStart + dur,
          x: box.x,
          y: box.y,
          width: box.width,
          height: box.height,
          fps,
          frameCount: totalFrames,
          tempFilesCreated,
        },
      ],
    };
  }

  // Split into [In seq] + [Static middle hold PNG] + [Out seq] on exact frame boundaries
  const segments: AnimatedOverlaySegment[] = [];
  const inFrames = inWindowDur > 0.01 ? Math.max(1, Math.ceil(inWindowDur * fps)) : 0;
  const outFrames = outWindowDur > 0.01 ? Math.max(1, Math.ceil(outWindowDur * fps)) : 0;
  const holdStartFrame = inFrames;
  const outStartFrame = Math.max(holdStartFrame, totalFrames - outFrames);

  let renderedCount = 0;
  const totalWork = inFrames + 1 + Math.max(0, totalFrames - outStartFrame);

  if (inFrames > 0) {
    const inPrefix = `__wc_txt_in_${uniqueTag}_`;
    const inFiles: string[] = [];
    for (let f = 0; f < inFrames; f++) {
      const localT = clamp(f / fps, 0, dur);
      const framePath = joinPath(scratchDir, `${inPrefix}${String(f).padStart(5, '0')}.png`);
      await writeBinary(framePath, await renderCroppedFrameBytes(localT));
      inFiles.push(framePath);
      renderedCount++;
      if (onProgress && renderedCount % 5 === 0) onProgress(renderedCount / totalWork);
    }
    segments.push({
      kind: 'png-sequence',
      pathOrPattern: joinPath(scratchDir, `${inPrefix}%05d.png`),
      startSec: clipStart,
      endSec: clipStart + inFrames / fps,
      x: box.x,
      y: box.y,
      width: box.width,
      height: box.height,
      fps,
      frameCount: inFrames,
      tempFilesCreated: inFiles,
    });
  }

  if (outStartFrame > holdStartFrame) {
    const holdLocalT = clamp(((holdStartFrame + outStartFrame) * 0.5) / fps, 0, dur);
    const holdPath = joinPath(scratchDir, `__wc_txt_hold_${uniqueTag}.png`);
    await writeBinary(holdPath, await renderCroppedFrameBytes(holdLocalT));
    renderedCount++;
    segments.push({
      kind: 'static-png',
      pathOrPattern: holdPath,
      startSec: clipStart + holdStartFrame / fps,
      endSec: clipStart + outStartFrame / fps,
      x: box.x,
      y: box.y,
      width: box.width,
      height: box.height,
      fps,
      frameCount: 1,
      tempFilesCreated: [holdPath],
    });
  }

  const actualOutCount = totalFrames - outStartFrame;
  if (actualOutCount > 0) {
    const outPrefix = `__wc_txt_out_${uniqueTag}_`;
    const outFiles: string[] = [];
    for (let i = 0; i < actualOutCount; i++) {
      const globalFrame = outStartFrame + i;
      const localT = clamp(globalFrame / fps, 0, dur);
      const framePath = joinPath(scratchDir, `${outPrefix}${String(i).padStart(5, '0')}.png`);
      await writeBinary(framePath, await renderCroppedFrameBytes(localT));
      outFiles.push(framePath);
      renderedCount++;
      if (onProgress && renderedCount % 5 === 0) onProgress(renderedCount / totalWork);
    }
    segments.push({
      kind: 'png-sequence',
      pathOrPattern: joinPath(scratchDir, `${outPrefix}%05d.png`),
      startSec: clipStart + outStartFrame / fps,
      endSec: clipStart + dur,
      x: box.x,
      y: box.y,
      width: box.width,
      height: box.height,
      fps,
      frameCount: actualOutCount,
      tempFilesCreated: outFiles,
    });
  }

  return { segments };
}
