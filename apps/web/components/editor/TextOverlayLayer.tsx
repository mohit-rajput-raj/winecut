'use client';

import React, { useEffect, useRef, useState } from 'react';
import type { TimelineClip } from '../../lib/editor/types';
import { evaluateClipState } from '../../lib/editor/engine/animations';
import { ensureGoogleFontLoaded } from '../../lib/editor/engine/font-manager';
import {
  getEffectiveTextAnchor,
  measureStyledTextLayout,
  renderTextClipOnCanvas,
} from '../../lib/editor/engine/text-renderer';

interface TextOverlayLayerProps {
  clip: TimelineClip;
  localTime: number;
  canonicalWidth: number;
  canonicalHeight: number;
  zIndex: number;
  isSelected: boolean;
}

/**
 * Deterministic Live-Preview Layer backed by the exact same `TextRenderer` + `AnimationEngine`
 * pipeline used during FFmpeg Export — ensuring 100% preview-to-export visual & timing parity.
 */
export function TextOverlayLayer({
  clip,
  localTime,
  canonicalWidth,
  canonicalHeight,
  zIndex,
  isSelected,
}: TextOverlayLayerProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [fontRevision, setFontRevision] = useState(0);
  const [hitBox, setHitBox] = useState({ cx: canonicalWidth * 0.5, cy: canonicalHeight * 0.84, w: 160, h: 42 });

  useEffect(() => {
    let active = true;
    ensureGoogleFontLoaded(clip.fontFamily, clip.fontWeight ?? '800', Boolean(clip.fontItalic)).then(() => {
      if (active) setFontRevision((v) => v + 1);
    });
    return () => {
      active = false;
    };
  }, [clip.fontFamily, clip.fontWeight, clip.fontItalic]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const dpr = Math.min(2.5, typeof window !== 'undefined' ? window.devicePixelRatio || 2 : 2);
    const targetW = Math.max(2, Math.round(canonicalWidth * dpr));
    const targetH = Math.max(2, Math.round(canonicalHeight * dpr));
    if (canvas.width !== targetW) canvas.width = targetW;
    if (canvas.height !== targetH) canvas.height = targetH;

    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, canonicalWidth, canonicalHeight);

    const state = evaluateClipState(clip, localTime);
    const metrics = measureStyledTextLayout(ctx, clip, canonicalWidth, canonicalHeight, state);
    const { anchorX, anchorY } = getEffectiveTextAnchor(clip, canonicalWidth, canonicalHeight);

    renderTextClipOnCanvas(ctx, clip, localTime, canonicalWidth, canonicalHeight);

    setHitBox({
      cx: anchorX + state.x,
      cy: anchorY + state.y,
      w: Math.max(48, metrics.boxWidth * Math.max(0.4, state.scaleX)),
      h: Math.max(28, metrics.boxHeight * Math.max(0.4, state.scaleY)),
    });
  }, [clip, localTime, canonicalWidth, canonicalHeight, fontRevision]);

  const state = evaluateClipState(clip, localTime);

  return (
    <div
      className="absolute inset-0 pointer-events-none"
      style={{ zIndex }}
    >
      <canvas
        ref={canvasRef}
        style={{ width: `${canonicalWidth}px`, height: `${canonicalHeight}px` }}
        className="w-full h-full pointer-events-none block"
      />
      {/* Interactive selection & drag hitbox synchronized exactly to rendered anchor + transform */}
      <div
        data-clip-id={clip.id}
        style={{
          left: `${hitBox.cx}px`,
          top: `${hitBox.cy}px`,
          width: `${hitBox.w}px`,
          height: `${hitBox.h}px`,
          transform: `translate(-50%, -50%) rotate(${state.rotation}deg)`,
        }}
        className={`absolute pointer-events-auto cursor-pointer rounded transition-colors ${
          isSelected
            ? 'border border-blue-400 ring-2 ring-blue-500/50 bg-blue-500/5'
            : 'border border-transparent hover:border-amber-400/70'
        }`}
      />
    </div>
  );
}

