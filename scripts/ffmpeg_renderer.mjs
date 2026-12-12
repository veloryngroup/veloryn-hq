/**
 * Veloryn Group - Stage G4.3 Portable Zero-Cost Tier-1 FFmpeg & ffprobe Render Engine
 *
 * Security & Portability Invariants:
 * - Strictly executes ffmpeg and ffprobe using execFileSync with argument arrays and `shell: false`.
 * - Zero untrusted command interpolation.
 * - Produces 1080x1920 vertical H.264/AAC MP4 (24-30 fps) with pan/zoom motion, audio, and safe-area captions.
 * - Validates output via ffprobe and computes SHA-256 digest.
 */

import { execFileSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { sanitizeRenderCaptionText } from '../dist/apps/api/src/media_engine.js';
import {
  assertSafeFilename,
  initRenderWorkspace,
  resolveWorkspacePath,
  validateLocalImageAsset,
} from './render_assets.mjs';
import { inspectWavFile } from './tts_engine.mjs';

/**
 * Resolves ffmpeg or ffprobe executable portably across Linux/CI, macOS, and Windows.
 */
export function resolveMediaBinary(binaryName) {
  const envVar = binaryName === 'ffmpeg' ? process.env.FFMPEG_PATH : process.env.FFPROBE_PATH;
  if (envVar && fs.existsSync(envVar)) {
    return envVar;
  }

  // Check if available directly on PATH
  try {
    execFileSync(binaryName, ['-version'], { stdio: 'ignore', shell: false });
    return binaryName;
  } catch {
    // Fallback check for Windows WinGet Gyan.FFmpeg package location
    if (process.platform === 'win32' && process.env.LOCALAPPDATA) {
      const wingetDir = path.join(process.env.LOCALAPPDATA, 'Microsoft', 'WinGet', 'Packages');
      if (fs.existsSync(wingetDir)) {
        const entries = fs.readdirSync(wingetDir).filter((e) => e.startsWith('Gyan.FFmpeg'));
        for (const entry of entries) {
          const pkgRoot = path.join(wingetDir, entry);
          const subdirs = fs.readdirSync(pkgRoot);
          for (const sub of subdirs) {
            const candidate = path.join(pkgRoot, sub, 'bin', `${binaryName}.exe`);
            if (fs.existsSync(candidate)) return candidate;
          }
        }
      }
    }
  }
  return binaryName;
}

/**
 * Runs ffprobe safely with `shell: false` and argument array, returning normalized technical metadata.
 */
export function probeMediaWithFfprobe(filePath, ffprobeBin = resolveMediaBinary('ffprobe')) {
  if (!fs.existsSync(filePath)) {
    throw new Error(`FFPROBE_FILE_NOT_FOUND: ${filePath}`);
  }
  const stdout = execFileSync(
    ffprobeBin,
    ['-v', 'quiet', '-print_format', 'json', '-show_format', '-show_streams', filePath],
    { encoding: 'utf8', shell: false }
  );

  const parsed = JSON.parse(stdout || '{}');
  const streams = Array.isArray(parsed.streams) ? parsed.streams : [];
  const videoStream = streams.find((s) => s.codec_type === 'video');
  const audioStream = streams.find((s) => s.codec_type === 'audio');

  if (!videoStream) {
    throw new Error('FFPROBE_NO_VIDEO_STREAM: Rendered artifact has no video stream.');
  }

  let fps = 0;
  if (typeof videoStream.r_frame_rate === 'string' && videoStream.r_frame_rate.includes('/')) {
    const [numStr, denStr] = videoStream.r_frame_rate.split('/');
    const num = Number(numStr);
    const den = Number(denStr);
    if (den > 0 && Number.isFinite(num)) {
      fps = Math.round((num / den) * 100) / 100;
    }
  }

  const durationSec = Number(parsed.format?.duration || videoStream.duration || 0);
  const durationMs = Math.round(durationSec * 1000);

  return {
    codecVideo: String(videoStream.codec_name || ''),
    codecAudio: String(audioStream?.codec_name || ''),
    widthPx: Number(videoStream.width || 0),
    heightPx: Number(videoStream.height || 0),
    fps,
    durationMs,
    captionPlacementMode: 'renderer_safe_area_generated',
    structuralValidationPassed:
      String(videoStream.codec_name || '').toLowerCase() === 'h264' &&
      String(audioStream?.codec_name || '').toLowerCase() === 'aac' &&
      Number(videoStream.width || 0) === 1080 &&
      Number(videoStream.height || 0) === 1920 &&
      fps >= 24 &&
      fps <= 30 &&
      durationMs > 0,
    visualQaStatus: 'pending_human_visual_review',
    captionsVerified: false,
  };
}

/**
 * Resolves a portable TrueType font file across Linux/CI, macOS, and Windows
 * so FFmpeg drawtext never fails on missing Fontconfig.
 */
function resolveSystemFontFile() {
  const candidates = [
    '/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf',
    '/usr/share/fonts/truetype/liberation/LiberationSans-Regular.ttf',
    '/System/Library/Fonts/Supplemental/Arial.ttf',
    '/Windows/Fonts/arial.ttf',
    '/Windows/Fonts/segoeui.ttf',
  ];
  for (const c of candidates) {
    if (fs.existsSync(c)) return c;
  }
  return null;
}

/**
 * Portable Tier-1 Zero-Cost FFmpeg Render Adapter implementing MediaRenderAdapter contract.
 */
export class FfmpegTier1RenderAdapter {
  constructor(options = {}) {
    this.rendererId = 'ffmpeg_tier1_zero_cost';
    this.isZeroCost = true;
    this.ffmpegBin = options.ffmpegBin || resolveMediaBinary('ffmpeg');
    this.ffprobeBin = options.ffprobeBin || resolveMediaBinary('ffprobe');
    this.workDir = options.workDir || path.join(process.cwd(), 'artifacts_media');
  }

  /**
   * Renders a playable 1080x1920 vertical H.264/AAC MP4 (24 fps) using shell-safe argument arrays.
   */
  async renderVerticalMaster({
    contentId,
    durationSec = 6,
    stillImagePath = null,
    audioInputPath = null,
    captions = [],
    outputFilename = null,
  }) {
    fs.mkdirSync(this.workDir, { recursive: true });
    const safeId = String(contentId).replace(/[^a-zA-Z0-9_-]/g, '_');
    const outFile = path.join(this.workDir, outputFilename || `${safeId}_1080x1920.mp4`);
    const generatedStill = path.join(this.workDir, `${safeId}_base.png`);

    // 1. Validate & sanitize all captions (fail closed on injection attempts)
    const safeCaptions = [];
    for (const cap of captions) {
      const check = sanitizeRenderCaptionText(String(cap.text || ''));
      if (!check.safe) {
        throw new Error(check.reason || 'UNSAFE_RENDER_INPUT');
      }
      safeCaptions.push({
        startSec: Number(cap.startSec || 0),
        endSec: Number(cap.endSec || durationSec),
        text: check.sanitized,
      });
    }

    // 2. Prepare approved/original still image (or generate clean-room vertical slate PNG)
    let inputImage = stillImagePath;
    if (!inputImage) {
      execFileSync(
        this.ffmpegBin,
        [
          '-y',
          '-f', 'lavfi',
          '-i', 'color=c=#0F172A:s=1080x1920:d=1',
          '-vf', 'drawbox=x=80:y=160:w=920:h=1600:color=#1E293B@0.9:t=fill,drawbox=x=120:y=220:w=840:h=8:color=#38BDF8@0.9:t=fill',
          '-frames:v', '1',
          generatedStill,
        ],
        { stdio: 'pipe', shell: false }
      );
      inputImage = generatedStill;
    } else if (!fs.existsSync(inputImage)) {
      throw new Error(`MALFORMED_INPUT_ASSET: Still image not found at ${inputImage}`);
    }

    // 3. Build shell-safe filter_complex for Tier-1 pan/zoom motion + safe-area caption bar
    const totalFrames = Math.max(24, Math.round(durationSec * 24));
    // Safe-area caption overlay band (y=1380..1520 inside 1080x1920 vertical frame)
    const videoFilterParts = [
      `zoompan=z='min(zoom+0.0012,1.12)':x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)':d=${totalFrames}:s=1080x1920:fps=24`,
      `drawbox=x=72:y=1380:w=936:h=140:color=#0B1120@0.78:t=fill`,
    ];

    if (safeCaptions.length > 0) {
      const fontFile = resolveSystemFontFile();
      const fontClause = fontFile ? `fontfile='${fontFile}':` : '';
      // Render safe sanitized caption text in the safe-area band (using single-quoted safe ASCII)
      for (const cap of safeCaptions) {
        const escapedText = cap.text.replace(/[':]/g, ' ').trim();
        videoFilterParts.push(
          `drawtext=${fontClause}text='${escapedText}':fontcolor=#F8FAFC:fontsize=34:x=(w-text_w)/2:y=1432:enable='between(t,${cap.startSec},${cap.endSec})'`
        );
      }
    }

    const args = [
      '-y',
      '-loop', '1',
      '-i', inputImage,
    ];

    if (audioInputPath) {
      if (!fs.existsSync(audioInputPath)) {
        throw new Error(`MALFORMED_INPUT_ASSET: Audio track not found at ${audioInputPath}`);
      }
      args.push('-i', audioInputPath);
    } else {
      // Zero-cost clean-room ambient audio stream
      args.push('-f', 'lavfi', '-i', `sine=frequency=220:sample_rate=44100:duration=${durationSec}`);
    }

    args.push(
      '-vf', videoFilterParts.join(','),
      '-t', String(durationSec),
      '-c:v', 'libx264',
      '-pix_fmt', 'yuv420p',
      '-r', '24',
      '-c:a', 'aac',
      '-b:a', '128k',
      '-shortest',
      '-movflags', '+faststart',
      outFile
    );

    // 4. Execute FFmpeg strictly with shell: false
    execFileSync(this.ffmpegBin, args, { stdio: 'pipe', shell: false });

    // 5. Probe generated MP4 with ffprobe (shell: false)
    const technicalMetadata = probeMediaWithFfprobe(outFile, this.ffprobeBin);

    // 6. Compute SHA-256 digest and byte size
    const fileBytes = fs.readFileSync(outFile);
    const sha256Digest = crypto.createHash('sha256').update(fileBytes).digest('hex');

    return {
      success: true,
      outputPath: outFile,
      masterAsset: {
        storageBackend: 'local_ci_artifact',
        storageRef: `ci-artifact://${path.basename(outFile)}`,
        sha256Digest,
        byteSize: fileBytes.byteLength,
        mimeType: 'video/mp4',
      },
      technicalMetadata,
    };
  }
}

export const ALLOWED_TRANSITIONS = {
  fade: 'fade',
  dissolve: 'dissolve',
  'slide-left': 'slideleft',
  'slide-right': 'slideright',
};

const MOTION_FILTERS = {
  'zoom-in': (frames) =>
    `scale=1280:2276:force_original_aspect_ratio=increase,crop=1280:2276,zoompan=z='min(zoom+0.0011,1.10)':x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)':d=${frames}:s=1080x1920:fps=24`,
  'zoom-out': (frames) =>
    `scale=1280:2276:force_original_aspect_ratio=increase,crop=1280:2276,zoompan=z='if(eq(on,1),1.10,max(1.0,zoom-0.0010))':x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)':d=${frames}:s=1080x1920:fps=24`,
  'pan-left': (frames) =>
    `scale=1280:2276:force_original_aspect_ratio=increase,crop=1280:2276,zoompan=z='1.08':x='max(0,(iw-iw/zoom)*(1-on/${frames}))':y='ih/2-(ih/zoom/2)':d=${frames}:s=1080x1920:fps=24`,
  'pan-right': (frames) =>
    `scale=1280:2276:force_original_aspect_ratio=increase,crop=1280:2276,zoompan=z='1.08':x='min(iw-iw/zoom,(iw-iw/zoom)*(on/${frames}))':y='ih/2-(ih/zoom/2)':d=${frames}:s=1080x1920:fps=24`,
};

function formatAssTime(sec) {
  const s = Math.max(0, Number(sec) || 0);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const rem = s % 60;
  return `${h}:${String(m).padStart(2, '0')}:${rem.toFixed(2).padStart(5, '0')}`;
}

function wrapCaptionAss(text, maxChars = 30) {
  const words = String(text || '').trim().split(/\s+/).filter(Boolean);
  const lines = [];
  let cur = '';
  for (const w of words) {
    if (!cur) cur = w;
    else if (cur.length + 1 + w.length <= maxChars) cur += ` ${w}`;
    else {
      lines.push(cur);
      cur = w;
    }
  }
  if (cur) lines.push(cur);
  return lines.slice(0, 3).join('\\N');
}

export function buildCanonicalTimeline(scenes, xfadeDur = 0.35) {
  const entries = [];
  let cursor = 0;
  for (let i = 0; i < scenes.length; i++) {
    const sc = scenes[i];
    const dur = Number(sc.durationSec || 0);
    const wavDur = Number(sc.wavInfo?.durationSec ?? sc.narrationDurationSec ?? Math.max(0.5, dur - 0.55));
    const sceneStartSec = i === 0 ? 0 : Math.round((cursor - xfadeDur) * 1000) / 1000;
    const sceneEndSec = Math.round((sceneStartSec + dur) * 1000) / 1000;
    const transitionInSec = i === 0 ? 0 : xfadeDur;
    const transitionOutSec = i === scenes.length - 1 ? 0 : xfadeDur;
    const narrationStartSec = Math.round((i === 0 ? 0.15 : sceneStartSec + xfadeDur) * 1000) / 1000;
    const narrationEndSec = Math.round(Math.min(sceneEndSec - 0.08, narrationStartSec + wavDur) * 1000) / 1000;

    // Split caption text into clean phrase-level segments inside [narrationStartSec, narrationEndSec]
    const cleanText = sanitizeRenderCaptionText(sc.captionText || '');
    if (!cleanText.safe) {
      throw new Error(cleanText.reason || 'UNSAFE_CAPTION_INPUT');
    }
    const words = cleanText.sanitized.split(/\s+/).filter(Boolean);
    const chunks = [];
    for (let w = 0; w < words.length; w += 6) {
      chunks.push(words.slice(w, w + 6).join(' '));
    }
    if (chunks.length === 0) chunks.push('');
    const narrSpan = Math.max(0.4, narrationEndSec - narrationStartSec);
    const chunkDur = narrSpan / chunks.length;
    const captionSegments = chunks.map((text, idx) => ({
      startSec: Math.round((narrationStartSec + idx * chunkDur) * 1000) / 1000,
      endSec: Math.round((narrationStartSec + (idx + 1) * chunkDur) * 1000) / 1000,
      text,
    }));

    entries.push({
      sceneIndex: i,
      sceneStartSec,
      sceneEndSec,
      durationSec: dur,
      transitionInSec,
      transitionOutSec,
      narrationStartSec,
      narrationEndSec,
      captionSegments,
    });
    cursor = sceneEndSec;
  }

  const totalDurationSec = entries.length > 0 ? entries[entries.length - 1].sceneEndSec : 0;
  return { xfadeDur, totalDurationSec, scenes: entries };
}

function buildAssSubtitles({ brandTemplate, timeline, disclosureText = '' }) {
  const isSkandora = brandTemplate === 'skandora_vertical_v1';
  const primaryColor = '&H00FFFFFF';
  const outlineColor = isSkandora ? '&H000F172A' : '&H000B1020';
  const backColor = '&H66000000';
  const fontName = isSkandora ? 'Arial' : 'Georgia';

  // BorderStyle=1: crisp outlined text with subtle drop shadow (no giant opaque rectangle)
  const header = `[Script Info]
ScriptType: v4.00+
PlayResX: 1080
PlayResY: 1920
WrapStyle: 2

[V4+ Styles]
Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding
Style: Default,${fontName},56,${primaryColor},&H000000FF,${outlineColor},${backColor},1,0,0,0,100,100,0,0,1,4,2,2,84,84,340,1
Style: Disclosure,Arial,28,&H00A7F3D0,&H000000FF,&H000F172A,&H880F172A,1,0,0,0,100,100,0,0,1,3,1,2,60,60,180,1

[Events]
Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text
`;

  const events = [];
  for (const entry of timeline.scenes) {
    for (const seg of entry.captionSegments) {
      if (!seg.text) continue;
      const start = formatAssTime(seg.startSec);
      const end = formatAssTime(Math.max(seg.startSec + 0.25, seg.endSec));
      const wrapped = wrapCaptionAss(seg.text, 26);
      events.push(`Dialogue: 0,${start},${end},Default,,0,0,0,,${wrapped}`);
    }
  }

  if (isSkandora && disclosureText) {
    const discCheck = sanitizeRenderCaptionText(disclosureText);
    if (!discCheck.safe) {
      throw new Error(discCheck.reason || 'UNSAFE_DISCLOSURE_INPUT');
    }
    events.push(`Dialogue: 1,0:00:00.00,${formatAssTime(timeline.totalDurationSec)},Disclosure,,0,0,0,,${discCheck.sanitized}`);
  }

  return `${header}${events.join('\n')}\n`;
}

export function runVisualQualityGates({
  businessUnitId,
  scenes,
  timeline,
  technicalMetadata,
  enforceAntiSlideshow = true,
}) {
  const defects = [];
  if (!Array.isArray(scenes) || scenes.length === 0) {
    return { passed: false, defects: ['EMPTY_SCENE_LIST'], visualFirstRatio: 0 };
  }

  const seenHashes = new Set();
  let totalDur = 0;
  let visualFirstDur = 0;

  for (let i = 0; i < scenes.length; i++) {
    const sc = scenes[i];
    const tEntry = timeline.scenes[i];
    if (!sc.imagePath || !fs.existsSync(sc.imagePath)) {
      defects.push(`MISSING_SCENE_ASSET_${i + 1}`);
    } else {
      const size = fs.statSync(sc.imagePath).size;
      if (size < 1024) {
        defects.push(`EMPTY_OR_BLANK_ASSET_${i + 1}: Image too small (${size} bytes).`);
      }
      const hash = crypto.createHash('sha256').update(fs.readFileSync(sc.imagePath)).digest('hex');
      if (seenHashes.has(hash)) {
        defects.push(`DUPLICATE_SCENE_ASSET_${i + 1}: Reused image SHA-256 ${hash.slice(0, 12)}.`);
      }
      seenHashes.add(hash);
    }

    if (!sc.audioPath) {
      defects.push(`MISSING_SCENE_NARRATION_${i + 1}`);
    }

    const dur = tEntry?.durationSec || 0;
    totalDur += dur;
    if (sc.assetType !== 'procedural_card') {
      visualFirstDur += dur;
    }

    if (tEntry) {
      for (const seg of tEntry.captionSegments) {
        if (seg.startSec < tEntry.narrationStartSec - 0.05 || seg.endSec > tEntry.narrationEndSec + 0.05) {
          defects.push(`CAPTION_TIMELINE_DRIFT_${i + 1}: Caption exceeds canonical narration window.`);
        }
      }
    }
  }

  const visualFirstRatio = totalDur > 0 ? Math.round((visualFirstDur / totalDur) * 1000) / 1000 : 0;
  if (enforceAntiSlideshow && businessUnitId === 'MAYURIX' && visualFirstRatio < 0.7) {
    defects.push(`ANTI_SLIDESHOW_VIOLATION: Mayurix visual-first ratio ${visualFirstRatio} < 0.70.`);
  }

  if (technicalMetadata && Math.abs(technicalMetadata.durationMs - timeline.totalDurationSec * 1000) > 850) {
    defects.push(
      `DURATION_TIMELINE_MISMATCH: Output ${technicalMetadata.durationMs}ms vs canonical ${Math.round(timeline.totalDurationSec * 1000)}ms.`
    );
  }

  return { passed: defects.length === 0, defects, visualFirstRatio };
}

export function runTechnicalQaCheck({
  outputPath,
  technicalMetadata,
  sha256Digest,
  businessUnitId,
  disclosureText = '',
  usedSineFallback = false,
  productionMode = true,
}) {
  const defects = [];
  if (productionMode && usedSineFallback) {
    defects.push('PRODUCTION_AUDIO_REQUIRED: Sine test-tone fallback is forbidden in production mode.');
  }
  if (!outputPath || !fs.existsSync(outputPath)) {
    defects.push('OUTPUT_FILE_MISSING: Rendered MP4 file does not exist.');
  } else if (fs.statSync(outputPath).size <= 0) {
    defects.push('OUTPUT_FILE_EMPTY: Rendered MP4 file is 0 bytes.');
  }
  if (!/^[a-f0-9]{64}$/i.test(String(sha256Digest || ''))) {
    defects.push('INVALID_SHA256: Output SHA-256 must be 64-char hex.');
  }
  if (!technicalMetadata) {
    defects.push('FFPROBE_METADATA_MISSING');
  } else {
    if (technicalMetadata.widthPx !== 1080 || technicalMetadata.heightPx !== 1920) {
      defects.push(`INVALID_RESOLUTION: Expected 1080x1920, got ${technicalMetadata.widthPx}x${technicalMetadata.heightPx}.`);
    }
    if (!/^h264$/i.test(technicalMetadata.codecVideo || '')) {
      defects.push(`INVALID_VIDEO_CODEC: Expected h264, got "${technicalMetadata.codecVideo}".`);
    }
    if (!/^aac$/i.test(technicalMetadata.codecAudio || '')) {
      defects.push(`INVALID_AUDIO_CODEC: Expected aac, got "${technicalMetadata.codecAudio}".`);
    }
    if (technicalMetadata.fps < 24 || technicalMetadata.fps > 30) {
      defects.push(`INVALID_FPS: Expected 24-30, got ${technicalMetadata.fps}.`);
    }
    if (technicalMetadata.durationMs < 3000 || technicalMetadata.durationMs > 120000) {
      defects.push(`INVALID_DURATION_MS: ${technicalMetadata.durationMs}ms out of bounds.`);
    }
    if (technicalMetadata.captionPlacementMode !== 'renderer_safe_area_generated') {
      defects.push('MISSING_CAPTION_PLACEMENT');
    }
  }
  if (businessUnitId === 'SKANDORA' && !String(disclosureText || '').trim()) {
    defects.push('MISSING_AFFILIATE_DISCLOSURE: SKANDORA production render requires disclosureText.');
  }

  return { passed: defects.length === 0, defects };
}

/**
 * MVP-2B Multi-Scene Production Renderer
 * Renders 4-7+ scenes with Ken Burns motion, allowlisted xfade transitions,
 * ASS burned-in captions, narration + ducked BGM audio mixing, and ffprobe QA.
 */
export async function renderMultiSceneVerticalMaster(manifest, options = {}) {
  const productionMode = options.productionMode !== false;
  const ffmpegBin = options.ffmpegBin || resolveMediaBinary('ffmpeg');
  const ffprobeBin = options.ffprobeBin || resolveMediaBinary('ffprobe');
  const baseWorkDir = options.workDir || path.join(process.cwd(), 'artifacts_media');

  if (!manifest?.jobId || !manifest?.businessUnitId || !Array.isArray(manifest?.scenes) || manifest.scenes.length === 0) {
    throw new Error('INVALID_RENDER_MANIFEST: jobId, businessUnitId, and scenes[] are required.');
  }
  if (manifest.businessUnitId === 'SKANDORA' && !String(manifest.disclosureText || '').trim()) {
    throw new Error('MISSING_AFFILIATE_DISCLOSURE: SKANDORA render requires disclosureText.');
  }

  const ws = initRenderWorkspace(baseWorkDir, manifest.jobId);
  const startMs = Date.now();
  const xfadeDur = 0.35;
  const motionKeys = Object.keys(MOTION_FILTERS);
  const normalizedScenes = [];

  // 1. Validate inputs, measure narration WAV durations, and build per-scene motion clips
  for (let i = 0; i < manifest.scenes.length; i++) {
    const sc = manifest.scenes[i];
    const transitionKey = sc.transition || 'fade';
    if (!ALLOWED_TRANSITIONS[transitionKey]) {
      throw new Error(`INVALID_TRANSITION: Transition "${transitionKey}" is not on the safe allowlist.`);
    }

    if (!sc.imagePath) {
      throw new Error(`MISSING_SCENE_IMAGE: Scene ${i + 1} requires a validated imagePath.`);
    }
    validateLocalImageAsset(sc.imagePath);

    if (!sc.audioPath) {
      if (productionMode) {
        throw new Error(`PRODUCTION_AUDIO_REQUIRED: Scene ${i + 1} missing narration audioPath.`);
      }
      throw new Error(`MISSING_SCENE_AUDIO: Scene ${i + 1} requires audioPath.`);
    }
    const wavInfo = inspectWavFile(sc.audioPath);
    const sceneDurationSec = Math.max(2.2, Math.round((wavInfo.durationSec + 0.45) * 100) / 100);
    const motion = sc.motion && MOTION_FILTERS[sc.motion] ? sc.motion : motionKeys[i % motionKeys.length];
    const frames = Math.max(48, Math.round(sceneDurationSec * 24));
    const clipPath = resolveWorkspacePath(ws.intermediateDir, `scene_${i}.mp4`);

    execFileSync(
      ffmpegBin,
      [
        '-y',
        '-protocol_whitelist', 'file,pipe',
        '-loop', '1',
        '-i', sc.imagePath,
        '-vf', MOTION_FILTERS[motion](frames),
        '-t', String(sceneDurationSec),
        '-c:v', 'libx264',
        '-pix_fmt', 'yuv420p',
        '-r', '24',
        '-an',
        clipPath,
      ],
      { stdio: 'pipe', shell: false }
    );

    normalizedScenes.push({
      ...sc,
      transition: ALLOWED_TRANSITIONS[transitionKey],
      durationSec: sceneDurationSec,
      clipPath,
      wavInfo,
    });
  }

  // 2. Build Canonical Timeline (single source of truth for video xfade, audio adelay, and ASS captions)
  const timeline = buildCanonicalTimeline(normalizedScenes, xfadeDur);

  // 3. Align narration audio tracks precisely to canonical narrationStartSec using adelay + amix
  const audioInputs = [];
  const audioFilterParts = [];
  for (let i = 0; i < normalizedScenes.length; i++) {
    audioInputs.push('-i', normalizedScenes[i].audioPath);
    const delayMs = Math.round(timeline.scenes[i].narrationStartSec * 1000);
    audioFilterParts.push(
      `[${i}:a]aresample=44100,aformat=channel_layouts=mono,adelay=${delayMs}|${delayMs}[a${i}]`
    );
  }
  const mixLabels = normalizedScenes.map((_, i) => `[a${i}]`).join('');
  const narrationWav = resolveWorkspacePath(ws.audioDir, 'narration_combined.wav');
  execFileSync(
    ffmpegBin,
    [
      '-y',
      '-protocol_whitelist', 'file,pipe',
      ...audioInputs,
      '-filter_complex',
      `${audioFilterParts.join(';')};${mixLabels}amix=inputs=${normalizedScenes.length}:duration=longest:normalize=0,apad=whole_dur=${timeline.totalDurationSec}[aout]`,
      '-map', '[aout]',
      '-t', String(timeline.totalDurationSec),
      narrationWav,
    ],
    { stdio: 'pipe', shell: false }
  );

  // 4. Mix narration with optional BGM (ducked to 14% so narration stays dominant)
  const mixedAudio = resolveWorkspacePath(ws.audioDir, 'mixed_audio.m4a');
  if (manifest.bgmPath) {
    if (!fs.existsSync(manifest.bgmPath)) {
      throw new Error(`BGM_NOT_FOUND: ${manifest.bgmPath}`);
    }
    const totalSec = timeline.totalDurationSec;
    execFileSync(
      ffmpegBin,
      [
        '-y',
        '-protocol_whitelist', 'file,pipe',
        '-i', narrationWav,
        '-stream_loop', '-1',
        '-i', manifest.bgmPath,
        '-filter_complex',
        `[0:a]volume=1.0[narr];[1:a]volume=0.14,afade=t=in:st=0:d=0.6,afade=t=out:st=${Math.max(0.5, totalSec - 0.8)}:d=0.8[bgm];[narr][bgm]amix=inputs=2:duration=first:dropout_transition=2,loudnorm=I=-14:TP=-1.5:LRA=11[aout]`,
        '-map', '[aout]',
        '-c:a', 'aac',
        '-b:a', '128k',
        '-ar', '44100',
        mixedAudio,
      ],
      { stdio: 'pipe', shell: false }
    );
  } else {
    execFileSync(
      ffmpegBin,
      [
        '-y',
        '-protocol_whitelist', 'file,pipe',
        '-i', narrationWav,
        '-af', 'loudnorm=I=-14:TP=-1.5:LRA=11',
        '-c:a', 'aac',
        '-b:a', '128k',
        '-ar', '44100',
        mixedAudio,
      ],
      { stdio: 'pipe', shell: false }
    );
  }

  // 5. Write ASS subtitles from the exact same Canonical Timeline & compose xfade
  const assPath = resolveWorkspacePath(ws.captionsDir, 'subtitles.ass');
  const assContent = buildAssSubtitles({
    brandTemplate: manifest.brandTemplate,
    timeline,
    disclosureText: manifest.disclosureText || '',
  });
  fs.writeFileSync(assPath, assContent, 'utf8');

  const safeOutName = assertSafeFilename(options.outputFilename || `${manifest.contentId}_1080x1920.mp4`);
  const outFile = resolveWorkspacePath(ws.outputDir, safeOutName);

  const videoInputs = [];
  for (const sc of normalizedScenes) {
    videoInputs.push('-i', sc.clipPath);
  }
  const mixedAudioInputIdx = normalizedScenes.length;
  videoInputs.push('-i', mixedAudio);

  let vChain = '';
  if (normalizedScenes.length === 1) {
    vChain = '[0:v]';
  } else {
    const parts = [];
    let prev = '[0:v]';
    let offsetAcc = normalizedScenes[0].durationSec - xfadeDur;
    for (let i = 1; i < normalizedScenes.length; i++) {
      const outLabel = i === normalizedScenes.length - 1 ? '[vxf]' : `[vx${i}]`;
      parts.push(
        `${prev}[${i}:v]xfade=transition=${normalizedScenes[i].transition}:duration=${xfadeDur}:offset=${offsetAcc.toFixed(2)}${outLabel}`
      );
      prev = outLabel;
      offsetAcc += normalizedScenes[i].durationSec - xfadeDur;
    }
    vChain = `${parts.join(';')};[vxf]`;
  }

  const assFilterEscaped = assPath.replace(/\\/g, '/').replace(/:/g, '\\:');
  const fullVideoFilter =
    normalizedScenes.length === 1
      ? `[0:v]ass='${assFilterEscaped}'[vout]`
      : `${vChain}ass='${assFilterEscaped}'[vout]`;

  execFileSync(
    ffmpegBin,
    [
      '-y',
      '-protocol_whitelist', 'file,pipe',
      ...videoInputs,
      '-filter_complex', fullVideoFilter,
      '-map', '[vout]',
      '-map', `${mixedAudioInputIdx}:a`,
      '-c:v', 'libx264',
      '-pix_fmt', 'yuv420p',
      '-preset', 'medium',
      '-crf', '22',
      '-r', '24',
      '-c:a', 'aac',
      '-b:a', '128k',
      '-shortest',
      '-movflags', '+faststart',
      outFile,
    ],
    { stdio: 'pipe', shell: false }
  );

  // 5. Probe, hash, and run strict production Technical QA
  const technicalMetadata = probeMediaWithFfprobe(outFile, ffprobeBin);
  const fileBytes = fs.readFileSync(outFile);
  const sha256Digest = crypto.createHash('sha256').update(fileBytes).digest('hex');

  const qa = runTechnicalQaCheck({
    outputPath: outFile,
    technicalMetadata,
    sha256Digest,
    businessUnitId: manifest.businessUnitId,
    disclosureText: manifest.disclosureText || '',
    usedSineFallback: false,
    productionMode,
  });

  const visualQa = runVisualQualityGates({
    businessUnitId: manifest.businessUnitId,
    scenes: normalizedScenes,
    timeline,
    technicalMetadata,
    enforceAntiSlideshow: options.enforceAntiSlideshow !== false,
  });

  if (!qa.passed) {
    throw new Error(`TECHNICAL_QA_FAILED: ${qa.defects.join('; ')}`);
  }
  if (!visualQa.passed) {
    throw new Error(`VISUAL_QA_GATE_FAILED: ${visualQa.defects.join('; ')}`);
  }

  return {
    success: true,
    outputPath: outFile,
    workspaceDir: ws.jobDir,
    renderDurationMs: Date.now() - startMs,
    sceneCount: normalizedScenes.length,
    timeline,
    masterAsset: {
      storageBackend: 'local_ci_artifact',
      storageRef: `ci-artifact://${path.basename(outFile)}`,
      sha256Digest,
      byteSize: fileBytes.byteLength,
      mimeType: 'video/mp4',
    },
    technicalMetadata,
    qa,
    visualQa,
  };
}

/**
 * MVP-2B.6 Deterministic Cinematic Episode Editor
 * Accepts GeneratedVideoShot[] (real AI video clips, ENGINEERING_FIXTURE clips, or explicit ANIMATED_STILL_FALLBACK),
 * VoiceTrack[], MusicTrack[], AmbienceTrack[], SfxTrack[], and CaptionTrack.
 * Performs dialogue/narration-prioritized audio mixing (music ducking, ambience, SFX, loudnorm) + ASS captions.
 */
export async function renderCinematicEpisodeFromTimeline(spec, options = {}) {
  const ffmpegBin = options.ffmpegBin || resolveMediaBinary('ffmpeg');
  const ffprobeBin = options.ffprobeBin || resolveMediaBinary('ffprobe');
  const baseWorkDir = options.workDir || path.join(process.cwd(), 'artifacts_media');

  if (!spec?.episodeId || !spec?.businessUnitId || !Array.isArray(spec?.videoShots) || spec.videoShots.length === 0) {
    throw new Error('INVALID_EPISODE_SPEC: episodeId, businessUnitId, and videoShots[] are required.');
  }

  const ws = initRenderWorkspace(baseWorkDir, `${spec.episodeId}_CINEMATIC`);
  const normalizedClips = [];
  let cursorSec = 0;
  const captionEvents = [];

  for (let i = 0; i < spec.videoShots.length; i++) {
    const shot = spec.videoShots[i];
    const dur = Math.max(0.5, Number(shot.durationSec || 4));
    const clipOut = resolveWorkspacePath(ws.intermediateDir, `shot_${String(i + 1).padStart(2, '0')}.mp4`);

    if (shot.videoPath && fs.existsSync(shot.videoPath)) {
      execFileSync(
        ffmpegBin,
        [
          '-y',
          '-i', shot.videoPath,
          '-t', String(dur),
          '-vf', 'scale=1080:1920:force_original_aspect_ratio=increase,crop=1080:1920,fps=24,format=yuv420p',
          '-an',
          '-c:v', 'libx264',
          '-preset', 'veryfast',
          '-pix_fmt', 'yuv420p',
          clipOut,
        ],
        { stdio: 'pipe', shell: false }
      );
    } else if (shot.fallbackImagePath && fs.existsSync(shot.fallbackImagePath)) {
      const frames = Math.max(12, Math.round(dur * 24));
      execFileSync(
        ffmpegBin,
        [
          '-y',
          '-loop', '1',
          '-i', shot.fallbackImagePath,
          '-vf', `scale=1080:1920:force_original_aspect_ratio=increase,crop=1080:1920,zoompan=z='min(zoom+0.0008,1.08)':x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)':d=${frames}:s=1080x1920:fps=24,format=yuv420p`,
          '-t', String(dur),
          '-an',
          '-c:v', 'libx264',
          '-preset', 'veryfast',
          '-pix_fmt', 'yuv420p',
          clipOut,
        ],
        { stdio: 'pipe', shell: false }
      );
    } else {
      throw new Error(`MISSING_SHOT_MEDIA: Shot ${shot.shotId} has neither videoPath nor fallbackImagePath.`);
    }

    normalizedClips.push({ shotId: shot.shotId, clipOut, startSec: cursorSec, durationSec: dur, isFallback: !shot.videoPath });
    if (shot.captionText) {
      captionEvents.push({ startSec: cursorSec + 0.15, endSec: Math.max(cursorSec + 0.6, cursorSec + dur - 0.15), text: String(shot.captionText) });
    }
    cursorSec += dur;
  }

  // Concat normalized video shots
  const concatListPath = resolveWorkspacePath(ws.jobDir, 'concat_shots.txt');
  fs.writeFileSync(
    concatListPath,
    normalizedClips.map((c) => `file '${c.clipOut.replace(/\\/g, '/')}'`).join('\n'),
    'utf8'
  );
  const videoConcatPath = resolveWorkspacePath(ws.jobDir, 'video_concat.mp4');
  execFileSync(
    ffmpegBin,
    ['-y', '-f', 'concat', '-safe', '0', '-i', concatListPath, '-c', 'copy', videoConcatPath],
    { stdio: 'pipe', shell: false }
  );

  // Build ASS captions aligned to final voice/shot timing
  const assPath = resolveWorkspacePath(ws.jobDir, 'episode_captions.ass');
  const assHeader = [
    '[Script Info]',
    'ScriptType: v4.00+',
    'PlayResX: 1080',
    'PlayResY: 1920',
    '',
    '[V4+ Styles]',
    'Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding',
    'Style: Default,Arial,44,&H00FFFFFF,&H000000FF,&H000B1120,&H990B1120,-1,0,0,0,100,100,0,0,3,2,0,2,64,64,260,1',
    '',
    '[Events]',
    'Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text',
  ];
  const toAssTime = (sec) => {
    const h = Math.floor(sec / 3600);
    const m = Math.floor((sec % 3600) / 60);
    const s = (sec % 60).toFixed(2).padStart(5, '0');
    return `${h}:${String(m).padStart(2, '0')}:${s}`;
  };
  const capTrack = Array.isArray(spec.captionTrack) && spec.captionTrack.length > 0 ? spec.captionTrack : captionEvents;
  for (const ev of capTrack) {
    const clean = String(ev.text || '').replace(/[\r\n{}]+/g, ' ').trim();
    if (clean) {
      assHeader.push(`Dialogue: 0,${toAssTime(ev.startSec)},${toAssTime(ev.endSec)},Default,,0,0,0,,${clean}`);
    }
  }
  fs.writeFileSync(assPath, assHeader.join('\n'), 'utf8');

  // Audio mixing: VoiceTracks (priority) + MusicTracks (ducked) + AmbienceTracks + SfxTracks
  const audioInputs = [];
  const filterParts = [];
  const mixLabels = [];
  let idx = 1; // input 0 is videoConcatPath

  const voiceTracks = (spec.voiceTracks || []).filter((t) => t?.filePath && fs.existsSync(t.filePath));
  const musicTracks = (spec.musicTracks || []).filter((t) => t?.filePath && fs.existsSync(t.filePath));
  const ambienceTracks = (spec.ambienceTracks || []).filter((t) => t?.filePath && fs.existsSync(t.filePath));
  const sfxTracks = (spec.sfxTracks || []).filter((t) => t?.filePath && fs.existsSync(t.filePath));

  for (const vt of voiceTracks) {
    audioInputs.push('-i', vt.filePath);
    const delayMs = Math.max(0, Math.round((vt.startSec || 0) * 1000));
    filterParts.push(`[${idx}:a]adelay=${delayMs}|${delayMs},volume=1.0[va${idx}]`);
    mixLabels.push(`[va${idx}]`);
    idx++;
  }
  for (const mt of musicTracks) {
    audioInputs.push('-i', mt.filePath);
    const duckGain = voiceTracks.length > 0 ? 0.22 : 0.45;
    filterParts.push(`[${idx}:a]volume=${duckGain},afade=t=in:st=0:d=0.5[ma${idx}]`);
    mixLabels.push(`[ma${idx}]`);
    idx++;
  }
  for (const at of ambienceTracks) {
    audioInputs.push('-i', at.filePath);
    filterParts.push(`[${idx}:a]volume=0.18[aa${idx}]`);
    mixLabels.push(`[aa${idx}]`);
    idx++;
  }
  for (const st of sfxTracks) {
    audioInputs.push('-i', st.filePath);
    const delayMs = Math.max(0, Math.round((st.triggerSec || 0) * 1000));
    filterParts.push(`[${idx}:a]adelay=${delayMs}|${delayMs},volume=0.55[sa${idx}]`);
    mixLabels.push(`[sa${idx}]`);
    idx++;
  }

  const outFile = options.outputPath || resolveWorkspacePath(ws.jobDir, `${spec.episodeId}_master.mp4`);
  const assEscaped = assPath.replace(/\\/g, '/').replace(/:/g, '\\:');

  if (mixLabels.length > 0) {
    const fc = `${filterParts.join(';')};${mixLabels.join('')}amix=inputs=${mixLabels.length}:duration=longest:normalize=0,alimiter=limit=0.95[aout]`;
    execFileSync(
      ffmpegBin,
      [
        '-y',
        '-i', videoConcatPath,
        ...audioInputs,
        '-filter_complex', fc,
        '-vf', `ass='${assEscaped}'`,
        '-map', '0:v:0',
        '-map', '[aout]',
        '-c:v', 'libx264',
        '-preset', 'veryfast',
        '-pix_fmt', 'yuv420p',
        '-c:a', 'aac',
        '-b:a', '128k',
        '-t', String(cursorSec),
        '-movflags', '+faststart',
        outFile,
      ],
      { stdio: 'pipe', shell: false }
    );
  } else {
    execFileSync(
      ffmpegBin,
      [
        '-y',
        '-i', videoConcatPath,
        '-f', 'lavfi', '-i', 'anullsrc=channel_layout=stereo:sample_rate=44100',
        '-vf', `ass='${assEscaped}'`,
        '-map', '0:v:0',
        '-map', '1:a:0',
        '-c:v', 'libx264',
        '-preset', 'veryfast',
        '-pix_fmt', 'yuv420p',
        '-c:a', 'aac',
        '-t', String(cursorSec),
        outFile,
      ],
      { stdio: 'pipe', shell: false }
    );
  }

  const technicalMetadata = probeMediaWithFfprobe(outFile, ffprobeBin);
  const fileBytes = fs.readFileSync(outFile);
  const sha256Digest = crypto.createHash('sha256').update(fileBytes).digest('hex');

  return {
    success: true,
    outputPath: outFile,
    workspaceDir: ws.jobDir,
    sha256Digest,
    byteSize: fileBytes.byteLength,
    totalDurationSec: cursorSec,
    clipCount: normalizedClips.length,
    fallbackCount: normalizedClips.filter((c) => c.isFallback).length,
    technicalMetadata,
  };
}
