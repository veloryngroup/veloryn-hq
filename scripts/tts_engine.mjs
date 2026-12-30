/**
 * Veloryn Group - MVP-2B Real TTS Narration Engine
 *
 * Primary Engine: Piper TTS (offline ONNX neural TTS, MIT license, shell: false)
 * Optional Adapter: Edge-TTS (default OFF; never silently sends narration externally)
 */

import crypto from 'node:crypto';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { assertSafeFilename } from './render_assets.mjs';

export const VOICE_PROFILES = {
  mayurix_narrative: {
    profileId: 'mayurix_narrative',
    businessUnitId: 'MAYURIX',
    defaultModel: 'en_US-libritts_r-medium',
    lengthScale: 1.06,
    sentenceSilence: 0.25,
    description: 'Cinematic narrative pacing for Mayurix Worlds storytelling (LibriTTS-R CC BY 4.0)',
  },
  skandora_commerce: {
    profileId: 'skandora_commerce',
    businessUnitId: 'SKANDORA',
    defaultModel: 'en_US-libritts_r-medium',
    lengthScale: 0.94,
    sentenceSilence: 0.15,
    description: 'Clear, brisk conversational pacing for Skandora Picks commerce (LibriTTS-R CC BY 4.0)',
  },
};

export function sanitizeNarrationText(rawText) {
  const raw = String(rawText || '');
  // Reject explicit shell/control injection characters before synthesis
  if (/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f`${}|;&<>]/.test(raw)) {
    throw new Error('UNSAFE_NARRATION_INPUT: Control or shell metacharacters rejected.');
  }
  const cleaned = raw.replace(/\s+/g, ' ').trim();
  if (!cleaned) {
    throw new Error('EMPTY_NARRATION_TEXT: Narration text must be non-empty.');
  }
  if (cleaned.length > 1200) {
    throw new Error('NARRATION_TOO_LONG: Scene narration exceeds 1200 characters.');
  }
  return cleaned;
}

/**
 * Parses a PCM WAV header (RIFF/WAVE) to validate format and extract exact audio duration.
 */
export function inspectWavFile(wavPath) {
  if (!fs.existsSync(wavPath)) {
    throw new Error(`WAV_NOT_FOUND: ${wavPath}`);
  }
  const buf = fs.readFileSync(wavPath);
  if (buf.length < 44) {
    throw new Error(`INVALID_WAV_FILE: File too small (${buf.length} bytes).`);
  }
  if (buf.toString('ascii', 0, 4) !== 'RIFF' || buf.toString('ascii', 8, 12) !== 'WAVE') {
    throw new Error('INVALID_WAV_HEADER: Missing RIFF/WAVE signature.');
  }

  let offset = 12;
  let channels = 1;
  let sampleRate = 22050;
  let bitsPerSample = 16;
  let byteRate = 44100;
  let dataSize = 0;

  while (offset + 8 <= buf.length) {
    const chunkId = buf.toString('ascii', offset, offset + 4);
    const chunkSize = buf.readUInt32LE(offset + 4);
    if (chunkId === 'fmt ' && offset + 24 <= buf.length) {
      channels = buf.readUInt16LE(offset + 10);
      sampleRate = buf.readUInt32LE(offset + 12);
      byteRate = buf.readUInt32LE(offset + 16);
      bitsPerSample = buf.readUInt16LE(offset + 22);
    } else if (chunkId === 'data') {
      dataSize = Math.min(chunkSize, buf.length - (offset + 8));
      break;
    }
    offset += 8 + chunkSize + (chunkSize % 2);
  }

  if (dataSize <= 0 || byteRate <= 0) {
    throw new Error('INVALID_WAV_DATA: Missing or empty PCM data chunk.');
  }

  const durationSec = Math.round((dataSize / byteRate) * 1000) / 1000;
  const durationMs = Math.round(durationSec * 1000);
  const sha256Digest = crypto.createHash('sha256').update(buf).digest('hex');

  return {
    wavPath,
    byteSize: buf.byteLength,
    channels,
    sampleRate,
    bitsPerSample,
    durationSec,
    durationMs,
    sha256Digest,
  };
}

export function resolvePiperBinary(explicitBin = null) {
  const candidates = [
    explicitBin,
    process.env.PIPER_BIN,
    'piper',
  ].filter(Boolean);

  for (const bin of candidates) {
    try {
      execFileSync(bin, ['--help'], { stdio: 'ignore', shell: false, timeout: 5000 });
      return bin;
    } catch {
      // Continue searching
    }
  }
  return null;
}

export class PiperTtsAdapter {
  constructor(options = {}) {
    this.engineId = 'piper_tts_offline';
    this.isZeroCost = true;
    this.piperBin = options.piperBin || resolvePiperBinary(options.piperBin);
    this.modelDir = options.modelDir || process.env.PIPER_MODEL_DIR || '';
    this.timeoutMs = options.timeoutMs || 30000;
  }

  resolveModelPath(profileKey = 'mayurix_narrative', explicitModelPath = null) {
    if (explicitModelPath) {
      if (!fs.existsSync(explicitModelPath)) {
        throw new Error(`PIPER_MODEL_MISSING: Model not found at ${explicitModelPath}`);
      }
      return explicitModelPath;
    }
    if (process.env.PIPER_MODEL_PATH && fs.existsSync(process.env.PIPER_MODEL_PATH)) {
      return process.env.PIPER_MODEL_PATH;
    }
    const profile = VOICE_PROFILES[profileKey] || VOICE_PROFILES.mayurix_narrative;
    if (this.modelDir) {
      const candidate = path.join(this.modelDir, `${profile.defaultModel}.onnx`);
      if (fs.existsSync(candidate)) return candidate;
    }
    throw new Error(`PIPER_MODEL_MISSING: No ONNX voice model found for profile "${profile.profileId}".`);
  }

  synthesizeToWav({ text, profileKey = 'mayurix_narrative', modelPath = null, speakerId = undefined, outputPath }) {
    const cleanText = sanitizeNarrationText(text);
    assertSafeFilename(path.basename(outputPath));
    if (!this.piperBin) {
      throw new Error('PIPER_BINARY_MISSING: Piper TTS executable not available on PATH or PIPER_BIN.');
    }

    const resolvedModel = this.resolveModelPath(profileKey, modelPath);
    const profile = VOICE_PROFILES[profileKey] || VOICE_PROFILES.mayurix_narrative;
    fs.mkdirSync(path.dirname(outputPath), { recursive: true });

    const args = [
      '-m',
      resolvedModel,
      '-f',
      outputPath,
      '--length-scale',
      String(profile.lengthScale),
      '--sentence-silence',
      String(profile.sentenceSilence),
    ];
    if (typeof speakerId === 'number' && Number.isFinite(speakerId) && speakerId >= 0) {
      args.push('--speaker', String(Math.floor(speakerId)));
    }

    try {
      execFileSync(this.piperBin, args, {
        input: cleanText,
        encoding: 'utf8',
        stdio: ['pipe', 'pipe', 'pipe'],
        shell: false,
        timeout: this.timeoutMs,
      });
    } catch (err) {
      throw new Error(`PIPER_SYNTHESIS_FAILED: ${(err && err.message) || 'Unknown Piper failure'}`);
    }

    const wavInfo = inspectWavFile(outputPath);
    return {
      engine: this.engineId,
      isRealTts: true,
      profileId: profile.profileId,
      modelUsed: path.basename(resolvedModel),
      ...wavInfo,
    };
  }
}

/**
 * Optional Edge-TTS Adapter (Default OFF; never silently sends narration externally).
 * Uses unofficial Microsoft Edge Read Aloud endpoint with no commercial SLA.
 */
export class EdgeTtsOptionalAdapter {
  constructor(options = {}) {
    this.engineId = 'edge_tts_optional_unofficial';
    this.enabled = options.enabled === true;
    this.allowExternalEndpoint = options.allowExternalEndpoint === true;
    this.edgeBin = options.edgeBin || 'edge-tts';
    this.timeoutMs = options.timeoutMs || 20000;
  }

  synthesizeWithFallback({ text, outputPath, fallbackFn }) {
    const cleanText = sanitizeNarrationText(text);
    if (!this.enabled || !this.allowExternalEndpoint) {
      if (typeof fallbackFn === 'function') {
        return fallbackFn(cleanText, outputPath);
      }
      throw new Error('EDGE_TTS_DISABLED_BY_DEFAULT: External Edge-TTS requires explicit opt-in.');
    }
    try {
      assertSafeFilename(path.basename(outputPath));
      fs.mkdirSync(path.dirname(outputPath), { recursive: true });
      execFileSync(
        this.edgeBin,
        ['--voice', 'en-MY-OsmanNeural', '--text', cleanText, '--write-media', outputPath],
        { stdio: 'pipe', shell: false, timeout: this.timeoutMs }
      );
      const stat = fs.statSync(outputPath);
      if (stat.size <= 0) throw new Error('EDGE_TTS_EMPTY_OUTPUT');
      return { engine: this.engineId, isRealTts: true, isExternalUnofficialEndpoint: true, outputPath };
    } catch (err) {
      if (typeof fallbackFn === 'function') {
        return fallbackFn(cleanText, outputPath);
      }
      throw new Error(`EDGE_TTS_FAILED: ${(err && err.message) || 'Unknown error'}`);
    }
  }
}
