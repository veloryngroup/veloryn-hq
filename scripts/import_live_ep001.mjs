/**
 * One-time idempotent import of canonical MVP-4 MAYURIX-EP001 state & media
 * into live veloryn-api D1 (veloryn-staging-d1).
 *
 * Usage:
 *   $env:VELORYN_SESSION_TOKEN = "<your Founder session token from Portal>"
 *   node scripts/import_live_ep001.mjs
 */

import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

const apiBase = process.env.VELORYN_API_BASE || 'https://veloryn-api.veloryn-hq.workers.dev';
const sessionToken = process.env.VELORYN_SESSION_TOKEN?.trim();
if (!sessionToken) {
  console.error('MISSING_VELORYN_SESSION_TOKEN: Set $env:VELORYN_SESSION_TOKEN from your signed-in Founder Portal session.');
  process.exit(1);
}

const r2PkgPath = path.resolve('../scratch/mvp4_r2/MAYURIX_EP001_R2_PACKAGE.json');
const sh01Mp4Path = path.resolve('../scratch/mvp4_fal_pilot/MAYURIX-EP001_SH-01.mp4');
const r2Pkg = JSON.parse(fs.readFileSync(r2PkgPath, 'utf8'));

async function uploadMediaFile(assetKey, shotId, mimeType, filePath) {
  const bytes = fs.readFileSync(filePath);
  const sha256 = crypto.createHash('sha256').update(bytes).digest('hex');
  const CHUNK_SIZE = 384 * 1024;
  const chunkCount = Math.max(1, Math.ceil(bytes.length / CHUNK_SIZE));
  for (let i = 0; i < chunkCount; i++) {
    const slice = bytes.subarray(i * CHUNK_SIZE, (i + 1) * CHUNK_SIZE);
    const res = await fetch(`${apiBase}/api/v1/founder/media/assets/chunk`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${sessionToken}`,
      },
      body: JSON.stringify({
        assetKey,
        episodeId: 'MAYURIX-EP001',
        shotId,
        mimeType,
        byteLength: bytes.length,
        sha256,
        chunkCount,
        chunkIndex: i,
        dataBase64: slice.toString('base64'),
      }),
    });
    if (!res.ok) {
      throw new Error(`Chunk upload failed (${assetKey} #${i}): HTTP ${res.status} ${await res.text()}`);
    }
  }
  console.log(`[UPLOADED] ${assetKey} (${bytes.length} bytes, ${chunkCount} chunks, sha256=${sha256})`);
  return sha256;
}

async function main() {
  const sh01VideoSha = await uploadMediaFile('MAYURIX-EP001_SH-01.mp4', 'SH-01', 'video/mp4', sh01Mp4Path);
  const kfShas = {};
  for (const sid of ['SH-01', 'SH-02', 'SH-03', 'SH-04']) {
    kfShas[sid] = await uploadMediaFile(
      `MAYURIX-EP001_${sid}.jpg`,
      sid,
      'image/jpeg',
      path.resolve(`../scratch/mvp4_r2/assets/MAYURIX-EP001_${sid}.jpg`)
    );
  }

  const objectiveId = 'OBJ-MAYURIX-1797072954436-OIN';
  const payload = {
    episodeId: 'MAYURIX-EP001',
    title: r2Pkg.title || 'Echoes of Eternity',
    objectiveId,
    founderObjective:
      'Create the first original Mayurix Worlds short cinematic episode for a global audience. Use approved RM0 capabilities wherever possible and escalate to Founder before paid cinematic generation.',
    story: { title: r2Pkg.title || 'Echoes of Eternity', genre: 'Fantasy Drama' },
    script: r2Pkg.voiceRequirements?.lines || [],
    canonSummary: { character: 'Emma', object: 'Echo Crystal', world: 'Elyria Forest Sanctuary Library' },
    shots: [
      {
        shotId: 'SH-01',
        status: 'FOUNDER_APPROVED',
        narrativePurpose: 'Establishment / Discovery Setup',
        keyframeAssetKey: 'MAYURIX-EP001_SH-01.jpg',
        keyframeSha256: kfShas['SH-01'],
        videoAssetKey: 'MAYURIX-EP001_SH-01.mp4',
        videoSha256: sh01VideoSha,
        providerRequestId: '01a26fa2-c60b-7220-be4a-256ed2b3ea7f',
        resolution: '768x1344',
        durationSec: 6.58,
        estimatedCostUsd: 0.24,
        estimatedCostSen: 108,
        actualCostUsd: 0.24,
        actualCostSen: 108,
        technicalQaStatus: 'PASS',
        founderQaStatus: 'APPROVED',
      },
      ...['SH-02', 'SH-03', 'SH-04'].map((sid) => ({
        shotId: sid,
        status: 'WAITING_FOR_FOUNDER_RELEASE',
        narrativePurpose:
          sid === 'SH-02' ? 'Discovery / Character Beat' : sid === 'SH-03' ? 'Interaction / Escalation' : 'Payoff / Cliffhanger',
        keyframeAssetKey: `MAYURIX-EP001_${sid}.jpg`,
        keyframeSha256: kfShas[sid],
        resolution: '768P',
        durationSec: 6,
        estimatedCostUsd: 0.24,
        estimatedCostSen: 108,
        actualCostUsd: 0,
        actualCostSen: 0,
        technicalQaStatus: 'PENDING',
        founderQaStatus: 'PENDING',
      })),
    ],
    tasks: [
      { taskId: `${objectiveId}-T01`, assignedAgentId: 'AG-CREAT-001', taskType: 'creative_concepts_and_story', instruction: 'Develop 3 concepts and author Echoes of Eternity story & script.', status: 'COMPLETED', handoffTarget: 'AG-HIST-001' },
      { taskId: `${objectiveId}-T02`, assignedAgentId: 'AG-HIST-001', taskType: 'script_and_director_plan', instruction: 'Author Emma/Crystal/World canon and 4-shot Director plan.', status: 'COMPLETED', handoffTarget: 'AG-PROD-001' },
      { taskId: `${objectiveId}-T03`, assignedAgentId: 'AG-PROD-001', taskType: 'production_review_prep', instruction: 'Generate RM0 FLUX.2 Klein keyframes & complete SH-01 fal/MiniMax pilot.', status: 'COMPLETED', handoffTarget: 'AG-QA-001' },
      { taskId: `${objectiveId}-T04`, assignedAgentId: 'AG-QA-001', taskType: 'creative_and_continuity_qa', instruction: 'Verify SH-01 Technical QA PASS & Founder Visual QA APPROVED; gate SH-02..04.', status: 'COMPLETED', handoffTarget: 'founder' },
    ],
    handoffs: [
      { handoffId: 'HND-EP001-HIST-01', taskId: `${objectiveId}-T01`, senderAgentId: 'AG-CREAT-001', receiverAgentId: 'AG-HIST-001', outputReference: 'Echoes of Eternity Story & Script', reason: 'Concept C1 selected', expectedNextAction: 'Author Director Shot Plan & Canon' },
      { handoffId: 'HND-EP001-HIST-02', taskId: `${objectiveId}-T02`, senderAgentId: 'AG-HIST-001', receiverAgentId: 'AG-PROD-001', outputReference: 'MAYURIX-EP001 Shot Plan + Canon', reason: 'Canon & shot plan approved', expectedNextAction: 'Generate keyframes & SH-01 I2V pilot' },
      { handoffId: 'HND-EP001-HIST-03', taskId: `${objectiveId}-T03`, senderAgentId: 'AG-PROD-001', receiverAgentId: 'AG-QA-001', outputReference: 'MAYURIX-EP001_SH-01.mp4', reason: 'SH-01 generated on fal/MiniMax', expectedNextAction: 'Run Technical QA & escalate SH-02 release' },
    ],
  };

  const res = await fetch(`${apiBase}/api/v1/founder/episodes/import-ep001`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${sessionToken}`,
    },
    body: JSON.stringify(payload),
  });
  const body = await res.json();
  if (!res.ok) {
    throw new Error(`Import failed: HTTP ${res.status} ${JSON.stringify(body)}`);
  }
  console.log('IMPORT_EP001_SUCCESS:', JSON.stringify(body));
}

main().catch((err) => {
  console.error('IMPORT_ERROR:', err);
  process.exit(1);
});
