/**
 * Veloryn Group - MVP-2B Real Visual Asset & Procedural Graphics Engine
 *
 * - Validates local PNG/JPEG assets by magic bytes, extension, size, filename, and SHA-256.
 * - Downloads external assets safely (HTTPS-only, domain allowlist, DNS/IP anti-SSRF,
 *   redirect cap + destination re-validation, byte limit, timeout, magic bytes, SHA-256).
 * - Renders distinct Mayurix (cinematic storytelling) and Skandora (clean TikTok commerce)
 *   1080x1920 PNG cards via @resvg/resvg-js (MPL-2.0, zero browser dependency).
 */

import crypto from 'node:crypto';
import dns from 'node:dns/promises';
import fs from 'node:fs';
import path from 'node:path';
import { Resvg } from '@resvg/resvg-js';
import {
  APPROVED_EXTERNAL_MEDIA_DOMAINS,
  MAX_EXTERNAL_ASSET_BYTES,
} from '../dist/apps/api/src/render_jobs.js';

export const ALLOWED_IMAGE_MIMES = ['image/png', 'image/jpeg'];
const MAX_REDIRECTS = 3;
const DOWNLOAD_TIMEOUT_MS = 15000;

export function assertSafeFilename(filename) {
  const clean = String(filename || '').trim();
  if (!clean || clean.length > 128 || clean.includes('..') || !/^[a-zA-Z0-9._-]+$/.test(clean)) {
    throw new Error(`UNSAFE_FILENAME: "${filename}" failed strict filename validation.`);
  }
  return clean;
}

export function resolveWorkspacePath(workspaceRoot, ...segments) {
  const rootReal = fs.realpathSync(workspaceRoot);
  for (const seg of segments) {
    const s = String(seg || '');
    if (!s || s.includes('\0') || s.includes('..') || path.isAbsolute(s)) {
      throw new Error(`PATH_TRAVERSAL_REJECTED: Unsafe workspace segment "${s}".`);
    }
  }
  const target = path.resolve(rootReal, ...segments);
  if (target !== rootReal && !target.startsWith(`${rootReal}${path.sep}`)) {
    throw new Error(`PATH_TRAVERSAL_REJECTED: Target "${target}" escapes workspace "${rootReal}".`);
  }
  if (fs.existsSync(target)) {
    const realTarget = fs.realpathSync(target);
    if (realTarget !== rootReal && !realTarget.startsWith(`${rootReal}${path.sep}`)) {
      throw new Error(`SYMLINK_ESCAPE_REJECTED: Real path "${realTarget}" escapes workspace.`);
    }
  }
  return target;
}

export function initRenderWorkspace(baseWorkDir, jobId) {
  const safeJobId = assertSafeFilename(jobId);
  fs.mkdirSync(baseWorkDir, { recursive: true });
  const jobDir = path.join(fs.realpathSync(baseWorkDir), safeJobId);
  const dirs = ['assets', 'audio', 'captions', 'intermediate', 'output'];
  fs.mkdirSync(jobDir, { recursive: true });
  for (const d of dirs) {
    fs.mkdirSync(path.join(jobDir, d), { recursive: true });
  }
  return {
    jobDir,
    assetsDir: path.join(jobDir, 'assets'),
    audioDir: path.join(jobDir, 'audio'),
    captionsDir: path.join(jobDir, 'captions'),
    intermediateDir: path.join(jobDir, 'intermediate'),
    outputDir: path.join(jobDir, 'output'),
  };
}

export function cleanupRenderWorkspace(jobDir) {
  if (jobDir && fs.existsSync(jobDir)) {
    fs.rmSync(jobDir, { recursive: true, force: true });
  }
}

export function inspectImageMagicBytes(buf) {
  if (!Buffer.isBuffer(buf) || buf.length < 12) {
    return null;
  }
  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    buf[0] === 0x89 &&
    buf[1] === 0x50 &&
    buf[2] === 0x4e &&
    buf[3] === 0x47 &&
    buf[4] === 0x0d &&
    buf[5] === 0x0a &&
    buf[6] === 0x1a &&
    buf[7] === 0x0a
  ) {
    let width = null;
    let height = null;
    if (buf.length >= 24 && buf.toString('ascii', 12, 16) === 'IHDR') {
      width = buf.readUInt32BE(16);
      height = buf.readUInt32BE(20);
    }
    return { mimeType: 'image/png', width, height };
  }
  // JPEG: FF D8 FF
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) {
    return { mimeType: 'image/jpeg', width: null, height: null };
  }
  return null;
}

export function validateLocalImageAsset(filePath, expectedMime = null, expectedSha256 = null) {
  const filename = assertSafeFilename(path.basename(filePath));
  const ext = path.extname(filename).toLowerCase();
  if (!['.png', '.jpg', '.jpeg'].includes(ext)) {
    throw new Error(`UNSUPPORTED_EXTENSION: "${ext}" is not an allowed image extension (.png, .jpg, .jpeg).`);
  }
  if (!fs.existsSync(filePath)) {
    throw new Error(`ASSET_NOT_FOUND: ${filePath}`);
  }
  const stat = fs.statSync(filePath);
  if (stat.size <= 0 || stat.size > MAX_EXTERNAL_ASSET_BYTES) {
    throw new Error(`INVALID_ASSET_SIZE: ${stat.size} bytes (max ${MAX_EXTERNAL_ASSET_BYTES}).`);
  }

  const buf = fs.readFileSync(filePath);
  const magic = inspectImageMagicBytes(buf);
  if (!magic || !ALLOWED_IMAGE_MIMES.includes(magic.mimeType)) {
    throw new Error('INVALID_MAGIC_BYTES: File content is not a valid PNG or JPEG image.');
  }
  if ((ext === '.png' && magic.mimeType !== 'image/png') || ((ext === '.jpg' || ext === '.jpeg') && magic.mimeType !== 'image/jpeg')) {
    throw new Error(`MIME_EXTENSION_MISMATCH: Extension "${ext}" does not match magic bytes "${magic.mimeType}".`);
  }
  if (expectedMime && magic.mimeType !== expectedMime) {
    throw new Error(`UNSUPPORTED_MIME: Expected "${expectedMime}", detected "${magic.mimeType}".`);
  }

  const sha256Digest = crypto.createHash('sha256').update(buf).digest('hex');
  if (expectedSha256 && sha256Digest.toLowerCase() !== expectedSha256.toLowerCase()) {
    throw new Error(`SHA256_MISMATCH: Expected ${expectedSha256}, got ${sha256Digest}.`);
  }

  return {
    filename,
    mimeType: magic.mimeType,
    byteSize: buf.byteLength,
    width: magic.width,
    height: magic.height,
    sha256Digest,
    filePath,
  };
}

export function isPrivateOrReservedIp(ip) {
  const clean = String(ip || '').toLowerCase().trim();
  if (!clean) return true;
  if (clean === '::1' || clean === '::' || clean.startsWith('fc') || clean.startsWith('fd') || clean.startsWith('fe80:')) {
    return true;
  }
  const v4 = clean.startsWith('::ffff:') ? clean.slice(7) : clean;
  const m = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(v4);
  if (m) {
    const [a, b] = [Number(m[1]), Number(m[2])];
    if (
      a === 0 ||
      a === 10 ||
      a === 127 ||
      (a === 100 && b >= 64 && b <= 127) ||
      (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 168) ||
      a >= 224
    ) {
      return true;
    }
  }
  return false;
}

export async function assertSafeRemoteUrl(rawUrl, options = {}) {
  const allowedDomains = options.allowedDomains || APPROVED_EXTERNAL_MEDIA_DOMAINS;
  let parsed;
  try {
    parsed = new URL(String(rawUrl || '').trim());
  } catch {
    throw new Error('INVALID_EXTERNAL_URL: Must be a valid URL.');
  }
  if (parsed.protocol !== 'https:') {
    throw new Error(`INSECURE_PROTOCOL: Only https:// is allowed, got "${parsed.protocol}".`);
  }
  const host = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (
    host === 'localhost' ||
    host.endsWith('.localhost') ||
    host.endsWith('.local') ||
    host === 'metadata.google.internal' ||
    isPrivateOrReservedIp(host)
  ) {
    throw new Error(`SSRF_BLOCKED_HOST: Destination "${host}" is private, loopback, or metadata endpoint.`);
  }
  if (!allowedDomains.includes(host)) {
    throw new Error(`UNAPPROVED_PROVIDER_DOMAIN: "${host}" is not in the approved domain allowlist.`);
  }

  if (!options.skipDnsCheck) {
    const addrs = await dns.lookup(host, { all: true }).catch(() => []);
    if (!addrs || addrs.length === 0) {
      throw new Error(`DNS_RESOLUTION_FAILED: Could not resolve "${host}".`);
    }
    for (const a of addrs) {
      if (isPrivateOrReservedIp(a.address)) {
        throw new Error(`SSRF_BLOCKED_RESOLVED_IP: "${host}" resolved to private/reserved IP ${a.address}.`);
      }
    }
  }
  return parsed;
}

/**
 * Downloads an external asset into the controlled workspace with full SSRF, redirect, size, MIME, and SHA-256 guards.
 */
export async function downloadVerifiedExternalAsset({
  sourceUrl,
  targetDir,
  filename,
  expectedMime = null,
  expectedSha256 = null,
  maxBytes = MAX_EXTERNAL_ASSET_BYTES,
  timeoutMs = DOWNLOAD_TIMEOUT_MS,
  allowedDomains = APPROVED_EXTERNAL_MEDIA_DOMAINS,
  fetchImpl = fetch,
  skipDnsCheck = false,
}) {
  const safeName = assertSafeFilename(filename);
  const destPath = resolveWorkspacePath(targetDir, safeName);

  let currentUrl = sourceUrl;
  let response = null;
  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    await assertSafeRemoteUrl(currentUrl, { allowedDomains, skipDnsCheck });
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      response = await fetchImpl(currentUrl, {
        method: 'GET',
        redirect: 'manual',
        signal: controller.signal,
      });
    } finally {
      clearTimeout(timer);
    }

    if (response.status >= 300 && response.status < 400) {
      const loc = response.headers.get('location');
      if (!loc) throw new Error('REDIRECT_WITHOUT_LOCATION');
      if (hop === MAX_REDIRECTS) throw new Error('TOO_MANY_REDIRECTS');
      currentUrl = new URL(loc, currentUrl).toString();
      continue;
    }
    break;
  }

  if (!response || !response.ok) {
    throw new Error(`EXTERNAL_DOWNLOAD_FAILED: HTTP ${response?.status || 'NO_RESPONSE'}`);
  }

  const contentType = (response.headers.get('content-type') || '').split(';')[0].trim().toLowerCase();
  if (contentType && !ALLOWED_IMAGE_MIMES.includes(contentType)) {
    throw new Error(`UNSUPPORTED_MIME: Header content-type "${contentType}" is not allowed.`);
  }

  const contentLength = Number(response.headers.get('content-length') || 0);
  if (contentLength > maxBytes) {
    throw new Error(`ASSET_TOO_LARGE: Content-Length ${contentLength} exceeds ${maxBytes} bytes.`);
  }

  const chunks = [];
  let total = 0;
  if (response.body) {
    for await (const chunk of response.body) {
      total += chunk.byteLength;
      if (total > maxBytes) {
        throw new Error(`ASSET_TOO_LARGE: Stream exceeded ${maxBytes} bytes.`);
      }
      chunks.push(Buffer.from(chunk));
    }
  } else {
    const ab = await response.arrayBuffer();
    if (ab.byteLength > maxBytes) throw new Error(`ASSET_TOO_LARGE: Body exceeded ${maxBytes} bytes.`);
    chunks.push(Buffer.from(ab));
  }

  const buffer = Buffer.concat(chunks);
  if (buffer.byteLength <= 0) throw new Error('EMPTY_ASSET_DOWNLOADED');

  const magic = inspectImageMagicBytes(buffer);
  if (!magic || !ALLOWED_IMAGE_MIMES.includes(magic.mimeType)) {
    throw new Error('INVALID_MAGIC_BYTES: Downloaded bytes are not valid PNG/JPEG.');
  }
  if (expectedMime && magic.mimeType !== expectedMime) {
    throw new Error(`UNSUPPORTED_MIME: Expected "${expectedMime}", got "${magic.mimeType}".`);
  }

  const sha256Digest = crypto.createHash('sha256').update(buffer).digest('hex');
  if (expectedSha256 && sha256Digest.toLowerCase() !== expectedSha256.toLowerCase()) {
    throw new Error(`SHA256_MISMATCH: Expected ${expectedSha256}, got ${sha256Digest}.`);
  }

  fs.writeFileSync(destPath, buffer);
  return {
    filePath: destPath,
    filename: safeName,
    mimeType: magic.mimeType,
    byteSize: buffer.byteLength,
    sha256Digest,
  };
}

function escapeXml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function wrapLines(text, maxChars = 26, maxLines = 4) {
  const words = String(text || '').trim().split(/\s+/).filter(Boolean);
  const lines = [];
  let current = '';
  for (const w of words) {
    if (!current) {
      current = w;
    } else if (current.length + 1 + w.length <= maxChars) {
      current += ` ${w}`;
    } else {
      lines.push(current);
      current = w;
      if (lines.length >= maxLines - 1) break;
    }
  }
  if (current && lines.length < maxLines) lines.push(current);
  return lines;
}

/**
 * Generates distinct 1080x1920 PNG cards for Mayurix (cinematic) vs Skandora (clean commerce).
 */
export function renderProceduralCardPng({
  brandTemplate,
  cardType = 'scene_card',
  headline,
  subtext = '',
  badge = '',
  specRows = [],
  disclosureText = '',
  outputPath,
}) {
  const safeOutDir = path.dirname(outputPath);
  fs.mkdirSync(safeOutDir, { recursive: true });
  assertSafeFilename(path.basename(outputPath));

  const isSkandora = brandTemplate === 'skandora_vertical_v1';
  const headLines = wrapLines(headline, isSkandora ? 22 : 20, 3);
  const subLines = wrapLines(subtext, 34, 4);

  let svg = '';
  if (!isSkandora) {
    // MAYURIX WORLDS: Cinematic storytelling aesthetic (obsidian -> deep indigo, warm amber gold, atmospheric geometry)
    const headSvg = headLines
      .map(
        (l, idx) =>
          `<text x="540" y="${740 + idx * 88}" text-anchor="middle" fill="#F8FAFC" font-family="Georgia, serif" font-size="72" font-weight="700" letter-spacing="1">${escapeXml(l)}</text>`
      )
      .join('');
    const subSvg = subLines
      .map(
        (l, idx) =>
          `<text x="540" y="${1050 + idx * 54}" text-anchor="middle" fill="#CBD5E1" font-family="Arial, sans-serif" font-size="38">${escapeXml(l)}</text>`
      )
      .join('');

    svg = `<svg xmlns="http://www.w3.org/2000/svg" width="1080" height="1920" viewBox="0 0 1080 1920">
      <defs>
        <linearGradient id="bg" x1="0" y1="0" x2="0.4" y2="1">
          <stop offset="0%" stop-color="#090D1F"/>
          <stop offset="55%" stop-color="#1A1336"/>
          <stop offset="100%" stop-color="#0C1729"/>
        </linearGradient>
        <radialGradient id="glow" cx="50%" cy="42%" r="48%">
          <stop offset="0%" stop-color="#F59E0B" stop-opacity="0.28"/>
          <stop offset="100%" stop-color="#090D1F" stop-opacity="0"/>
        </radialGradient>
      </defs>
      <rect width="1080" height="1920" fill="url(#bg)"/>
      <rect width="1080" height="1920" fill="url(#glow)"/>
      <circle cx="540" cy="780" r="390" fill="none" stroke="#F59E0B" stroke-opacity="0.22" stroke-width="2"/>
      <circle cx="540" cy="780" r="460" fill="none" stroke="#A78BFA" stroke-opacity="0.14" stroke-width="1.5"/>
      <rect x="110" y="180" width="860" height="2" fill="#F59E0B" fill-opacity="0.45"/>
      <text x="540" y="145" text-anchor="middle" fill="#FBBF24" font-family="Arial, sans-serif" font-size="26" font-weight="700" letter-spacing="6">${escapeXml(badge || 'MAYURIX WORLDS')}</text>
      ${cardType === 'cta_card' ? '<rect x="260" y="610" width="560" height="64" rx="32" fill="#F59E0B" fill-opacity="0.18" stroke="#FBBF24" stroke-width="2"/><text x="540" y="652" text-anchor="middle" fill="#FDE68A" font-family="Arial, sans-serif" font-size="28" font-weight="700">FOLLOW FOR PART 2</text>' : ''}
      ${headSvg}
      ${subSvg}
      <rect x="420" y="1690" width="240" height="2" fill="#94A3B8" fill-opacity="0.35"/>
      <text x="540" y="1740" text-anchor="middle" fill="#94A3B8" font-family="Arial, sans-serif" font-size="22" letter-spacing="4">MAYURIX ORIGINAL</text>
    </svg>`;
  } else {
    // SKANDORA PICKS: Clean TikTok commerce & verified dossier spec card aesthetic
    const headSvg = headLines
      .map(
        (l, idx) =>
          `<text x="100" y="${410 + idx * 78}" fill="#0F172A" font-family="Arial, sans-serif" font-size="64" font-weight="800">${escapeXml(l)}</text>`
      )
      .join('');
    const subSvg = subLines
      .map(
        (l, idx) =>
          `<text x="100" y="${680 + idx * 48}" fill="#334155" font-family="Arial, sans-serif" font-size="34">${escapeXml(l)}</text>`
      )
      .join('');
    const rowsSvg = (specRows || [])
      .slice(0, 4)
      .map((r, idx) => {
        const y = 890 + idx * 112;
        return `<rect x="90" y="${y}" width="900" height="92" rx="18" fill="#FFFFFF" stroke="#CBD5E1" stroke-width="2"/>
          <text x="130" y="${y + 56}" fill="#0F766E" font-family="Arial, sans-serif" font-size="30" font-weight="700">${escapeXml(r.label || '')}</text>
          <text x="950" y="${y + 56}" text-anchor="end" fill="#0F172A" font-family="Arial, sans-serif" font-size="30" font-weight="600">${escapeXml(r.value || '')}</text>`;
      })
      .join('');

    const discSvg = disclosureText
      ? `<rect x="80" y="1640" width="920" height="86" rx="14" fill="#0F172A" fill-opacity="0.90"/>
         <text x="540" y="1694" text-anchor="middle" fill="#A7F3D0" font-family="Arial, sans-serif" font-size="25" font-weight="600">${escapeXml(disclosureText.slice(0, 68))}</text>`
      : '';

    svg = `<svg xmlns="http://www.w3.org/2000/svg" width="1080" height="1920" viewBox="0 0 1080 1920">
      <defs>
        <linearGradient id="skbg" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stop-color="#F8FAFC"/>
          <stop offset="100%" stop-color="#E2E8F0"/>
        </linearGradient>
      </defs>
      <rect width="1080" height="1920" fill="url(#skbg)"/>
      <rect x="90" y="140" width="320" height="58" rx="29" fill="#0F766E"/>
      <text x="250" y="179" text-anchor="middle" fill="#FFFFFF" font-family="Arial, sans-serif" font-size="26" font-weight="700" letter-spacing="2">${escapeXml(badge || 'SKANDORA PICKS')}</text>
      ${headSvg}
      ${subSvg}
      ${rowsSvg}
      ${discSvg}
    </svg>`;
  }

  const resvg = new Resvg(svg, { fitTo: { mode: 'width', value: 1080 } });
  const pngData = resvg.render().asPng();
  fs.writeFileSync(outputPath, pngData);
  return validateLocalImageAsset(outputPath, 'image/png');
}
