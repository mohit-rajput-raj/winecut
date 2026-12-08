'use client';

/* eslint-disable @next/next/no-img-element */
import React, { useRef, useEffect, useState } from 'react';
import {
  CropRegionRect,
  FramerBox,
  FramerSettings,
  MediaAsset,
  TimelineClip,
} from '../../lib/editor/types';
import { evaluateClipMotion } from '../../lib/editor/engine/animations';
import { buildCssFilter } from '../../lib/editor/render-utils';
import {
  evaluateClipSpeedAtTime,
  mapTimelineToSourceOffset,
} from '../../lib/editor/engine/velocity';
import { WebGL2LayerProcessor } from '../../lib/editor/engine/compositor-webgl';
import { extractColorGradeValues } from '../../lib/editor/engine/grading';
import {
  computeCornerRadiusPx,
  computeCropToSlotCoverRect,
  getSlotRectsFromFramer,
  resolvePipStyle,
} from '../../lib/editor/engine/framer';

export interface InteractiveFramerBoxProps {
  box: FramerBox;
  onChange: (updates: Partial<FramerBox>) => void;
  containerRef: React.RefObject<HTMLDivElement | null>;
  onInteractionStart?: (label?: string) => void;
  onInteractionEnd?: () => void;
  effectiveCoverPct?: CropRegionRect | null;
  lockedPctRatio?: number | null;
}

export function InteractiveFramerBox({
  box,
  onChange,
  containerRef,
  onInteractionStart,
  onInteractionEnd,
  effectiveCoverPct,
  lockedPctRatio,
}: InteractiveFramerBoxProps) {
  const isTop = box.id === 'top';
  const themeBorder = isTop ? 'border-zinc-100' : 'border-zinc-400';
  const themeBg = isTop ? 'bg-white/[0.04]' : 'bg-zinc-400/[0.04]';
  const badgeBg = isTop
    ? 'bg-zinc-100 text-zinc-950 border border-white'
    : 'bg-zinc-900/95 text-zinc-100 border border-zinc-600';
  const dotColor = isTop ? 'bg-zinc-900' : 'bg-zinc-300';

  const handlePointerDownMove = (e: React.PointerEvent) => {
    e.stopPropagation();
    e.preventDefault();
    const container = containerRef.current;
    if (!container) return;

    onInteractionStart?.(`Move ${box.label}`);
    const rect = container.getBoundingClientRect();
    const startClientX = e.clientX;
    const startClientY = e.clientY;
    const startX = box.x;
    const startY = box.y;

    const onPointerMove = (moveEv: PointerEvent) => {
      const deltaPercentX = ((moveEv.clientX - startClientX) / rect.width) * 100;
      const deltaPercentY = ((moveEv.clientY - startClientY) / rect.height) * 100;
      const newX = Math.max(0, Math.min(100 - box.width, startX + deltaPercentX));
      const newY = Math.max(0, Math.min(100 - box.height, startY + deltaPercentY));
      onChange({ x: Number(newX.toFixed(1)), y: Number(newY.toFixed(1)) });
    };

    const onPointerUp = () => {
      onInteractionEnd?.();
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerUp);
    };

    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', onPointerUp);
  };

  const handlePointerDownResize = (handle: string, e: React.PointerEvent) => {
    e.stopPropagation();
    e.preventDefault();
    const container = containerRef.current;
    if (!container) return;

    onInteractionStart?.(`Resize ${box.label}`);
    const rect = container.getBoundingClientRect();
    const startClientX = e.clientX;
    const startClientY = e.clientY;
    const startX = box.x;
    const startY = box.y;
    const startW = box.width;
    const startH = box.height;

    const onPointerMove = (moveEv: PointerEvent) => {
      const deltaX = ((moveEv.clientX - startClientX) / rect.width) * 100;
      const deltaY = ((moveEv.clientY - startClientY) / rect.height) * 100;
      let newX = startX;
      let newY = startY;
      let newW = startW;
      let newH = startH;

      if (handle.includes('e')) newW = Math.max(12, Math.min(100 - startX, startW + deltaX));
      if (handle.includes('s')) newH = Math.max(12, Math.min(100 - startY, startH + deltaY));
      if (handle.includes('w')) {
        const potentialW = Math.max(12, startW - deltaX);
        if (startX + (startW - potentialW) >= 0) {
          newW = potentialW;
          newX = startX + (startW - potentialW);
        }
      }
      if (handle.includes('n')) {
        const potentialH = Math.max(12, startH - deltaY);
        if (startY + (startH - potentialH) >= 0) {
          newH = potentialH;
          newY = startY + (startH - potentialH);
        }
      }

      if (lockedPctRatio && lockedPctRatio > 0) {
        if (handle === 'n' || handle === 's') {
          const targetW = Math.max(12, Math.min(100 - newX, newH * lockedPctRatio));
          newW = targetW;
          newH = newW / lockedPctRatio;
        } else {
          const targetH = newW / lockedPctRatio;
          if (newY + targetH <= 100) {
            newH = Math.max(12, targetH);
          } else {
            newH = Math.max(12, 100 - newY);
            newW = newH * lockedPctRatio;
          }
        }
      }

      onChange({
        x: Number(newX.toFixed(1)),
        y: Number(newY.toFixed(1)),
        width: Number(newW.toFixed(1)),
        height: Number(newH.toFixed(1)),
      });
    };

    const onPointerUp = () => {
      onInteractionEnd?.();
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerUp);
    };

    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', onPointerUp);
  };

  const handles = [
    { id: 'nw', cursor: 'nwse-resize', style: { top: -4, left: -4 } },
    { id: 'n', cursor: 'ns-resize', style: { top: -4, left: 'calc(50% - 4px)' } },
    { id: 'ne', cursor: 'nesw-resize', style: { top: -4, right: -4 } },
    { id: 'e', cursor: 'ew-resize', style: { top: 'calc(50% - 4px)', right: -4 } },
    { id: 'se', cursor: 'nwse-resize', style: { bottom: -4, right: -4 } },
    { id: 's', cursor: 'ns-resize', style: { bottom: -4, left: 'calc(50% - 4px)' } },
    { id: 'sw', cursor: 'nesw-resize', style: { bottom: -4, left: -4 } },
    { id: 'w', cursor: 'ew-resize', style: { top: 'calc(50% - 4px)', left: -4 } },
  ];

  return (
    <div
      className={`absolute border-2 ${themeBorder} ${themeBg} cursor-move select-none z-20`}
      style={{
        left: `${box.x}%`,
        top: `${box.y}%`,
        width: `${box.width}%`,
        height: `${box.height}%`,
      }}
      onPointerDown={handlePointerDownMove}
    >
      <div
        className={`absolute -top-7 left-0 ${badgeBg} font-medium text-[11px] px-2 py-0.5 rounded-sm shadow-md flex items-center gap-1.5 whitespace-nowrap pointer-events-none`}
      >
        <span className={`w-1.5 h-1.5 rounded-full ${dotColor}`} />
        <span>{box.label}</span>
      </div>

      {/* Subtle inner dashed safe-cover guide showing exact slot-matched region */}
      {effectiveCoverPct &&
        box.width > 0 &&
        box.height > 0 &&
        (Math.abs(effectiveCoverPct.width - box.width) > 1.2 ||
          Math.abs(effectiveCoverPct.height - box.height) > 1.2) && (
          <div
            className="absolute border border-dashed border-white/60 pointer-events-none"
            style={{
              left: `${((effectiveCoverPct.x - box.x) / box.width) * 100}%`,
              top: `${((effectiveCoverPct.y - box.y) / box.height) * 100}%`,
              width: `${(effectiveCoverPct.width / box.width) * 100}%`,
              height: `${(effectiveCoverPct.height / box.height) * 100}%`,
            }}
          >
            <span className="absolute bottom-0.5 right-1 text-[8px] font-mono uppercase tracking-wider text-white/80 bg-black/70 px-1 rounded">
              Cover
            </span>
          </div>
        )}

      <div className="absolute inset-0 flex items-center justify-center pointer-events-none opacity-40">
        <div className="w-4 h-[1px] bg-white" />
        <div className="h-4 w-[1px] bg-white absolute" />
      </div>

      {handles.map((h) => (
        <div
          key={h.id}
          className="absolute w-2.5 h-2.5 bg-white border border-black/50 shadow-xs z-30 hover:scale-125 transition-transform"
          style={{ ...h.style, cursor: h.cursor }}
          onPointerDown={(e) => handlePointerDownResize(h.id, e)}
        />
      ))}
    </div>
  );
}

// Live Split Preview with unified crop-to-slot cover math, WebGL2 shader support, & reactive repaints
export function SplitResultPreview({
  videoAsset,
  primaryClip,
  overlayClips = [],
  mediaLibrary = [],
  currentTime,
  isPlaying,
  playbackRate,
  framerSettings,
  isMuted,
  volume,
  selectedClipId,
  onSelectClip,
  compact = false,
}: {
  videoAsset: MediaAsset;
  primaryClip?: TimelineClip;
  overlayClips?: TimelineClip[];
  mediaLibrary?: MediaAsset[];
  currentTime: number;
  isPlaying: boolean;
  playbackRate: number;
  framerSettings: FramerSettings;
  isMuted: boolean;
  volume: number;
  selectedClipId?: string | null;
  onSelectClip?: (clipId: string | null) => void;
  compact?: boolean;
}) {
  const sourceVideoRef = useRef<HTMLVideoElement>(null);
  const compositeCanvasRef = useRef<HTMLCanvasElement>(null);
  const cardRef = useRef<HTMLDivElement>(null);
  const procRef = useRef<WebGL2LayerProcessor | null>(null);
  const drawOnceRef = useRef<() => void>(() => {});
  const [cardHeight, setCardHeight] = useState(382);

  useEffect(() => {
    const el = cardRef.current;
    if (!el) return;
    const ro = new ResizeObserver((entries) => {
      for (const entry of entries) {
        if (entry.contentRect.height > 40) {
          setCardHeight(entry.contentRect.height);
        }
      }
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const overlayStageScale = Math.max(0.2, cardHeight / 382);

  const localTime = primaryClip ? Math.max(0, currentTime - primaryClip.timelineStart) : currentTime;
  const hasLayerEffects = (primaryClip?.layerEffects?.length ?? 0) > 0;
  const splitRenderRef = useRef({
    primaryClip,
    framerSettings,
    currentTime,
  });

  useEffect(() => {
    splitRenderRef.current = {
      primaryClip,
      framerSettings,
      currentTime,
    };
    drawOnceRef.current();
  }, [primaryClip, framerSettings, currentTime]);

  useEffect(() => {
    const vid = sourceVideoRef.current;
    const srcTime = primaryClip
      ? (primaryClip.sourceStart || 0) + mapTimelineToSourceOffset(primaryClip, localTime)
      : currentTime;
    const instSpeed = primaryClip ? evaluateClipSpeedAtTime(primaryClip, localTime) : 1;
    const rate = Math.max(0.1, Math.min(8.0, playbackRate * instSpeed));
    const seekThreshold = isPlaying ? 0.45 : 0.04;

    if (vid) {
      if (Math.abs(vid.currentTime - srcTime) > seekThreshold) {
        vid.currentTime = srcTime;
      }
      vid.playbackRate = rate;
      vid.volume = Math.max(0, Math.min(1, volume / 100));
      if (isPlaying) {
        if (vid.paused) vid.play().catch(() => {});
      } else {
        vid.pause();
      }
    }
  }, [currentTime, localTime, primaryClip, isPlaying, playbackRate, volume]);

  // Lazy WebGL2 processor (canvas is always mounted so ref is valid on first effect pass)
  useEffect(() => {
    const proc = new WebGL2LayerProcessor();
    procRef.current = proc.isReady() ? proc : null;
    return () => {
      proc.dispose();
      procRef.current = null;
    };
  }, []);

  const targetDims =
    framerSettings.targetAspectRatio === '1:1'
      ? { w: 720, h: 720, aspectClass: 'aspect-square' }
      : framerSettings.targetAspectRatio === '4:5'
        ? { w: 640, h: 800, aspectClass: 'aspect-[4/5]' }
        : { w: 540, h: 960, aspectClass: 'aspect-[9/16]' };

  useEffect(() => {
    const outCanvas = compositeCanvasRef.current;
    if (!outCanvas) return;

    let cancelled = false;
    let rafId = 0;

    const paint = () => {
      const { primaryClip: pClip, framerSettings: fs, currentTime: tNow } = splitRenderRef.current;
      const vid = sourceVideoRef.current;
      const ctx = outCanvas.getContext('2d');
      if (!ctx || !vid || vid.readyState < 2) return;

      const w = outCanvas.width;
      const h = outCanvas.height;
      ctx.fillStyle = '#09090b';
      ctx.fillRect(0, 0, w, h);

      const hasMask = Boolean(pClip?.mask && pClip.mask.type !== 'none');
      const hasEffects =
        (pClip?.effects?.length ?? 0) > 0 ||
        Boolean(pClip?.lutId && pClip.lutId !== 'none') ||
        (pClip?.layerEffects?.length ?? 0) > 0 ||
        hasMask;

      let sourceSurface: CanvasImageSource = vid;
      let srcW = vid.videoWidth || 1280;
      let srcH = vid.videoHeight || 720;

      const proc = procRef.current;
      if (hasEffects && proc && proc.isReady()) {
        const grade = extractColorGradeValues(pClip?.effects, pClip?.lutId);
        proc.renderFrame(
          vid,
          Math.min(1280, srcW),
          Math.min(720, srcH),
          grade,
          pClip?.mask,
          pClip?.layerEffects || [],
          tNow,
        );
        sourceSurface = proc.canvas;
        srcW = proc.canvas.width;
        srcH = proc.canvas.height;
      }

      const { topSlot, bottomSlot } = getSlotRectsFromFramer(fs);

      const drawSlot = (
        cropBox: CropRegionRect,
        slotPct: CropRegionRect,
        rounded = false,
      ) => {
        const dstX = (slotPct.x / 100) * w;
        const dstY = (slotPct.y / 100) * h;
        const dstW = (slotPct.width / 100) * w;
        const dstH = (slotPct.height / 100) * h;
        const r = computeCropToSlotCoverRect(
          srcW,
          srcH,
          cropBox,
          dstX,
          dstY,
          dstW,
          dstH,
          'cover',
        );
        const pipStyle = resolvePipStyle(fs);
        const rad = rounded ? computeCornerRadiusPx(dstW, dstH, pipStyle.radiusPct) : 0;
        const glowBlur = rounded && pipStyle.neonGlow > 0 ? (pipStyle.neonGlow / 100) * 28 * (h / 960) : 0;

        if (rounded && glowBlur > 0) {
          ctx.save();
          ctx.shadowColor = pipStyle.borderColor;
          ctx.shadowBlur = glowBlur;
          ctx.fillStyle = pipStyle.borderColor;
          ctx.beginPath();
          ctx.roundRect(dstX, dstY, dstW, dstH, rad);
          ctx.fill();
          ctx.restore();
        }

        ctx.save();
        if (rounded && rad > 0) {
          ctx.beginPath();
          ctx.roundRect(dstX, dstY, dstW, dstH, rad);
          ctx.clip();
        }
        ctx.drawImage(sourceSurface, r.sx, r.sy, r.sw, r.sh, r.dx, r.dy, r.dw, r.dh);
        ctx.restore();
        if (rounded && (pipStyle.borderWidth > 0 || glowBlur > 0)) {
          const strokeW = Math.max(pipStyle.borderWidth > 0 ? 1 : 0, pipStyle.borderWidth * (h / 720));
          ctx.save();
          ctx.strokeStyle = pipStyle.borderColor;
          ctx.lineWidth = Math.max(1.5, strokeW);
          if (glowBlur > 0) {
            ctx.shadowColor = pipStyle.borderColor;
            ctx.shadowBlur = glowBlur;
          }
          ctx.beginPath();
          ctx.roundRect(dstX, dstY, dstW, dstH, rad);
          ctx.stroke();
          ctx.restore();
        }
      };

      if (fs.layout === 'pip' && bottomSlot) {
        drawSlot(fs.bottomBox, bottomSlot, false);
        drawSlot(fs.topBox, topSlot, true);
      } else {
        if (bottomSlot) {
          drawSlot(fs.bottomBox, bottomSlot, false);
        }
        drawSlot(fs.topBox, topSlot, false);
        if (bottomSlot && fs.dividerWidth > 0) {
          ctx.fillStyle = fs.dividerColor || '#09090b';
          if (fs.layout === 'horizontal_split') {
            const splitX = (topSlot.width / 100) * w;
            ctx.fillRect(splitX - fs.dividerWidth / 2, 0, fs.dividerWidth, h);
          } else {
            const splitY = (topSlot.height / 100) * h;
            ctx.fillRect(0, splitY - fs.dividerWidth / 2, w, fs.dividerWidth);
          }
        }
      }
    };

    drawOnceRef.current = paint;

    const tick = () => {
      if (cancelled) return;
      paint();
      if (isPlaying || hasLayerEffects) {
        rafId = requestAnimationFrame(tick);
      }
    };

    const vid = sourceVideoRef.current;
    vid?.addEventListener('seeked', paint);
    vid?.addEventListener('loadeddata', paint);
    vid?.addEventListener('canplay', paint);
    tick();

    return () => {
      cancelled = true;
      cancelAnimationFrame(rafId);
      drawOnceRef.current = () => {};
      vid?.removeEventListener('seeked', paint);
      vid?.removeEventListener('loadeddata', paint);
      vid?.removeEventListener('canplay', paint);
    };
  }, [primaryClip?.id, videoAsset.url, isPlaying, hasLayerEffects, targetDims.w, targetDims.h]);

  const baseMotion = primaryClip ? evaluateClipMotion(primaryClip, localTime) : null;

  return (
    <div className={`w-full h-full flex items-center justify-center ${compact ? 'p-1' : 'p-2'}`}>
      <div
        ref={cardRef}
        onClick={() => onSelectClip?.(primaryClip?.id ?? null)}
        className={`h-full ${targetDims.aspectClass} max-w-full bg-zinc-950 rounded-xl overflow-hidden shadow-2xl border border-zinc-800 flex flex-col relative`}
        style={
          baseMotion
            ? {
                transform: `scale(${baseMotion.scaleX}, ${baseMotion.scaleY}) rotate(${baseMotion.rotation}deg)`,
                opacity: baseMotion.opacity,
              }
            : undefined
        }
      >
        <video
          ref={sourceVideoRef}
          src={videoAsset.useProxyForPreview && videoAsset.proxyUrl ? videoAsset.proxyUrl : videoAsset.url}
          muted={isMuted || volume === 0}
          playsInline
          crossOrigin="anonymous"
          preload="auto"
          className="absolute w-px h-px opacity-0 pointer-events-none"
        />

        <canvas
          ref={compositeCanvasRef}
          width={targetDims.w}
          height={targetDims.h}
          className="w-full h-full object-contain pointer-events-none"
        />

        {/* Active Stickers, Image Overlays & Rich Text rendered inside resolution-locked 9:16 stage */}
        <div
          className="absolute inset-0 pointer-events-none flex items-center justify-center z-20"
        >
          <div
            style={{
              width: '215px',
              height: '382px',
              transform: `scale(${overlayStageScale})`,
              transformOrigin: 'center center',
            }}
            className="relative shrink-0 overflow-hidden pointer-events-none"
          >
        {overlayClips.map((c) => {
          const m = evaluateClipMotion(c, Math.max(0, currentTime - c.timelineStart));
          const isSel = selectedClipId === c.id;
          if (c.type === 'sticker' && c.stickerSvg) {
            return (
              <div
                key={c.id}
                onClick={(e) => {
                  e.stopPropagation();
                  onSelectClip?.(c.id);
                }}
                style={{
                  transform: `translate(${(c.transform.x || 0) * 0.55 + m.dx}px, ${(c.transform.y || 0) * 0.55 + m.dy}px) scale(${(c.transform.scale || 0.45) * m.scaleX}) rotate(${(c.transform.rotation || 0) + m.rotation}deg)`,
                  opacity: (c.transform.opacity ?? 1) * m.opacity,
                }}
                className={`absolute inset-0 flex items-center justify-center pointer-events-auto cursor-pointer z-20 ${
                  isSel ? 'ring-1 ring-cyan-400' : ''
                }`}
              >
                <img
                  src={`data:image/svg+xml;utf8,${encodeURIComponent(c.stickerSvg)}`}
                  alt={c.name}
                  className="max-w-[60%] max-h-[60%] object-contain"
                />
              </div>
            );
          }

          if (c.type === 'image') {
            const asset = mediaLibrary.find((a) => a.id === c.assetId);
            if (!asset?.url) return null;
            return (
              <div
                key={c.id}
                onClick={(e) => {
                  e.stopPropagation();
                  onSelectClip?.(c.id);
                }}
                style={{
                  transform: `translate(${(c.transform.x || 0) * 0.55 + m.dx}px, ${(c.transform.y || 0) * 0.55 + m.dy}px) scale(${(c.transform.scale || 1) * m.scaleX})`,
                  opacity: (c.transform.opacity ?? 1) * m.opacity,
                }}
                className="absolute inset-0 flex items-center justify-center pointer-events-auto cursor-pointer z-20"
              >
                <img
                  src={asset.url}
                  alt={c.name}
                  className="max-w-[70%] max-h-[50%] object-contain rounded"
                  style={{ filter: buildCssFilter(c.effects, c.lutId) }}
                />
              </div>
            );
          }

          if (c.type === 'text' && c.textContent) {
            return (
              <div
                key={c.id}
                onClick={(e) => {
                  e.stopPropagation();
                  onSelectClip?.(c.id);
                }}
                style={{
                  transform: `translate(${(c.transform.x || 0) * 0.55 + m.dx}px, ${(c.transform.y || 0) * 0.55 + m.dy}px) scale(${(c.transform.scale || 1) * m.scaleX})`,
                  opacity: (c.transform.opacity ?? 1) * m.opacity,
                }}
                className="absolute inset-x-0 bottom-10 flex justify-center px-3 pointer-events-auto cursor-pointer z-30"
              >
                <div
                  className="text-center font-bold"
                  style={{
                    color: c.gradientColors ? 'transparent' : c.textColor || '#ffffff',
                    backgroundImage: c.gradientColors
                      ? `linear-gradient(90deg, ${c.gradientColors[0]}, ${c.gradientColors[1]})`
                      : undefined,
                    WebkitBackgroundClip: c.gradientColors ? 'text' : undefined,
                    backgroundColor: !c.gradientColors ? c.textBgColor || 'rgba(0,0,0,0.7)' : undefined,
                    fontSize: `${Math.max(12, (c.fontSize || 28) * 0.45)}px`,
                    padding: `${c.bgPadding ?? 6}px ${(c.bgPadding ?? 6) * 1.6}px`,
                    borderRadius: `${c.bgRadius ?? 8}px`,
                    WebkitTextStroke: c.strokeWidth ? `${Math.max(1, c.strokeWidth * 0.4)}px ${c.strokeColor || '#000'}` : undefined,
                    textShadow: c.shadowBlur ? `0 2px ${c.shadowBlur}px ${c.shadowColor || 'rgba(0,0,0,0.85)'}` : undefined,
                  }}
                >
                  {c.textContent}
                </div>
              </div>
            );
          }

          return null;
        })}
          </div>
        </div>
      </div>
    </div>
  );
}
