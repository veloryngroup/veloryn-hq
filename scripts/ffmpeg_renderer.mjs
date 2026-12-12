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

function buildAssSubtitles({ brandTemplate, scenes, disclosureText = '' }) {
  const isSkandora = brandTemplate === 'skandora_vertical_v1';
  const primaryColor = '&H00FFFFFF';
  const backColor = isSkandora ? '&H800F766E' : '&H88090D1F';
  const outlineColor = isSkandora ? '&H000F172A' : '&H001A1336';
  const fontName = isSkandora ? 'Arial' : 'Georgia';

  const header = `[Script Info]
ScriptType: v4.00+
PlayResX: 1080
PlayResY: 1920
WrapStyle: 2

[V4+ Styles]
Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding
Style: Default,${fontName},54,${primaryColor},&H000000FF,${outlineColor},${backColor},1,0,0,0,100,100,0,0,4,3,0,2,72,72,330,1
Style: Disclosure,Arial,28,&H00A7F3D0,&H000000FF,&H000F172A,&HAA0F172A,1,0,0,0,100,100,0,0,4,2,0,2,60,60,180,1

[Events]
Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text
`;

  const events = [];
  let t = 0;
  for (const sc of scenes) {
    const start = formatAssTime(t + 0.08);
    const end = formatAssTime(t + Math.max(0.5, sc.durationSec - 0.12));
    const check = sanitizeRenderCaptionText(sc.captionText || '');
    if (!check.safe) {
      throw new Error(check.reason || 'UNSAFE_CAPTION_INPUT');
    }
    const wrapped = wrapCaptionAss(check.sanitized);
    events.push(`Dialogue: 0,${start},${end},Default,,0,0,0,,${wrapped}`);
    t += sc.durationSec;
  }

  if (isSkandora && disclosureText) {
    const discCheck = sanitizeRenderCaptionText(disclosureText);
    if (!discCheck.safe) {
      throw new Error(discCheck.reason || 'UNSAFE_DISCLOSURE_INPUT');
    }
    events.push(`Dialogue: 1,0:00:00.00,${formatAssTime(t)},Disclosure,,0,0,0,,${discCheck.sanitized}`);
  }

  return `${header}${events.join('\n')}\n`;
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

  // 2. Concatenate scene audio tracks with per-scene padding
  const audioInputs = [];
  const audioFilterParts = [];
  for (let i = 0; i < normalizedScenes.length; i++) {
    audioInputs.push('-i', normalizedScenes[i].audioPath);
    audioFilterParts.push(`[${i}:a]aresample=44100,aformat=channel_layouts=mono,apad=whole_dur=${normalizedScenes[i].durationSec}[a${i}]`);
  }
  const concatLabels = normalizedScenes.map((_, i) => `[a${i}]`).join('');
  const narrationWav = resolveWorkspacePath(ws.audioDir, 'narration_combined.wav');
  execFileSync(
    ffmpegBin,
    [
      '-y',
      '-protocol_whitelist', 'file,pipe',
      ...audioInputs,
      '-filter_complex', `${audioFilterParts.join(';')};${concatLabels}concat=n=${normalizedScenes.length}:v=0:a=1[aout]`,
      '-map', '[aout]',
      narrationWav,
    ],
    { stdio: 'pipe', shell: false }
  );

  // 3. Mix narration with optional BGM (ducked to 14% so narration stays dominant)
  const mixedAudio = resolveWorkspacePath(ws.audioDir, 'mixed_audio.m4a');
  if (manifest.bgmPath) {
    if (!fs.existsSync(manifest.bgmPath)) {
      throw new Error(`BGM_NOT_FOUND: ${manifest.bgmPath}`);
    }
    const totalSec = normalizedScenes.reduce((acc, s) => acc + s.durationSec, 0);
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

  // 4. Write ASS subtitles & compose multi-scene xfade + subtitle burn-in
  const assPath = resolveWorkspacePath(ws.captionsDir, 'subtitles.ass');
  const assContent = buildAssSubtitles({
    brandTemplate: manifest.brandTemplate,
    scenes: normalizedScenes,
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

  if (!qa.passed) {
    throw new Error(`TECHNICAL_QA_FAILED: ${qa.defects.join('; ')}`);
  }

  return {
    success: true,
    outputPath: outFile,
    workspaceDir: ws.jobDir,
    renderDurationMs: Date.now() - startMs,
    sceneCount: normalizedScenes.length,
    masterAsset: {
      storageBackend: 'local_ci_artifact',
      storageRef: `ci-artifact://${path.basename(outFile)}`,
      sha256Digest,
      byteSize: fileBytes.byteLength,
      mimeType: 'video/mp4',
    },
    technicalMetadata,
    qa,
  };
}
