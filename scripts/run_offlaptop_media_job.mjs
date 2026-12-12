/**
 * Veloryn Group — Off-Laptop Media Compute Runner (MVP-2C)
 * Runs on GitHub Actions ubuntu-latest (or any cloud Linux container) with zero laptop dependency.
 * Uses uniquely namespaced ephemeral OS temp workspace and cleans up after execution.
 */

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { renderCinematicEpisodeFromTimeline } from './ffmpeg_renderer.mjs';
import { renderProceduralCardPng } from './render_assets.mjs';

async function main() {
  const jobId = process.env.JOB_ID || `OFFLAPTOP-${Date.now()}`;
  const businessUnitId = process.env.BUSINESS_UNIT_ID || 'MAYURIX';
  const episodeId = process.env.EPISODE_ID || 'EP-OFFLAPTOP-01';
  const correlationId = process.env.CORRELATION_ID || `CORR-${jobId}`;
  const callbackUrl = process.env.CALLBACK_URL || '';
  const callbackSecret = process.env.RENDER_CALLBACK_SECRET || '';

  // Ephemeral uniquely namespaced temp directory (no C:\Users\... dependency)
  const ephemeralRoot = fs.mkdtempSync(path.join(os.tmpdir(), `veloryn-job-${jobId}-`));
  const artifactOutDir = path.resolve(process.cwd(), 'artifacts_media_offlaptop', jobId);
  fs.mkdirSync(artifactOutDir, { recursive: true });

  try {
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

    const payload = {
      jobId,
      businessUnitId,
      correlationId,
      status: 'succeeded',
      outputUri: `github-artifact://veloryn-media-${jobId}/${path.basename(outMp4)}`,
      outputSha256: renderRes.sha256Digest,
      byteSize: renderRes.byteSize,
    };

    if (callbackUrl && callbackSecret) {
      const rawBody = JSON.stringify(payload);
      const ts = Math.floor(Date.now() / 1000).toString();
      const nonce = crypto.randomBytes(16).toString('hex');
      const bodySha256 = crypto.createHash('sha256').update(rawBody).digest('hex');
      const sigInput = `POST|/api/v1/cloud/runner/callback|${jobId}|${ts}|${nonce}|${bodySha256}`;
      const sig = crypto.createHmac('sha256', callbackSecret).update(sigInput).digest('hex');

      const cbRes = await fetch(callbackUrl, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Veloryn-Timestamp': ts,
          'X-Veloryn-Nonce': nonce,
          'X-Veloryn-Signature': sig,
        },
        body: rawBody,
      });
      if (!cbRes.ok) {
        throw new Error(`Callback failed with HTTP ${cbRes.status}`);
      }
    }

    console.log(JSON.stringify({ ok: true, jobId, sha256Digest: renderRes.sha256Digest, byteSize: renderRes.byteSize }));
  } finally {
    fs.rmSync(ephemeralRoot, { recursive: true, force: true });
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
