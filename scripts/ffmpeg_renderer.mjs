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
