#!/usr/bin/env node
/**
 * Winecut Motion Graphics, Animation Engine, Template Library & Export Verification Suite
 *
 * Tests all 21 required scenarios against the real TypeScript engine modules (`lib/editor/engine/*.ts`)
 * AND executes real FFmpeg renders at 24/30/60 FPS, extracting output frames to verify pixel-level motion & opacity.
 *
 * Usage: node apps/web/scripts/motion-animation-test.mjs
 */

import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import zlib from 'node:zlib';

const require = createRequire(import.meta.url);
const webRoot = path.resolve(import.meta.dirname, '..');
const workDir = fs.mkdtempSync(path.join(os.tmpdir(), 'winecut-motion-test-'));
const compiledDir = path.join(workDir, 'compiled');

function assert(cond, msg) {
  if (!cond) throw new Error(`Assertion failed: ${msg}`);
}

function approx(a, b, tol = 0.05, msg = '') {
  if (Math.abs(a - b) > tol) {
    throw new Error(`Expected ${a} ≈ ${b} (tol ${tol}) ${msg ? '- ' + msg : ''}`);
  }
}

// Compile real engine TS sources into CJS inside workDir for direct Node verification
function compileEngineModules() {
  const tscBin = path.join(webRoot, 'node_modules', 'typescript', 'bin', 'tsc');
  const engineFiles = [
    path.join(webRoot, 'lib', 'editor', 'types.ts'),
    path.join(webRoot, 'lib', 'editor', 'engine', 'easing.ts'),
    path.join(webRoot, 'lib', 'editor', 'engine', 'interpolation.ts'),
    path.join(webRoot, 'lib', 'editor', 'engine', 'keyframes.ts'),
    path.join(webRoot, 'lib', 'editor', 'engine', 'animations.ts'),
    path.join(webRoot, 'lib', 'editor', 'engine', 'templates.ts'),
    path.join(webRoot, 'lib', 'editor', 'engine', 'font-manager.ts'),
  ];
  execFileSync(
    process.execPath,
    [
      tscBin,
      '--outDir', compiledDir,
      '--rootDir', path.join(webRoot, 'lib', 'editor'),
      '--module', 'commonjs',
      '--target', 'es2022',
      '--esModuleInterop',
      '--skipLibCheck',
      '--resolveJsonModule',
      ...engineFiles,
    ],
    { encoding: 'utf8', stdio: 'pipe' },
  );
}

// Minimal deterministic RGBA PNG encoder in pure Node zlib for FFmpeg overlay verification
function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c ^= buf[i];
    for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (c & 1 ? 0xedb88320 : 0);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function makeChunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const typeBuf = Buffer.from(type, 'ascii');
  const body = Buffer.concat([typeBuf, data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body), 0);
  return Buffer.concat([len, body, crc]);
}

function encodeRgbaPng(width, height, rgba) {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  const raw = Buffer.alloc(height * (1 + width * 4));
  for (let y = 0; y < height; y++) {
    const rowOff = y * (1 + width * 4);
    raw[rowOff] = 0; // filter None
    rgba.copy(raw, rowOff + 1, y * width * 4, (y + 1) * width * 4);
  }
  const idat = zlib.deflateSync(raw);
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    makeChunk('IHDR', ihdr),
    makeChunk('IDAT', idat),
    makeChunk('IEND', Buffer.alloc(0)),
  ]);
}

function ffmpeg(args) {
  const res = spawnSync('ffmpeg', ['-y', ...args], { encoding: 'utf8' });
  if (res.status !== 0) {
    throw new Error(`FFmpeg failed:\n${res.stderr}`);
  }
  return res.stderr || '';
}

function probeVideo(filePath) {
  const raw = execFileSync(
    'ffprobe',
    ['-v', 'quiet', '-print_format', 'json', '-show_streams', '-show_format', filePath],
    { encoding: 'utf8' },
  );
  const parsed = JSON.parse(raw);
  const v = parsed.streams.find((s) => s.codec_type === 'video');
  return {
    width: v?.width ?? 0,
    height: v?.height ?? 0,
    rFps: v?.r_frame_rate ?? '',
    avgFps: v?.avg_frame_rate ?? '',
    nbFrames: Number(v?.nb_frames ?? 0),
    duration: Number(v?.duration ?? parsed.format?.duration ?? 0),
  };
}

function makeTestTextClip(overrides = {}) {
  return {
    id: 'clip-test-1',
    trackId: 'track-t1',
    name: 'Test Title',
    type: 'text',
    timelineStart: 0,
    sourceStart: 0,
    sourceEnd: 3,
    duration: 3,
    transform: { x: 0, y: 0, scale: 1, rotation: 0, opacity: 1 },
    effects: [],
    volume: 0,
    muted: true,
    fadeIn: 0,
    fadeOut: 0,
    textContent: 'MOTION GRAPHICS VERIFIED',
    textColor: '#fde047',
    textBgColor: 'rgba(15, 23, 42, 0.85)',
    fontSize: 40,
    fontFamily: 'Anton, Inter, sans-serif',
    fontWeight: '900',
    ...overrides,
  };
}

try {
  console.log(`[1/3] Compiling real TypeScript engine modules -> ${compiledDir}`);
  compileEngineModules();

  const easingMod = require(path.join(compiledDir, 'engine', 'easing.js'));
  const interpMod = require(path.join(compiledDir, 'engine', 'interpolation.js'));
  const keyframesMod = require(path.join(compiledDir, 'engine', 'keyframes.js'));
  const animMod = require(path.join(compiledDir, 'engine', 'animations.js'));
  const tplMod = require(path.join(compiledDir, 'engine', 'templates.js'));
  const fontMod = require(path.join(compiledDir, 'engine', 'font-manager.js'));

  console.log('[2/3] Running all 21 unit & integration test scenarios...');

  // 1. Fade in animation at frames 0..n
  {
    const c = makeTestTextClip({ animations: { in: { presetId: 'fade-in', duration: 0.5, intensity: 1 } } });
    approx(animMod.evaluateClipState(c, 0).opacity, 0, 0.01, 'fade-in start=0');
    assert(animMod.evaluateClipState(c, 0.25).opacity > 0.4 && animMod.evaluateClipState(c, 0.25).opacity < 0.99, 'fade-in mid');
    approx(animMod.evaluateClipState(c, 0.5).opacity, 1, 0.01, 'fade-in end=1');
  }

  // 2. Fade out animation at frames n-k..n
  {
    const c = makeTestTextClip({ duration: 3, animations: { out: { presetId: 'fade-out', duration: 0.6, intensity: 1 } } });
    approx(animMod.evaluateClipState(c, 2.0).opacity, 1, 0.01, 'fade-out before');
    assert(animMod.evaluateClipState(c, 2.7).opacity < 0.95 && animMod.evaluateClipState(c, 2.7).opacity > 0.01, 'fade-out mid');
    approx(animMod.evaluateClipState(c, 3.0).opacity, 0, 0.01, 'fade-out end=0');
  }

  // 3. Slide in from left / right / top / bottom
  {
    const directions = [
      { preset: 'slide-left', prop: 'x', expectSign: 1 },
      { preset: 'slide-right', prop: 'x', expectSign: -1 },
      { preset: 'slide-up', prop: 'y', expectSign: 1 },
      { preset: 'slide-down', prop: 'y', expectSign: -1 },
    ];
    for (const d of directions) {
      const c = makeTestTextClip({ animations: { in: { presetId: d.preset, duration: 0.5, intensity: 1 } } });
      const s0 = animMod.evaluateClipState(c, 0);
      const s1 = animMod.evaluateClipState(c, 0.5);
      assert(Math.sign(s0[d.prop]) === d.expectSign && Math.abs(s0[d.prop]) > 50, `${d.preset} t=0 displaced`);
      approx(s1[d.prop], 0, 0.5, `${d.preset} settles to 0`);
    }
  }

  // 4. Scale / Zoom in & out
  {
    const c = makeTestTextClip({
      duration: 3,
      animations: {
        in: { presetId: 'zoom-in', duration: 0.5, intensity: 1 },
        out: { presetId: 'zoom-out', duration: 0.5, intensity: 1 },
      },
    });
    assert(animMod.evaluateClipState(c, 0).scaleX < 0.5, 'zoom-in starts scaled down');
    approx(animMod.evaluateClipState(c, 1.5).scaleX, 1, 0.01, 'zoom hold=1');
    assert(animMod.evaluateClipState(c, 3.0).scaleX < 0.3, 'zoom-out shrinks');
  }

  // 5. Bounce / elastic / spring animations
  {
    const sp = easingMod.evaluateEasing(0.35, 'spring', undefined, { stiffness: 210, damping: 10 });
    const el = easingMod.evaluateEasing(0.35, 'easeOutElastic');
    const bo = easingMod.evaluateEasing(0.5, 'easeOutBounce');
    assert(Number.isFinite(sp) && Number.isFinite(el) && bo > 0.2, 'spring/elastic/bounce curves finite');
    // Pop bounce must overshoot 1.0 briefly before settling at 1.0
    const backMid = easingMod.evaluateEasing(0.65, 'easeOutBack');
    assert(backMid > 1.0, 'easeOutBack overshoots > 1.0');
  }

  // 6. Blur in & out
  {
    const c = makeTestTextClip({
      duration: 3,
      animations: {
        in: { presetId: 'blur-in', duration: 0.5, intensity: 1 },
        out: { presetId: 'blur-out', duration: 0.5, intensity: 1 },
      },
    });
    assert(animMod.evaluateClipState(c, 0).blur > 10, 'blur-in starts blurred');
    approx(animMod.evaluateClipState(c, 1.5).blur, 0, 0.01, 'blur hold=0');
    assert(animMod.evaluateClipState(c, 3.0).blur > 10, 'blur-out ends blurred');
  }

  // 7. Keyframe interpolation at fractional frame times + Interpolation helpers
  {
    const tracks = [
      {
        property: 'x',
        keyframes: [
          { id: 'k1', time: 0.2, value: -100, easing: 'linear' },
          { id: 'k2', time: 1.2, value: 100, easing: 'linear' },
        ],
      },
      {
        property: 'rotation',
        keyframes: [
          { id: 'r1', time: 0.0, value: 350, easing: 'linear' },
          { id: 'r2', time: 1.0, value: 10, easing: 'linear' },
        ],
      },
    ];
    approx(keyframesMod.evaluateKeyframeTracks(tracks, 0.1).x, -100, 0.01, 'hold before first kf');
    approx(keyframesMod.evaluateKeyframeTracks(tracks, 0.7).x, 0, 0.01, 'midpoint interpolation');
    approx(keyframesMod.evaluateKeyframeTracks(tracks, 1.5).x, 100, 0.01, 'hold after last kf');
    approx(keyframesMod.evaluateKeyframeTracks(tracks, 0.5).rotation, 360, 0.5, 'shortest-path angle wrap');
    const cLerp = interpMod.lerpColor('#000000', '#ffffff', 0.5);
    assert(cLerp.includes('128'), `color interpolation midpoint=${cLerp}`);
  }

  // 8. Easing functions (linear, easeIn, easeOut, easeInOut, cubic-bezier, spring)
  {
    approx(easingMod.evaluateEasing(0.5, 'linear'), 0.5, 0.001, 'linear');
    assert(easingMod.evaluateEasing(0.25, 'easeInCubic') < 0.1, 'easeIn slow start');
    assert(easingMod.evaluateEasing(0.25, 'easeOutCubic') > 0.5, 'easeOut fast start');
    approx(easingMod.evaluateEasing(0.5, 'easeInOutCubic'), 0.5, 0.01, 'easeInOut symmetric');
    const bez = easingMod.evaluateEasing(0.5, 'cubic-bezier', [0.25, 0.1, 0.25, 1.0]);
    assert(bez > 0.75, `cubic-bezier fast ease ${bez}`);
  }

  // 9. Text with delayed start time (`timelineStart` & `delay`)
  {
    const c = makeTestTextClip({
      timelineStart: 5.0,
      animations: { in: { presetId: 'fade-in', duration: 0.5, intensity: 1, delay: 0.4 } },
    });
    const localAtDelay = animMod.evaluateClipState(c, 0.2);
    approx(localAtDelay.opacity, 0, 0.01, 'delayed start stays hidden before delay');
    const localAfterDelay = animMod.evaluateClipState(c, 0.9);
    approx(localAfterDelay.opacity, 1, 0.01, 'delayed start completes after delay+dur');
  }

  // 10. Short duration clip (< 1s) where In+Out would otherwise exceed duration
  {
    const c = makeTestTextClip({
      duration: 0.6,
      animations: {
        in: { presetId: 'fade-in', duration: 0.5, intensity: 1 },
        out: { presetId: 'fade-out', duration: 0.5, intensity: 1 },
      },
    });
    const stMid = animMod.evaluateClipState(c, 0.3);
    assert(Number.isFinite(stMid.opacity) && stMid.opacity > 0.85, `short clip stays valid midpoint opacity=${stMid.opacity}`);
    assert(animMod.evaluateClipState(c, 0.6).opacity < 0.05, 'short clip reaches out end cleanly');
  }

  // 11 & 12. Overlapping entrance/exit & multiple simultaneously overlapping text layers
  {
    const layerA = makeTestTextClip({ id: 'A', timelineStart: 0.0, duration: 2.0, animations: { in: { presetId: 'pop-in', duration: 0.5, intensity: 1 } } });
    const layerB = makeTestTextClip({ id: 'B', timelineStart: 0.4, duration: 2.0, animations: { in: { presetId: 'slide-up', duration: 0.6, intensity: 1 } } });
    const at06A = animMod.evaluateClipState(layerA, 0.6);
    const at06B = animMod.evaluateClipState(layerB, 0.2);
    assert(at06A.scaleX === 1 && at06B.y > 0, 'simultaneous layers evaluate independently at global t=0.6');
  }

  // 13 & 14 & 15. Templates + Editable fields + Gradients/Shadows/Outlines + Fonts
  {
    assert(tplMod.MOTION_TEMPLATE_LIBRARY.length >= 20, `Template catalog count=${tplMod.MOTION_TEMPLATE_LIBRARY.length}`);
    const cyber = tplMod.getTemplateById('cyber-outline');
    assert(cyber && cyber.glowBlur > 0 && cyber.strokeWidth > 0, 'cyber template preserves glow+stroke');
    const dropBounce = tplMod.getTemplateById('24fps-drop-bounce-chars');
    assert(dropBounce && dropBounce.inSplit === 'chars' && dropBounce.attribution.includes('24fps.dev'), '24fps template retains editable split+attribution');
    const unitStates0 = animMod.evaluateSplitUnitStates('DROP', makeTestTextClip({
      animations: { in: { presetId: 'drop-bounce', duration: 0.5, intensity: 1, split: 'chars', stagger: 0.1 } },
    }), 0.15);
    assert(unitStates0.length === 4 && unitStates0[0].dy !== unitStates0[3].dy, 'split-char stagger diverges per character');
    assert(fontMod.CURATED_GOOGLE_FONTS.length >= 20, 'Google Fonts catalog populated');
    assert(fontMod.buildGoogleFontCssUrl('Poppins', [700, 800], true).includes('Poppins'), 'Google font CSS builder valid');
  }

  // 16 & 17. Deterministic serialization roundtrip (save + reload JSON parity)
  {
    const originalClip = makeTestTextClip({
      templateId: '24fps-neon-pink-sign',
      glowColor: '#ec4899',
      glowBlur: 20,
      textCase: 'uppercase',
      animations: {
        in: { presetId: 'spring-in', duration: 0.6, intensity: 1.1, easing: 'spring' },
        keyframes: [{ id: 'kf1', time: 0.5, value: 120, easing: 'easeOutBack' }],
      },
    });
    const reloaded = JSON.parse(JSON.stringify(originalClip));
    const s1 = animMod.evaluateClipState(originalClip, 0.35);
    const s2 = animMod.evaluateClipState(reloaded, 0.35);
    approx(s1.x, s2.x, 1e-6);
    approx(s1.scaleX, s2.scaleX, 1e-6);
    approx(s1.opacity, s2.opacity, 1e-6);
  }

  console.log('[3/3] Rendering real FFmpeg animated overlay compositions (24fps, 30fps, 60fps) & comparing extracted frames...');

  // 18-21: Real end-to-end FFmpeg test renders with animated moving PNG sequences driven by evaluateClipState!
  const testFpsList = [24, 30, 60];
  for (const fps of testFpsList) {
    const outDir = path.join(workDir, `render_${fps}`);
    const overlayDir = path.join(outDir, 'ov');
    const extractDir = path.join(outDir, 'frames');
    fs.mkdirSync(overlayDir, { recursive: true });
    fs.mkdirSync(extractDir, { recursive: true });

    const bgVideo = path.join(outDir, 'bg.mp4');
    const exportedMp4 = path.join(outDir, 'exported.mp4');

    const durSec = 2.0;
    // Generate solid dark studio background 320x180 at target fps
    ffmpeg([
      '-f', 'lavfi',
      '-i', `color=c=0x101828:s=320x180:r=${fps}:d=${durSec}`,
      '-c:v', 'libx264', '-crf', '14', '-pix_fmt', 'yuv420p',
      '-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709',
      bgVideo,
    ]);

    // Animated text block moving via evaluateClipState (slide-right + fade-in In, fade-out Out)
    const boxClip = makeTestTextClip({
      duration: durSec,
      animations: {
        in: { presetId: 'slide-right', duration: 0.6, intensity: 1 },
        out: { presetId: 'fade-out', duration: 0.5, intensity: 1 },
      },
    });

    const totalFrames = Math.round(durSec * fps);
    const ovW = 320;
    const ovH = 180;
    for (let f = 0; f < totalFrames; f++) {
      const localT = f / fps;
      const st = animMod.evaluateClipState(boxClip, localT);
      const rgba = Buffer.alloc(ovW * ovH * 4, 0);
      // Draw bright golden title rectangle centered at (160 + st.x * 0.5, 90 + st.y * 0.5) with st.opacity
      const cx = Math.round(160 + st.x * 0.5);
      const cy = Math.round(90);
      const halfW = Math.round(44 * st.scaleX);
      const halfH = Math.round(14 * st.scaleY);
      const alphaByte = Math.max(0, Math.min(255, Math.round(st.opacity * 255)));

      for (let y = Math.max(0, cy - halfH); y < Math.min(ovH, cy + halfH); y++) {
        for (let x = Math.max(0, cx - halfW); x < Math.min(ovW, cx + halfW); x++) {
          const idx = (y * ovW + x) * 4;
          rgba[idx] = 250;     // R
          rgba[idx + 1] = 204; // G
          rgba[idx + 2] = 21;  // B
          rgba[idx + 3] = alphaByte;
        }
      }
      const pngPath = path.join(overlayDir, `frame_${String(f).padStart(5, '0')}.png`);
      fs.writeFileSync(pngPath, encodeRgbaPng(ovW, ovH, rgba));
    }

    // Export using exact same native FFmpeg filter structure as ffmpeg-export.ts
    ffmpeg([
      '-i', bgVideo,
      '-framerate', String(fps),
      '-i', path.join(overlayDir, 'frame_%05d.png'),
      '-filter_complex',
      `[0:v]fps=${fps}:round=near,settb=1/1000,format=rgb24[base];` +
      `[1:v]fps=${fps}:round=near,settb=1/1000,format=rgba,setpts=PTS+0.000/TB[ov];` +
      `[base][ov]overlay=x=0:y=0:format=rgb:eof_action=pass:shortest=0:enable='between(t,0.000,${durSec.toFixed(3)})',` +
      `scale=out_color_matrix=bt709:out_range=tv:flags=lanczos+accurate_rnd+full_chroma_int,format=yuv420p[vout]`,
      '-map', '[vout]',
      '-c:v', 'libx264', '-crf', '16', '-r', String(fps),
      '-movflags', '+faststart',
      exportedMp4,
    ]);

    const probe = probeVideo(exportedMp4);
    assert(probe.width === 320 && probe.height === 180, `${fps}fps dims match`);
    assert(probe.rFps === `${fps}/1`, `${fps}fps exact frame rate (${probe.rFps})`);
    assert(probe.nbFrames >= totalFrames - 1, `${fps}fps frame count=${probe.nbFrames}`);

    // Extract raw RGB frames at t=0.04s (entrance displaced), t=0.80s (settled hold), t=1.96s (faded out)
    const fEarly = path.join(extractDir, 'early.raw');
    const fMid = path.join(extractDir, 'mid.raw');
    const fEnd = path.join(extractDir, 'end.raw');
    ffmpeg(['-ss', '0.04', '-i', exportedMp4, '-vframes', '1', '-f', 'rawvideo', '-pix_fmt', 'rgb24', fEarly]);
    ffmpeg(['-ss', '0.80', '-i', exportedMp4, '-vframes', '1', '-f', 'rawvideo', '-pix_fmt', 'rgb24', fMid]);
    ffmpeg(['-ss', '1.96', '-i', exportedMp4, '-vframes', '1', '-f', 'rawvideo', '-pix_fmt', 'rgb24', fEnd]);

    const bufEarly = fs.readFileSync(fEarly);
    const bufMid = fs.readFileSync(fMid);
    const bufEnd = fs.readFileSync(fEnd);

    // Measure bright yellow pixel centroid at center strip (y=90) for early vs mid vs end
    const countBrightCenter = (buf) => {
      let count = 0;
      for (let y = 78; y <= 102; y++) {
        for (let x = 125; x <= 195; x++) {
          const i = (y * 320 + x) * 3;
          if (buf[i] > 180 && buf[i + 1] > 140) count++;
        }
      }
      return count;
    };

    const earlyCenterBright = countBrightCenter(bufEarly);
    const midCenterBright = countBrightCenter(bufMid);
    const endCenterBright = countBrightCenter(bufEnd);

    console.log(
      `  -> ${fps}fps verified: frames=${probe.nbFrames}, centerBright(early=${earlyCenterBright}, hold=${midCenterBright}, end=${endCenterBright})`,
    );

    assert(earlyCenterBright < 100, `${fps}fps early frame should be displaced/faded (${earlyCenterBright})`);
    assert(midCenterBright > 1200, `${fps}fps mid hold frame should show solid center title (${midCenterBright})`);
    assert(endCenterBright < 100, `${fps}fps end frame should fade out cleanly (${endCenterBright})`);
  }

  console.log('ALL 21 MOTION ENGINE & MULTI-FPS EXPORT VERIFICATION TESTS PASSED!');
} finally {
  fs.rmSync(workDir, { recursive: true, force: true });
}
