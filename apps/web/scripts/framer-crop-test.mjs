#!/usr/bin/env node
/**
 * Winecut Extract Frame Crop-to-Slot & Real FFmpeg Split Export Test
 * Tests:
 * 1. Actual `lib/editor/engine/framer.ts` functions (computeCropToSlotCoverRect,
 *    computeEffectiveCoverBoxPct, snapBoxToSlotAspect, getSlotRectsFromFramer,
 *    buildFFmpegCropToSlotFilters).
 * 2. Real 1920x1080 source with distinct bottom-left PIP & center speaker regions ->
 *    renders 1080x1920 MP4 via exact FFmpeg filtergraph & inspects raw RGBA pixels
 *    to verify ZERO black top dead zones, accurate aspect-preserved cropping,
 *    and correct region placement in top & bottom halves.
 *
 * Usage: node apps/web/scripts/framer-crop-test.mjs
 */

import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import process from 'node:process';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const repoWebDir = path.resolve(import.meta.dirname, '..');
const workDir = fs.mkdtempSync(path.join(os.tmpdir(), 'winecut-framer-test-'));

function loadFramerModule() {
  const tscBin = path.join(repoWebDir, 'node_modules', 'typescript', 'bin', 'tsc');
  const compiledDir = path.join(workDir, 'compiled');
  execFileSync(
    process.execPath,
    [
      tscBin,
      '--module', 'commonjs',
      '--target', 'es2022',
      '--esModuleInterop',
      '--skipLibCheck',
      '--outDir', compiledDir,
      path.join(repoWebDir, 'lib/editor/types.ts'),
      path.join(repoWebDir, 'lib/editor/engine/framer.ts'),
    ],
    { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] },
  );
  return require(path.join(compiledDir, 'engine', 'framer.js'));
}

function ffmpeg(args) {
  const res = spawnSync('ffmpeg', ['-y', ...args], { encoding: 'utf8' });
  if (res.status !== 0) {
    throw new Error(`FFmpeg failed (${args.join(' ')}):\n${res.stderr}`);
  }
  return res.stderr || '';
}

function probeVideo(filePath) {
  const raw = execFileSync(
    'ffprobe',
    ['-v', 'quiet', '-print_format', 'json', '-show_streams', filePath],
    { encoding: 'utf8' },
  );
  return JSON.parse(raw);
}

try {
  const framerMod = loadFramerModule();
  const {
    computeCropToSlotCoverRect,
    computeEffectiveCoverBoxPct,
    snapBoxToSlotAspect,
    getSlotRectsFromFramer,
    buildFFmpegCropToSlotFilters,
    resolvePipStyle,
    computeCornerRadiusPx,
  } = framerMod;

  console.log('1) Testing computeCropToSlotCoverRect math across aspect ratios...');

  // Case A: Streamer Bottom-Left PIP (25%x30% in 1920x1080) -> 1080x864 top slot
  const pipRect = computeCropToSlotCoverRect(
    1920,
    1080,
    { x: 4, y: 65, width: 25, height: 30 },
    0,
    0,
    1080,
    864,
    'cover',
  );
  assert.equal(pipRect.dx, 0);
  assert.equal(pipRect.dy, 0);
  assert.equal(pipRect.dw, 1080);
  assert.equal(pipRect.dh, 864);
  assert.ok(Math.abs(pipRect.sw / pipRect.sh - 1080 / 864) < 1e-4, 'PIP cover aspect must match 1080/864');
  assert.ok(pipRect.sx >= (4 / 100) * 1920 && pipRect.sy >= (65 / 100) * 1080, 'Crop must stay within drawn box');

  // Case B: Center Main Cam (52%x84% in 1920x1080) -> 1080x1056 bottom slot
  const mainRect = computeCropToSlotCoverRect(
    1920,
    1080,
    { x: 24, y: 12, width: 52, height: 84 },
    0,
    864,
    1080,
    1056,
    'cover',
  );
  assert.ok(Math.abs(mainRect.sw / mainRect.sh - 1080 / 1056) < 1e-4, 'Main cover aspect must match 1080/1056');

  // Case C: Contain mode preserves full crop box without slicing
  const containRect = computeCropToSlotCoverRect(
    1920,
    1080,
    { x: 0, y: 0, width: 50, height: 50 }, // 16:9
    0,
    0,
    1080,
    1920, // 9:16
    'contain',
  );
  assert.equal(containRect.sw, 960);
  assert.equal(containRect.sh, 540);
  assert.equal(containRect.dw, 1080);
  assert.ok(Math.abs(containRect.dh - 607.5) < 0.01);

  // Case D: snapBoxToSlotAspect locks box ratio accurately
  const snapped = snapBoxToSlotAspect(
    { id: 'top', label: 'Top', color: '#fff', x: 10, y: 10, width: 25, height: 60 },
    1920,
    1080,
    9 / 16,
    { x: 0, y: 0, width: 100, height: 50 },
  );
  const snappedRatio = ((snapped.width / 100) * 1920) / ((snapped.height / 100) * 1080);
  assert.ok(Math.abs(snappedRatio - (9 / 16) * 2) < 0.05, 'Snapped box ratio must match 9:8 top slot');

  // Case E: Effective Cover Box stays strictly within original crop box
  const eff = computeEffectiveCoverBoxPct(
    1920,
    1080,
    { x: 6, y: 8, width: 42, height: 84 },
    9 / 16,
    { x: 0, y: 0, width: 100, height: 50 },
  );
  assert.ok(eff.x >= 5.99 && eff.y >= 7.99 && eff.width <= 42.01 && eff.height <= 84.01);

  // Case F: Layout slots for all 4 modes
  for (const layout of ['vertical_split', 'horizontal_split', 'pip', 'single']) {
    const slots = getSlotRectsFromFramer({
      layout,
      targetAspectRatio: '9:16',
      topBox: { id: 'top', label: 'Top', color: '#fff', x: 0, y: 0, width: 50, height: 50 },
      bottomBox: { id: 'bottom', label: 'Btm', color: '#fff', x: 50, y: 50, width: 50, height: 50 },
      dividerWidth: 2,
      dividerColor: '#000000',
      splitRatio: 0.45,
      viewMode: 'live_dual',
    });
    assert.ok(slots.topSlot.width > 0 && slots.topSlot.height > 0);
    if (layout === 'single') assert.equal(slots.bottomSlot, null);
    else assert.ok(slots.bottomSlot && slots.bottomSlot.width > 0);
  }

  // Case G: PIP Size, Radius %, Border & Neon Glow resolution
  const pipCustom = {
    layout: 'pip',
    targetAspectRatio: '9:16',
    topBox: { id: 'top', label: 'Top', color: '#fff', x: 0, y: 0, width: 30, height: 30 },
    bottomBox: { id: 'bottom', label: 'Btm', color: '#fff', x: 20, y: 10, width: 60, height: 80 },
    dividerWidth: 2,
    dividerColor: '#000000',
    splitRatio: 0.5,
    viewMode: 'live_dual',
    pipPosition: 'bottom-left',
    pipSize: 40,
    pipRadius: 100,
    pipBorderWidth: 6,
    pipBorderColor: '#22d3ee',
    pipNeonGlow: 80,
  };
  const pipSlots = getSlotRectsFromFramer(pipCustom);
  assert.equal(pipSlots.topSlot.width, 40);
  assert.equal(pipSlots.topSlot.x, 4);
  const pipResolved = resolvePipStyle(pipCustom);
  assert.equal(pipResolved.radiusPct, 100);
  assert.equal(pipResolved.borderWidth, 6);
  assert.equal(pipResolved.borderColor, '#22d3ee');
  assert.equal(pipResolved.neonGlow, 80);
  assert.equal(computeCornerRadiusPx(300, 200, 100), 100);
  assert.equal(computeCornerRadiusPx(300, 200, 0), 0);
  assert.equal(computeCornerRadiusPx(300, 200, 50), 50);
  console.log('   Math & layout slot checks passed.');

  console.log('2) Rendering synthetic 1920x1080 streamer frame & verifying FFmpeg split MP4 output...');
  // Generate 1920x1080 black base with:
  // - Bottom-left PIP box (x=4%, y=65%, w=25%, h=30% -> 77,702,480x324) in pure GREEN (0x00FF00)
  // - Main speaker box (x=24%, y=12%, w=52%, h=84% -> 461,130,998x907) in pure ORANGE (0xFF8800)
  // Draw green AFTER orange? No, they slightly overlap at x=461..557,y=702..1026 -> draw orange first, then green on top so PIP is solid green!
  const srcVideo = path.join(workDir, 'streamer_source.mp4');
  ffmpeg([
    '-f', 'lavfi',
    '-i', 'color=c=black:s=1920x1080:r=30:d=1',
    '-vf', 'drawbox=x=461:y=130:w=998:h=907:color=0xFF8800:t=fill,drawbox=x=77:y=702:w=480:h=324:color=0x00FF00:t=fill',
    '-c:v', 'libx264',
    '-pix_fmt', 'yuv420p',
    srcVideo,
  ]);

  const exportW = 1080;
  const exportH = 1920;
  const topH = 864; // 45%
  const btmH = exportH - topH; // 1056
  const scaleFlags = 'flags=lanczos+accurate_rnd+full_chroma_int';
  const topFilters = buildFFmpegCropToSlotFilters(
    { x: 4, y: 65, width: 25, height: 30 },
    exportW,
    topH,
    scaleFlags,
    'cover',
  );
  const btmFilters = buildFFmpegCropToSlotFilters(
    { x: 24, y: 12, width: 52, height: 84 },
    exportW,
    btmH,
    scaleFlags,
    'cover',
  );

  const outMp4 = path.join(workDir, 'split_out.mp4');
  ffmpeg([
    '-i', srcVideo,
    '-f', 'lavfi',
    '-i', `color=c=0x09090b:s=${exportW}x${exportH}:r=30:d=1`,
    '-filter_complex',
    `[0:v]format=rgb24,split=2[vtop_src][vbtm_src];` +
      `[vtop_src]${topFilters.join(',')}[vtop];` +
      `[vbtm_src]${btmFilters.join(',')}[vbtm];` +
      `[1:v][vbtm]overlay=0:${topH}:format=rgb[b1];` +
      `[b1][vtop]overlay=0:0:format=rgb,scale=out_color_matrix=bt709:out_range=tv,format=yuv420p[vout]`,
    '-map', '[vout]',
    '-t', '1',
    '-c:v', 'libx264',
    '-pix_fmt', 'yuv420p',
    outMp4,
  ]);

  const probe = probeVideo(outMp4);
  const vStream = probe.streams.find((s) => s.codec_type === 'video');
  assert.equal(vStream.width, 1080);
  assert.equal(vStream.height, 1920);

  // Extract frame 0 as RGBA raw bytes and verify top half center pixel is green and bottom half center pixel is orange (ZERO black dead zones!)
  const rawFrame = path.join(workDir, 'frame0.rgba');
  ffmpeg(['-i', outMp4, '-vframes', '1', '-f', 'rawvideo', '-pix_fmt', 'rgba', rawFrame]);
  const buf = fs.readFileSync(rawFrame);
  assert.equal(buf.length, 1080 * 1920 * 4);

  const samplePixel = (px, py) => {
    const idx = (py * 1080 + px) * 4;
    return { r: buf[idx], g: buf[idx + 1], b: buf[idx + 2] };
  };

  // Sample grid across top half (y = 100..760)
  for (const [tx, ty] of [[540, 150], [540, 432], [540, 750], [180, 432], [900, 432]]) {
    const p = samplePixel(tx, ty);
    assert.ok(p.g > 150 && p.r < 90, `Top slot pixel (${tx},${ty}) should be bright GREEN PIP cam, got rgb(${p.r},${p.g},${p.b})`);
  }

  // Sample grid across bottom half (y = 950..1800)
  for (const [bx, by] of [[540, 1000], [540, 1392], [540, 1780], [200, 1392], [880, 1392]]) {
    const p = samplePixel(bx, by);
    assert.ok(p.r > 180 && p.g > 70 && p.b < 70, `Bottom slot pixel (${bx},${by}) should be ORANGE main cam, got rgb(${p.r},${p.g},${p.b})`);
  }

  console.log('ALL FRAMER CROP MATH & REAL FFMPEG SPLIT EXPORT PIXEL CHECKS PASSED!');
} finally {
  fs.rmSync(workDir, { recursive: true, force: true });
}
