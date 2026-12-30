/**
 * Veloryn Group — Off-Laptop Media Compute Runner (MVP-2C & Final Productization R2)
 * Runs on GitHub Actions ubuntu-latest (or any cloud Linux container) with zero laptop dependency.
 * Supports both verification fixture rendering and real multi-shot Episode Assembly
 * (SH-01..SH-04 -> procedural suspense audio -> FFmpeg concat/mix -> ffprobe -> HMAC upload & callback).
 */

import { execFileSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { probeMediaWithFfprobe, renderCinematicEpisodeFromTimeline, resolveMediaBinary } from './ffmpeg_renderer.mjs';
import { renderProceduralCardPng } from './render_assets.mjs';
import { PiperTtsAdapter, inspectWavFile } from './tts_engine.mjs';

export function generateSuspenseAudioWav(durationSec, outputPath) {
  const sampleRate = 44100;
  const numChannels = 2;
  const bitsPerSample = 16;
  const totalSamples = Math.max(1, Math.floor(durationSec * sampleRate));
  const dataSize = totalSamples * numChannels * (bitsPerSample / 8);
  const buffer = Buffer.alloc(44 + dataSize);

  // RIFF/WAVE header
  buffer.write('RIFF', 0);
  buffer.writeUInt32LE(36 + dataSize, 4);
  buffer.write('WAVE', 8);
  buffer.write('fmt ', 12);
  buffer.writeUInt32LE(16, 16);
  buffer.writeUInt16LE(1, 20);
  buffer.writeUInt16LE(numChannels, 22);
  buffer.writeUInt32LE(sampleRate, 24);
  buffer.writeUInt32LE(sampleRate * numChannels * (bitsPerSample / 8), 28);
  buffer.writeUInt16LE(numChannels * (bitsPerSample / 8), 32);
  buffer.writeUInt16LE(bitsPerSample, 34);
  buffer.write('data', 36);
  buffer.writeUInt32LE(dataSize, 40);

  for (let i = 0; i < totalSamples; i++) {
    const t = i / sampleRate;
    const fadeIn = Math.min(1, t / 1.2);
    const fadeOut = Math.min(1, Math.max(0, (durationSec - t) / 1.5));
    const env = fadeIn * fadeOut;
    // 4-bar cinematic drama chord progression (Dm -> Bb -> C -> Am) every 3 seconds
    const bar = Math.floor(t / 3) % 4;
    const roots = [73.42, 58.27, 65.41, 55.0]; // D2, Bb1, C2, A1
    const fifths = [110.0, 87.31, 98.0, 82.41];
    const thirds = [174.61, 146.83, 164.81, 130.81];
    const f1 = roots[bar];
    const f2 = fifths[bar];
    const f3 = thirds[bar];
    // Rhythmic tension pulse (120 BPM quarter-note feel)
    const beatPhase = (t * 2.0) % 1;
    const bassPulse = 0.65 + 0.35 * Math.exp(-beatPhase * 4.5);
    const swell = 0.8 + 0.2 * Math.sin(2 * Math.PI * 0.25 * t);
    const lSample =
      (0.42 * Math.sin(2 * Math.PI * f1 * t) * bassPulse +
        0.28 * Math.sin(2 * Math.PI * f2 * t + 0.2) +
        0.18 * Math.sin(2 * Math.PI * f3 * t + 0.5) * swell) *
      env *
      0.46;
    const rSample =
      (0.42 * Math.sin(2 * Math.PI * f1 * t + 0.12) * bassPulse +
        0.28 * Math.sin(2 * Math.PI * f2 * t + 0.45) +
        0.18 * Math.sin(2 * Math.PI * f3 * t + 0.1) * swell) *
      env *
      0.46;
    const offset = 44 + i * 4;
    buffer.writeInt16LE(Math.max(-32767, Math.min(32767, Math.round(lSample * 32767))), offset);
    buffer.writeInt16LE(Math.max(-32767, Math.min(32767, Math.round(rSample * 32767))), offset + 2);
  }
  fs.writeFileSync(outputPath, buffer);
  return outputPath;
}

export function assembleEpisodeOffLaptop({
  episodeId,
  episodeTitle = '',
  narrationLines = [],
  narrationWavPath = '',
  shotFiles,
  expectedHashes = [],
  outputPath,
  workDir,
  allowTeaserWithoutNarration = false,
}) {
  if (!Array.isArray(shotFiles) || shotFiles.length === 0) {
    throw new Error('EPISODE_ASSEMBLY_NO_SHOT_FILES');
  }
  const cleanTitle = String(episodeTitle || '').trim();
  const cleanLines = Array.isArray(narrationLines)
    ? narrationLines
        .map((l) => {
          if (l && typeof l === 'object' && typeof l.text === 'string') {
            return { text: l.text.trim(), speakerId: typeof l.speakerId === 'number' ? l.speakerId : undefined };
          }
          const t = String(l || '').trim();
          return t ? { text: t, speakerId: undefined } : null;
        })
        .filter(Boolean)
    : [];
  if (!allowTeaserWithoutNarration && !narrationWavPath && cleanLines.length === 0) {
    throw new Error('EPISODE_NARRATION_SCRIPT_MISSING: Approved narration lines required for full episode assembly.');
  }
  if (!allowTeaserWithoutNarration && !cleanTitle) {
    throw new Error('EPISODE_TITLE_MISSING: Episode title required for full episode assembly.');
  }

  const ffmpegBin = resolveMediaBinary('ffmpeg');
  const ffprobeBin = resolveMediaBinary('ffprobe');

  let totalDuration = 0;
  const shotDurations = [];
  const shotStartMs = [];
  const normalizedShots = [];
  for (let i = 0; i < shotFiles.length; i++) {
    const filePath = shotFiles[i];
    if (!fs.existsSync(filePath)) {
      throw new Error(`SHOT_FILE_MISSING: ${filePath}`);
    }
    const bytes = fs.readFileSync(filePath);
    const sha256 = crypto.createHash('sha256').update(bytes).digest('hex');
    if (expectedHashes[i] && sha256 !== expectedHashes[i]) {
      throw new Error(`SHOT_SHA256_MISMATCH at index ${i}: expected ${expectedHashes[i]}, got ${sha256}`);
    }
    const probe = probeMediaWithFfprobe(filePath, ffprobeBin);
    const durSec = Number(probe.durationSec || 6);
    shotStartMs.push(Math.round(totalDuration * 1000));
    shotDurations.push(durSec);
    totalDuration += durSec;

    const normPath = path.join(workDir, `norm_${i}.mp4`);
    let vf = 'scale=1080:1920:force_original_aspect_ratio=decrease,pad=1080:1920:(ow-iw)/2:(oh-ih)/2,setsar=1,fps=24';
    const sceneLine = cleanLines[i]?.text || '';
    if ((i === 0 && cleanTitle) || sceneLine) {
      const assPath = path.join(workDir, `${episodeId}_shot_${i}.ass`);
      const events = [];
      if (i === 0 && cleanTitle) {
        const safeAssTitle = cleanTitle.replace(/[\r\n{}]/g, ' ');
        events.push(`Dialogue: 0,0:00:00.00,0:00:02.80,Title,,0,0,0,,{\\an5\\pos(540,260)\\fscx108\\fscy108\\t(0,180,\\fscx100\\fscy100)}${safeAssTitle}`);
      }
      if (sceneLine) {
        const safeCaption = sceneLine.replace(/[\r\n{}]/g, ' ');
        const endSec = Math.max(1.0, durSec - 0.15).toFixed(2);
        const endFormatted = `0:00:${Number(endSec) < 10 ? '0' : ''}${endSec}`;
        events.push(`Dialogue: 0,0:00:00.12,${endFormatted},Caption,,0,0,0,,{\\an2\\pos(540,1620)\\fscx106\\fscy106\\t(0,120,\\fscx100\\fscy100)}${safeCaption}`);
      }
      const assContent = [
        '[Script Info]',
        'ScriptType: v4.00+',
        'PlayResX: 1080',
        'PlayResY: 1920',
        'WrapStyle: 1',
        '[V4+ Styles]',
        'Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding',
        'Style: Title,Arial,58,&H00FFFFFF,&H000000FF,&H00000000,&H80000000,-1,0,0,0,100,100,0,0,3,2,0,5,40,40,120,1',
        'Style: Caption,Arial,44,&H00FFFFFF,&H0000FFFF,&H00000000,&HB0000000,-1,0,0,0,100,100,0,0,3,3,0,2,60,60,120,1',
        '[Events]',
        'Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text',
        ...events,
      ].join('\n');
      fs.writeFileSync(assPath, assContent, 'utf8');
      const escAssPath = assPath.replace(/\\/g, '/').replace(/:/g, '\\:').replace(/'/g, "\\'");
      vf += `,ass='${escAssPath}'`;
    }
    execFileSync(
      ffmpegBin,
      [
        '-y',
        '-i',
        filePath,
        '-vf',
        vf,
        '-c:v',
        'libx264',
        '-preset',
        'veryfast',
        '-pix_fmt',
        'yuv420p',
        '-an',
        normPath,
      ],
      { stdio: 'pipe', shell: false }
    );
    normalizedShots.push(normPath);
  }

  let resolvedNarrationWav = '';
  let narrationEvidence = 'NONE';
  let totalVoiceSec = 0;
  if (narrationWavPath) {
    const info = inspectWavFile(narrationWavPath);
    resolvedNarrationWav = narrationWavPath;
    totalVoiceSec = Number(info.durationSec || 0);
    narrationEvidence = `Pre-synthesized narration WAV (${info.durationSec}s, ${info.sampleRate}Hz)`;
  } else if (cleanLines.length > 0) {
    const piper = new PiperTtsAdapter();
    try {
      const alignedInputs = [];
      const filterParts = [];
      let modelUsed = 'en_US-libritts_r-medium.onnx';
      for (let i = 0; i < cleanLines.length; i++) {
        const lineObj = cleanLines[i];
        const sceneWav = path.join(workDir, `${episodeId}_scene_${i}.wav`);
        const ttsRes = piper.synthesizeToWav({
          text: lineObj.text,
          profileKey: 'mayurix_narrative',
          speakerId: lineObj.speakerId ?? (i % 2 === 0 ? 0 : 12),
          outputPath: sceneWav,
        });
        modelUsed = ttsRes.modelUsed;
        totalVoiceSec += Number(ttsRes.durationSec || 0);
        const delayMs = shotStartMs[i] ?? Math.round(i * 6000);
        alignedInputs.push('-i', sceneWav);
        filterParts.push(`[${i}:a]aresample=44100,adelay=${delayMs}|${delayMs},volume=1.0[v${i}]`);
      }
      const ttsWavOut = path.join(workDir, `${episodeId}_narration.wav`);
      if (cleanLines.length === 1) {
        fs.copyFileSync(path.join(workDir, `${episodeId}_scene_0.wav`), ttsWavOut);
      } else {
        const mixInputs = cleanLines.map((_, i) => `[v${i}]`).join('');
        execFileSync(
          ffmpegBin,
          [
            '-y',
            ...alignedInputs,
            '-filter_complex',
            `${filterParts.join(';')};${mixInputs}amix=inputs=${cleanLines.length}:duration=longest:normalize=0[vout]`,
            '-map',
            '[vout]',
            ttsWavOut,
          ],
          { stdio: 'pipe', shell: false }
        );
      }
      resolvedNarrationWav = ttsWavOut;
      narrationEvidence = `Piper Multi-Speaker TTS (${modelUsed}, ${cleanLines.length} synced scenes, ${totalVoiceSec.toFixed(1)}s)`;
    } catch (err) {
      throw new Error(`TTS_ENGINE_OR_MODEL_MISSING: ${(err && err.message) || 'Piper TTS unavailable'}`);
    }
  }

  const concatListPath = path.join(workDir, 'concat.txt');
  fs.writeFileSync(
    concatListPath,
    normalizedShots.map((p) => `file '${p.replace(/\\/g, '/').replace(/'/g, "'\\''")}'`).join('\n'),
    'utf8'
  );

  const suspenseWav = path.join(workDir, `${episodeId}_suspense.wav`);
  generateSuspenseAudioWav(Math.max(10, totalDuration), suspenseWav);

  if (resolvedNarrationWav) {
    execFileSync(
      ffmpegBin,
      [
        '-y',
        '-f',
        'concat',
        '-safe',
        '0',
        '-i',
        concatListPath,
        '-i',
        resolvedNarrationWav,
        '-i',
        suspenseWav,
        '-filter_complex',
        '[1:a]aresample=44100,volume=1.0[narr];[2:a]aresample=44100,volume=0.24[bgm];[narr][bgm]amix=inputs=2:duration=longest:dropout_transition=2:normalize=0[aout]',
        '-map',
        '0:v:0',
        '-map',
        '[aout]',
        '-c:v',
        'copy',
        '-c:a',
        'aac',
        '-b:a',
        '128k',
        '-shortest',
        '-movflags',
        '+faststart',
        outputPath,
      ],
      { stdio: 'pipe', shell: false }
    );
  } else {
    execFileSync(
      ffmpegBin,
      [
        '-y',
        '-f',
        'concat',
        '-safe',
        '0',
        '-i',
        concatListPath,
        '-i',
        suspenseWav,
        '-map',
        '0:v:0',
        '-map',
        '1:a:0',
        '-c:v',
        'copy',
        '-c:a',
        'aac',
        '-b:a',
        '128k',
        '-shortest',
        '-movflags',
        '+faststart',
        outputPath,
      ],
      { stdio: 'pipe', shell: false }
    );
  }

  const finalProbe = probeMediaWithFfprobe(outputPath, ffprobeBin);
  const finalBytes = fs.readFileSync(outputPath);
  const sha256Digest = crypto.createHash('sha256').update(finalBytes).digest('hex');

  // Generate Poster-Grade Episode Thumbnail (_THUMBNAIL.png) from Shot 1
  let thumbnailPath = '';
  let thumbnailAssetKey = '';
  try {
    const thumbFile = path.join(path.dirname(outputPath), `${episodeId}_THUMBNAIL.png`);
    const thumbAss = path.join(workDir, `${episodeId}_thumb.ass`);
    const safePosterTitle = (cleanTitle || episodeId).replace(/[\r\n{}]/g, ' ');
    const thumbAssContent = [
      '[Script Info]',
      'ScriptType: v4.00+',
      'PlayResX: 1080',
      'PlayResY: 1920',
      'WrapStyle: 1',
      '[V4+ Styles]',
      'Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding',
      'Style: Poster,Arial,74,&H00FFFFFF,&H0000FFFF,&H00000000,&HC0000000,-1,0,0,0,100,100,1,0,3,4,2,2,60,60,220,1',
      '[Events]',
      'Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text',
      `Dialogue: 0,0:00:00.00,0:00:05.00,Poster,,0,0,0,,{\\an2\\pos(540,1560)}${safePosterTitle}`,
    ].join('\n');
    fs.writeFileSync(thumbAss, thumbAssContent, 'utf8');
    const escThumbAss = thumbAss.replace(/\\/g, '/').replace(/:/g, '\\:').replace(/'/g, "\\'");
    execFileSync(
      ffmpegBin,
      [
        '-y',
        '-ss',
        '1.0',
        '-i',
        normalizedShots[0] || shotFiles[0],
        '-vframes',
        '1',
        '-vf',
        `scale=1080:1920:force_original_aspect_ratio=decrease,pad=1080:1920:(ow-iw)/2:(oh-ih)/2,ass='${escThumbAss}'`,
        thumbFile,
      ],
      { stdio: 'pipe', shell: false }
    );
    if (fs.existsSync(thumbFile) && fs.statSync(thumbFile).size > 1000) {
      thumbnailPath = thumbFile;
      thumbnailAssetKey = path.basename(thumbFile);
    }
  } catch {
    // Thumbnail generation is best-effort; never block episode assembly if draw/ass fails
  }

  const spokenCoverageRatio =
    finalProbe.durationSec > 0 ? Number((totalVoiceSec / finalProbe.durationSec).toFixed(2)) : 0;

  return {
    episodeId,
    finalAssetKey: path.basename(outputPath),
    outputPath,
    thumbnailPath,
    thumbnailAssetKey,
    spokenCoverageRatio,
    sha256Digest,
    byteSize: finalBytes.length,
    durationSec: Number(finalProbe.durationMs ? finalProbe.durationMs / 1000 : totalDuration),
    audioPresent: Boolean(finalProbe.hasAudio || finalProbe.codecAudio),
    narrationPresent: Boolean(resolvedNarrationWav),
    titleOrCaptionsPresent: Boolean(cleanTitle),
    narrationEvidence,
    titleCaptionEvidence: cleanTitle ? `FFmpeg drawtext opening title: "${cleanTitle}"` : 'NONE',
    resolution: `${finalProbe.widthPx || finalProbe.width || 1080}x${finalProbe.heightPx || finalProbe.height || 1920}`,
    ffprobe: finalProbe,
  };
}

function signHmacHeaders(secret, method, urlPath, jobId, rawBody = '') {
  const ts = Math.floor(Date.now() / 1000).toString();
  const nonce = crypto.randomBytes(16).toString('hex');
  const bodySha256 = crypto.createHash('sha256').update(rawBody).digest('hex');
  const sigInput = `${method}|${urlPath}|${jobId}|${ts}|${nonce}|${bodySha256}`;
  const sig = crypto.createHmac('sha256', secret).update(sigInput).digest('hex');
  return {
    'X-Veloryn-Timestamp': ts,
    'X-Veloryn-Nonce': nonce,
    'X-Veloryn-Signature': sig,
  };
}

export function parseAndValidateAssemblyInputs({ episodeTitle, narrationLinesJson }) {
  const cleanTitle = typeof episodeTitle === 'string' ? episodeTitle.trim() : '';
  if (!cleanTitle) {
    throw new Error('EPISODE_TITLE_MISSING: EPISODE_TITLE input is required for EPISODE_ASSEMBLE.');
  }
  if (cleanTitle.length > 120) {
    throw new Error('EPISODE_TITLE_TOO_LONG: EPISODE_TITLE exceeds 120 characters.');
  }
  if (typeof narrationLinesJson !== 'string' || !narrationLinesJson.trim()) {
    throw new Error('EPISODE_NARRATION_SCRIPT_MISSING: NARRATION_LINES_JSON input is required for EPISODE_ASSEMBLE.');
  }
  let parsed;
  try {
    parsed = JSON.parse(narrationLinesJson);
  } catch {
    throw new Error('INVALID_NARRATION_LINES_JSON: NARRATION_LINES_JSON must be valid JSON.');
  }
  if (!Array.isArray(parsed) || parsed.length === 0) {
    throw new Error('EPISODE_NARRATION_SCRIPT_MISSING: NARRATION_LINES_JSON must be a non-empty array of strings.');
  }
  if (parsed.length > 20) {
    throw new Error('NARRATION_INPUT_SIZE_EXCEEDED: At most 20 narration lines allowed.');
  }
  const cleanLines = parsed.map((item) => {
    if (typeof item === 'string') {
      const trimmed = item.trim();
      if (!trimmed) {
        throw new Error('EMPTY_NARRATION_LINE: Narration lines must be non-empty.');
      }
      if (trimmed.length > 1200) {
        throw new Error('NARRATION_INPUT_SIZE_EXCEEDED: Individual narration line exceeds 1200 characters.');
      }
      return trimmed;
    }
    if (item && typeof item === 'object' && typeof item.text === 'string') {
      const trimmed = item.text.trim();
      if (!trimmed) {
        throw new Error('EMPTY_NARRATION_LINE: Narration lines must be non-empty.');
      }
      if (trimmed.length > 1200) {
        throw new Error('NARRATION_INPUT_SIZE_EXCEEDED: Individual narration line exceeds 1200 characters.');
      }
      return {
        text: trimmed,
        speakerId: typeof item.speakerId === 'number' && Number.isFinite(item.speakerId) ? item.speakerId : 0,
      };
    }
    throw new Error('INVALID_NARRATION_LINES_JSON: Each narration line must be a string or { text, speakerId }.');
  });
  const totalChars = cleanLines.reduce((acc, l) => acc + (typeof l === 'string' ? l.length : l.text.length), 0);
  if (totalChars > 4000) {
    throw new Error('NARRATION_INPUT_SIZE_EXCEEDED: Total narration length exceeds 4000 characters.');
  }
  return { episodeTitle: cleanTitle, narrationLines: cleanLines };
}

async function main() {
  const jobId = process.env.JOB_ID || `OFFLAPTOP-${Date.now()}`;
  const businessUnitId = process.env.BUSINESS_UNIT_ID || 'MAYURIX';
  const episodeId = process.env.EPISODE_ID || 'EP-OFFLAPTOP-01';
  const correlationId = process.env.CORRELATION_ID || `CORR-${jobId}`;
  const callbackUrl = process.env.CALLBACK_URL || '';
  const callbackSecret = process.env.RENDER_CALLBACK_SECRET || '';
  const jobType = process.env.JOB_TYPE || 'ENGINEERING_OFF_LAPTOP_ACCEPTANCE';
  const shotAssetKeys = JSON.parse(process.env.SHOT_ASSET_KEYS_JSON || '[]');
  const apiBase = callbackUrl ? new URL(callbackUrl).origin : '';

  const ephemeralRoot = fs.mkdtempSync(path.join(os.tmpdir(), `veloryn-job-${jobId}-`));
  const artifactOutDir = path.resolve(process.cwd(), 'artifacts_media_offlaptop', jobId);
  fs.mkdirSync(artifactOutDir, { recursive: true });

  try {
    let payload;
    if (jobType === 'EPISODE_ASSEMBLE' && apiBase && callbackSecret && shotAssetKeys.length > 0) {
      const validatedInputs = parseAndValidateAssemblyInputs({
        episodeTitle: process.env.EPISODE_TITLE,
        narrationLinesJson: process.env.NARRATION_LINES_JSON,
      });
      const downloadedShots = [];
      const expectedHashes = [];
      for (const assetKey of shotAssetKeys) {
        const mediaPath = `/api/v1/cloud/media/${encodeURIComponent(assetKey)}`;
        const res = await fetch(`${apiBase}${mediaPath}`, {
          method: 'GET',
          headers: signHmacHeaders(callbackSecret, 'GET', mediaPath, assetKey, ''),
        });
        if (!res.ok) throw new Error(`Failed to retrieve shot ${assetKey}: HTTP ${res.status}`);
        const buf = Buffer.from(await res.arrayBuffer());
        const localPath = path.join(ephemeralRoot, assetKey);
        fs.writeFileSync(localPath, buf);
        downloadedShots.push(localPath);
        expectedHashes.push(res.headers.get('X-Veloryn-Sha256') || '');
      }

      const finalFile = path.join(artifactOutDir, `${episodeId}_FINAL.mp4`);
      const assembled = assembleEpisodeOffLaptop({
        episodeId,
        episodeTitle: validatedInputs.episodeTitle,
        narrationLines: validatedInputs.narrationLines,
        shotFiles: downloadedShots,
        expectedHashes,
        outputPath: finalFile,
        workDir: ephemeralRoot,
      });

      const finalBytes = fs.readFileSync(finalFile);
      const chunkSize = 384 * 1024;
      const chunkCount = Math.max(1, Math.ceil(finalBytes.length / chunkSize));
      const chunkPath = '/api/v1/cloud/media/chunk';
      for (let idx = 0; idx < chunkCount; idx++) {
        const slice = finalBytes.subarray(idx * chunkSize, (idx + 1) * chunkSize);
        const chunkBody = JSON.stringify({
          assetKey: assembled.finalAssetKey,
          episodeId,
          shotId: 'FINAL',
          mimeType: 'video/mp4',
          byteLength: finalBytes.length,
          sha256: assembled.sha256Digest,
          chunkCount,
          chunkIndex: idx,
          dataBase64: slice.toString('base64'),
        });
        const upRes = await fetch(`${apiBase}${chunkPath}`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            ...signHmacHeaders(callbackSecret, 'POST', chunkPath, assembled.finalAssetKey, chunkBody),
          },
          body: chunkBody,
        });
        if (!upRes.ok) throw new Error(`Chunk upload ${idx} failed: HTTP ${upRes.status}`);
      }

      if (assembled.thumbnailPath && assembled.thumbnailAssetKey && fs.existsSync(assembled.thumbnailPath)) {
        const thumbBytes = fs.readFileSync(assembled.thumbnailPath);
        const thumbSha = crypto.createHash('sha256').update(thumbBytes).digest('hex');
        const thumbBody = JSON.stringify({
          assetKey: assembled.thumbnailAssetKey,
          episodeId,
          shotId: 'THUMBNAIL',
          mimeType: 'image/png',
          byteLength: thumbBytes.length,
          sha256: thumbSha,
          chunkCount: 1,
          chunkIndex: 0,
          dataBase64: thumbBytes.toString('base64'),
        });
        await fetch(`${apiBase}${chunkPath}`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            ...signHmacHeaders(callbackSecret, 'POST', chunkPath, assembled.thumbnailAssetKey, thumbBody),
          },
          body: thumbBody,
        }).catch(() => null);
      }

      payload = {
        jobId,
        businessUnitId,
        correlationId,
        status: 'succeeded',
        outputUri: `/api/v1/media/assets/${assembled.finalAssetKey}`,
        finalAssetKey: assembled.finalAssetKey,
        thumbnailAssetKey: assembled.thumbnailAssetKey || undefined,
        spokenCoverageRatio: assembled.spokenCoverageRatio,
        outputSha256: assembled.sha256Digest,
        byteSize: assembled.byteSize,
        durationSec: assembled.durationSec,
        audioPresent: assembled.audioPresent,
        narrationPresent: assembled.narrationPresent,
        titleOrCaptionsPresent: assembled.titleOrCaptionsPresent,
        narrationEvidence: assembled.narrationEvidence,
        titleCaptionEvidence: assembled.titleCaptionEvidence,
        resolution: assembled.resolution,
        ffprobeVerified: true,
      };
    } else {
      const framePath = path.join(ephemeralRoot, 'frame.png');
      renderProceduralCardPng({
        brandTemplate: businessUnitId === 'SKANDORA' ? 'skandora_vertical_v1' : 'mayurix_vertical_v1',
        headline: `VELORYN OFF-LAPTOP`,
        subtext: `${businessUnitId} / ${episodeId}`,
        outputPath: framePath,
      });

      const outMp4 = path.join(artifactOutDir, `${episodeId}_offlaptop_fixture.mp4`);
      const renderRes = await renderCinematicEpisodeFromTimeline(
        {
          episodeId,
          businessUnitId,
          videoShots: [
            {
              shotId: 'SH-01',
              fallbackImagePath: framePath,
              durationSec: 2.0,
              captionText: 'Off-laptop cloud runner verification fixture.',
            },
          ],
          voiceTracks: [],
          musicTracks: [],
          ambienceTracks: [],
          sfxTracks: [],
        },
        { workDir: ephemeralRoot, outputPath: outMp4 }
      );

      payload = {
        jobId,
        businessUnitId,
        correlationId,
        status: 'succeeded',
        outputUri: `github-artifact://veloryn-media-${jobId}/${path.basename(outMp4)}`,
        outputSha256: renderRes.sha256Digest,
        byteSize: renderRes.byteSize,
      };
    }

    if (callbackUrl && callbackSecret) {
      const rawBody = JSON.stringify(payload);
      const cbPath = '/api/v1/cloud/runner/callback';
      const cbRes = await fetch(callbackUrl, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...signHmacHeaders(callbackSecret, 'POST', cbPath, jobId, rawBody),
        },
        body: rawBody,
      });
      if (!cbRes.ok) {
        throw new Error(`Callback failed with HTTP ${cbRes.status}`);
      }
    }

    console.log(JSON.stringify({ ok: true, jobId, sha256Digest: payload.outputSha256, byteSize: payload.byteSize }));
  } finally {
    fs.rmSync(ephemeralRoot, { recursive: true, force: true });
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((err) => {
    console.error(err);
    process.exit(1);
  });
}
