/**
 * Stage G5.2: Encrypted Token Vault & OAuth 2.0 PKCE Security Foundation
 *
 * - Web Crypto AES-256-GCM authenticated encryption with unique 96-bit IV per write.
 * - Master key read ONLY from Cloudflare Worker Secret / env.TOKEN_ENCRYPTION_KEY.
 * - Fail-closed when key is missing, malformed, wrong, or ciphertext is tampered.
 * - Single-use OAuth PKCE state + nonce with short expiration and replay rejection.
 * - Zero plaintext tokens in D1, logs, or Portal responses.
 */

import { type D1Database, prepareAuditEventStatement } from './db.js';

export interface VaultTokenPayload {
	accessToken: string;
	refreshToken?: string;
	tokenType: string;
	scopes: string[];
	issuedAtUtc: string;
	expiresAtUtc?: string;
}

function bytesToBase64(bytes: Uint8Array): string {
	let binary = '';
	for (let i = 0; i < bytes.length; i++) {
		binary += String.fromCharCode(bytes[i] ?? 0);
	}
	return btoa(binary);
}

function base64ToBytes(b64: string): Uint8Array {
	const binary = atob(b64);
	const bytes = new Uint8Array(binary.length);
	for (let i = 0; i < binary.length; i++) {
		bytes[i] = binary.charCodeAt(i);
	}
	return bytes;
}

function bytesToBase64Url(bytes: Uint8Array): string {
	return bytesToBase64(bytes).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function decodeMasterKeyBytes(rawKey: string | undefined): Uint8Array {
	const trimmed = (rawKey || '').trim();
	if (!trimmed) {
		throw new Error('TOKEN_ENCRYPTION_KEY_MISSING: Encryption key is not configured.');
	}
	// Support 64-char hex (256-bit) or base64-encoded 32-byte key
	if (/^[a-f0-9]{64}$/i.test(trimmed)) {
		const out = new Uint8Array(32);
		for (let i = 0; i < 32; i++) {
			out[i] = parseInt(trimmed.slice(i * 2, i * 2 + 2), 16);
		}
		return out;
	}
	let decoded: Uint8Array;
	try {
		decoded = base64ToBytes(trimmed);
	} catch {
		throw new Error('TOKEN_ENCRYPTION_KEY_INVALID: Must be 64-char hex or base64 256-bit key.');
	}
	if (decoded.length !== 32) {
		throw new Error(`TOKEN_ENCRYPTION_KEY_INVALID: Expected 32 bytes, got ${decoded.length}.`);
	}
	return decoded;
}

async function importAesGcmKey(rawKey: string | undefined): Promise<CryptoKey> {
	const keyBytes = decodeMasterKeyBytes(rawKey);
	return crypto.subtle.importKey(
		'raw',
		keyBytes.buffer as ArrayBuffer,
		{ name: 'AES-GCM', length: 256 },
		false,
		['encrypt', 'decrypt']
	);
}

export async function encryptAesGcm(
	rawKey: string | undefined,
	plaintext: string,
	aad: string
): Promise<{ ivB64: string; ciphertextB64: string }> {
	const key = await importAesGcmKey(rawKey);
	const iv = crypto.getRandomValues(new Uint8Array(12));
	const encoded = new TextEncoder().encode(plaintext);
	const additionalData = new TextEncoder().encode(aad);
	const cipherBuf = await crypto.subtle.encrypt(
		{ name: 'AES-GCM', iv, additionalData },
		key,
		encoded
	);
	return {
		ivB64: bytesToBase64(iv),
		ciphertextB64: bytesToBase64(new Uint8Array(cipherBuf)),
	};
}

export async function decryptAesGcm(
	rawKey: string | undefined,
	ivB64: string,
	ciphertextB64: string,
	aad: string
): Promise<string> {
	const key = await importAesGcmKey(rawKey);
	const iv = base64ToBytes(ivB64);
	const ciphertext = base64ToBytes(ciphertextB64);
	const additionalData = new TextEncoder().encode(aad);
	try {
		const plainBuf = await crypto.subtle.decrypt(
			{
				name: 'AES-GCM',
				iv: iv.buffer as ArrayBuffer,
				additionalData: additionalData.buffer as ArrayBuffer,
			},
			key,
			ciphertext.buffer as ArrayBuffer
		);
		return new TextDecoder().decode(plainBuf);
	} catch {
		throw new Error('TOKEN_DECRYPT_FAILED: Ciphertext tampered, wrong key, or AAD mismatch.');
	}
}

async function appendVaultAuditEvent(
	db: D1Database,
	params: {
		eventType: string;
		actorId: string;
		businessUnitId: 'HQ' | 'MAYURIX' | 'SKANDORA';
		correlationId: string;
		payload: Record<string, unknown>;
		outcome: 'success' | 'blocked' | 'failure';
	}
): Promise<void> {
	const lastEvent = await db
		.prepare('SELECT event_digest FROM event_log ORDER BY rowid DESC LIMIT 1')
		.first<{ event_digest: string }>();
	const { statement } = await prepareAuditEventStatement(
		db,
		{
			eventType: params.eventType,
			actorType: 'system',
			actorId: params.actorId,
			businessUnitId: params.businessUnitId,
			correlationId: params.correlationId,
			payload: params.payload,
			outcome: params.outcome,
		},
		lastEvent?.event_digest || 'GENESIS_DIGEST_VELORYN_G1_ACCEPTED'
	);
	await statement.run();
}

export async function storeEncryptedTokenInD1(
	db: D1Database,
	encryptionKey: string | undefined,
	params: {
		socialAccountId: string;
		businessUnitId: 'HQ' | 'MAYURIX' | 'SKANDORA';
		platform: string;
		payload: VaultTokenPayload;
		actorId?: string;
	}
): Promise<{ vaultId: string; status: 'active' }> {
	const account = await db
		.prepare('SELECT id, business_unit_id, platform FROM social_accounts WHERE id = ?')
		.bind(params.socialAccountId)
		.first<{ id: string; business_unit_id: string; platform: string }>();
	if (!account) {
		throw new Error(`SOCIAL_ACCOUNT_NOT_FOUND: ${params.socialAccountId}`);
	}
	if (account.business_unit_id !== params.businessUnitId) {
		throw new Error(
			`BUSINESS_UNIT_ISOLATION_VIOLATION: Account ${params.socialAccountId} belongs to ${account.business_unit_id}, expected ${params.businessUnitId}.`
		);
	}
	if (account.platform !== params.platform) {
		throw new Error(
			`PLATFORM_BINDING_MISMATCH: Account ${params.socialAccountId} is bound to platform "${account.platform}", expected "${params.platform}".`
		);
	}

	const aad = `${params.socialAccountId}|${params.businessUnitId}|${params.platform}`;
	const { ivB64, ciphertextB64 } = await encryptAesGcm(
		encryptionKey,
		JSON.stringify(params.payload),
		aad
	);

	const now = new Date().toISOString();
	const vaultId = `VAULT-${params.businessUnitId}-${Date.now()}-${Math.random().toString(36).substring(2, 6).toUpperCase()}`;

	// Mark any prior active vault entries for this account as rotated
	await db
		.prepare(
			"UPDATE encrypted_token_vault SET status = 'rotated', rotated_at_utc = ?, updated_at_utc = ? WHERE social_account_id = ? AND status = 'active'"
		)
		.bind(now, now, params.socialAccountId)
		.run();

	await db
		.prepare(
			`INSERT INTO encrypted_token_vault (
				id, social_account_id, business_unit_id, platform, key_version,
				iv_b64, ciphertext_b64, token_expires_at_utc, rotated_at_utc, revoked_at_utc,
				status, created_at_utc, updated_at_utc
			) VALUES (?, ?, ?, ?, 'v1', ?, ?, ?, NULL, NULL, 'active', ?, ?)`
		)
		.bind(
			vaultId,
			params.socialAccountId,
			params.businessUnitId,
			params.platform,
			ivB64,
			ciphertextB64,
			params.payload.expiresAtUtc || null,
			now,
			now
		)
		.run();

	await db
		.prepare('UPDATE social_accounts SET auth_secret_ref = ?, verified_at_utc = ? WHERE id = ?')
		.bind(vaultId, now, params.socialAccountId)
		.run();

	await appendVaultAuditEvent(db, {
		eventType: 'security.g5.token_stored_encrypted',
		actorId: params.actorId || 'founder',
		businessUnitId: params.businessUnitId,
		correlationId: `CORR-${vaultId}`,
		payload: {
			vaultId,
			socialAccountId: params.socialAccountId,
			platform: params.platform,
			tokenExpiresAtUtc: params.payload.expiresAtUtc || null,
		},
		outcome: 'success',
	});

	return { vaultId, status: 'active' };
}

export async function retrieveDecryptedTokenFromD1(
	db: D1Database,
	encryptionKey: string | undefined,
	params: {
		socialAccountId: string;
		businessUnitId: 'HQ' | 'MAYURIX' | 'SKANDORA';
		platform: string;
	}
): Promise<VaultTokenPayload> {
	const row = await db
		.prepare(
			`SELECT id, social_account_id, business_unit_id, platform, iv_b64, ciphertext_b64, status, revoked_at_utc
			 FROM encrypted_token_vault
			 WHERE social_account_id = ? AND status = 'active'
			 ORDER BY created_at_utc DESC LIMIT 1`
		)
		.bind(params.socialAccountId)
		.first<{
			id: string;
			social_account_id: string;
			business_unit_id: string;
			platform: string;
			iv_b64: string;
			ciphertext_b64: string;
			status: string;
			revoked_at_utc: string | null;
		}>();

	if (!row || row.revoked_at_utc) {
		throw new Error(`TOKEN_VAULT_NOT_ACTIVE: No active token for account ${params.socialAccountId}.`);
	}
	if (row.business_unit_id !== params.businessUnitId) {
		throw new Error(`BUSINESS_UNIT_ISOLATION_VIOLATION: Vault ${row.id} belongs to ${row.business_unit_id}.`);
	}
	if (row.platform !== params.platform) {
		throw new Error(
			`PLATFORM_BINDING_MISMATCH: Vault ${row.id} is bound to platform "${row.platform}", expected "${params.platform}".`
		);
	}
	const account = await db
		.prepare('SELECT id, business_unit_id, platform, status FROM social_accounts WHERE id = ?')
		.bind(params.socialAccountId)
		.first<{ id: string; business_unit_id: string; platform: string; status: string }>();
	if (!account || account.status === 'revoked') {
		throw new Error(`SOCIAL_ACCOUNT_NOT_ACTIVE: ${params.socialAccountId}`);
	}
	if (account.business_unit_id !== params.businessUnitId) {
		throw new Error(`BUSINESS_UNIT_ISOLATION_VIOLATION: Account ${account.id} belongs to ${account.business_unit_id}.`);
	}
	if (account.platform !== params.platform) {
		throw new Error(`PLATFORM_BINDING_MISMATCH: Account ${account.id} is bound to platform "${account.platform}".`);
	}

	const aad = `${row.social_account_id}|${row.business_unit_id}|${row.platform}`;
	const plainJson = await decryptAesGcm(encryptionKey, row.iv_b64, row.ciphertext_b64, aad);
	return JSON.parse(plainJson) as VaultTokenPayload;
}

export async function revokeEncryptedTokenInD1(
	db: D1Database,
	params: {
		socialAccountId: string;
		businessUnitId?: 'HQ' | 'MAYURIX' | 'SKANDORA';
		actorId?: string;
		reason?: string;
	}
): Promise<{ success: boolean; socialAccountId: string; revokedCount: number; error?: string }> {
	const account = await db
		.prepare('SELECT id, business_unit_id FROM social_accounts WHERE id = ?')
		.bind(params.socialAccountId)
		.first<{ id: string; business_unit_id: 'HQ' | 'MAYURIX' | 'SKANDORA' }>();
	if (!account) {
		return { success: false, socialAccountId: params.socialAccountId, revokedCount: 0, error: 'SOCIAL_ACCOUNT_NOT_FOUND' };
	}
	if (params.businessUnitId && account.business_unit_id !== params.businessUnitId) {
		return {
			success: false,
			socialAccountId: params.socialAccountId,
			revokedCount: 0,
			error: `BUSINESS_UNIT_ISOLATION_VIOLATION: Account belongs to ${account.business_unit_id}.`,
		};
	}

	const now = new Date().toISOString();
	const res = await db
		.prepare(
			"UPDATE encrypted_token_vault SET status = 'revoked', revoked_at_utc = ?, iv_b64 = '', ciphertext_b64 = '', updated_at_utc = ? WHERE social_account_id = ? AND status != 'revoked'"
		)
		.bind(now, now, params.socialAccountId)
		.run();

	await db
		.prepare("UPDATE social_accounts SET status = 'revoked', publishing_mode = 'disabled', auth_secret_ref = NULL WHERE id = ?")
		.bind(params.socialAccountId)
		.run();

	await appendVaultAuditEvent(db, {
		eventType: 'security.g5.account_token_revoked',
		actorId: params.actorId || 'founder',
		businessUnitId: account.business_unit_id,
		correlationId: `CORR-REVOKE-${params.socialAccountId}`,
		payload: {
			socialAccountId: params.socialAccountId,
			reason: params.reason || 'Founder revoked/disconnected account',
		},
		outcome: 'success',
	});

	return {
		success: true,
		socialAccountId: params.socialAccountId,
		revokedCount: res.meta?.changes ?? 0,
	};
}

export async function createOAuthPkceSessionInD1(
	db: D1Database,
	encryptionKey: string | undefined,
	params: {
		businessUnitId: 'HQ' | 'MAYURIX' | 'SKANDORA';
		platform: string;
		redirectUri: string;
		scopes: string[];
		accountId?: string;
		ttlSeconds?: number;
		actorId?: string;
	}
): Promise<{
	state: string;
	nonce: string;
	codeChallenge: string;
	codeChallengeMethod: 'S256';
	expiresAtUtc: string;
}> {
	if (params.accountId) {
		const account = await db
			.prepare('SELECT id, business_unit_id, platform FROM social_accounts WHERE id = ?')
			.bind(params.accountId)
			.first<{ id: string; business_unit_id: string; platform: string }>();
		if (!account) {
			throw new Error(`SOCIAL_ACCOUNT_NOT_FOUND: ${params.accountId}`);
		}
		if (account.business_unit_id !== params.businessUnitId) {
			throw new Error(
				`BUSINESS_UNIT_ISOLATION_VIOLATION: Account ${params.accountId} belongs to ${account.business_unit_id}, expected ${params.businessUnitId}.`
			);
		}
		if (account.platform !== params.platform) {
			throw new Error(
				`PLATFORM_BINDING_MISMATCH: Account ${params.accountId} is bound to platform "${account.platform}", expected "${params.platform}".`
			);
		}
	}

	const codeVerifier = bytesToBase64Url(crypto.getRandomValues(new Uint8Array(32)));
	const challengeBuf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(codeVerifier));
	const codeChallenge = bytesToBase64Url(new Uint8Array(challengeBuf));
	const state = bytesToBase64Url(crypto.getRandomValues(new Uint8Array(24)));
	const nonce = bytesToBase64Url(crypto.getRandomValues(new Uint8Array(16)));

	const aad = `PKCE|${state}|${params.businessUnitId}|${params.platform}`;
	const { ivB64, ciphertextB64 } = await encryptAesGcm(encryptionKey, codeVerifier, aad);

	const now = new Date();
	const ttlMs = (params.ttlSeconds ?? 600) * 1000;
	const expiresAtUtc = new Date(now.getTime() + ttlMs).toISOString();

	await db
		.prepare(
			`INSERT INTO oauth_sessions (
				state, nonce, code_challenge, code_verifier_iv_b64, code_verifier_ciphertext_b64,
				business_unit_id, platform, account_id, redirect_uri, scopes_json,
				expires_at_utc, used_at_utc, created_at_utc
			) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?)`
		)
		.bind(
			state,
			nonce,
			codeChallenge,
			ivB64,
			ciphertextB64,
			params.businessUnitId,
			params.platform,
			params.accountId || null,
			params.redirectUri,
			JSON.stringify(params.scopes),
			expiresAtUtc,
			now.toISOString()
		)
		.run();

	await appendVaultAuditEvent(db, {
		eventType: 'security.g5.oauth_pkce_started',
		actorId: params.actorId || 'founder',
		businessUnitId: params.businessUnitId,
		correlationId: `CORR-PKCE-${state.slice(0, 12)}`,
		payload: {
			platform: params.platform,
			scopes: params.scopes,
			expiresAtUtc,
		},
		outcome: 'success',
	});

	return {
		state,
		nonce,
		codeChallenge,
		codeChallengeMethod: 'S256',
		expiresAtUtc,
	};
}

export async function verifyAndConsumeOAuthCallbackInD1(
	db: D1Database,
	encryptionKey: string | undefined,
	params: {
		state: string;
		businessUnitId: 'HQ' | 'MAYURIX' | 'SKANDORA';
		platform: string;
		targetAccountId?: string;
		expectedNonce?: string;
	}
): Promise<{
	valid: boolean;
	codeVerifier?: string;
	codeChallenge?: string;
	nonce?: string;
	accountId?: string | null;
	scopes?: string[];
	error?: string;
}> {
	const row = await db
		.prepare(
			`SELECT state, nonce, code_challenge, code_verifier_iv_b64, code_verifier_ciphertext_b64,
			        business_unit_id, platform, account_id, scopes_json, expires_at_utc, used_at_utc
			 FROM oauth_sessions WHERE state = ?`
		)
		.bind(params.state)
		.first<{
			state: string;
			nonce: string;
			code_challenge: string;
			code_verifier_iv_b64: string;
			code_verifier_ciphertext_b64: string;
			business_unit_id: string;
			platform: string;
			account_id: string | null;
			scopes_json: string;
			expires_at_utc: string;
			used_at_utc: string | null;
		}>();

	if (!row) {
		return { valid: false, error: 'OAUTH_STATE_INVALID' };
	}
	if (row.used_at_utc) {
		return { valid: false, error: 'OAUTH_STATE_REPLAYED' };
	}
	const nowIso = new Date().toISOString();
	if (row.expires_at_utc <= nowIso) {
		return { valid: false, error: 'OAUTH_STATE_EXPIRED' };
	}
	if (row.business_unit_id !== params.businessUnitId || row.platform !== params.platform) {
		return { valid: false, error: 'OAUTH_BINDING_MISMATCH' };
	}
	if (row.account_id && params.targetAccountId && row.account_id !== params.targetAccountId) {
		return { valid: false, error: 'OAUTH_ACCOUNT_BINDING_MISMATCH' };
	}
	if (params.targetAccountId) {
		const targetAcc = await db
			.prepare('SELECT id, business_unit_id, platform FROM social_accounts WHERE id = ?')
			.bind(params.targetAccountId)
			.first<{ id: string; business_unit_id: string; platform: string }>();
		if (!targetAcc) {
			return { valid: false, error: 'SOCIAL_ACCOUNT_NOT_FOUND' };
		}
		if (targetAcc.business_unit_id !== params.businessUnitId) {
			return { valid: false, error: 'BUSINESS_UNIT_ISOLATION_VIOLATION' };
		}
		if (targetAcc.platform !== params.platform) {
			return { valid: false, error: 'PLATFORM_BINDING_MISMATCH' };
		}
	}
	if (params.expectedNonce && row.nonce !== params.expectedNonce) {
		return { valid: false, error: 'OAUTH_NONCE_MISMATCH' };
	}

	// Single-use atomic consume
	const consumeRes = await db
		.prepare('UPDATE oauth_sessions SET used_at_utc = ? WHERE state = ? AND used_at_utc IS NULL')
		.bind(nowIso, params.state)
		.run();
	if ((consumeRes.meta?.changes ?? 0) === 0) {
		return { valid: false, error: 'OAUTH_STATE_REPLAYED' };
	}

	const aad = `PKCE|${row.state}|${row.business_unit_id}|${row.platform}`;
	const codeVerifier = await decryptAesGcm(
		encryptionKey,
		row.code_verifier_iv_b64,
		row.code_verifier_ciphertext_b64,
		aad
	);

	// Verify PKCE S256 invariant
	const computedBuf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(codeVerifier));
	const computedChallenge = bytesToBase64Url(new Uint8Array(computedBuf));
	if (computedChallenge !== row.code_challenge) {
		return { valid: false, error: 'PKCE_CHALLENGE_MISMATCH' };
	}

	return {
		valid: true,
		codeVerifier,
		codeChallenge: row.code_challenge,
		nonce: row.nonce,
		accountId: row.account_id,
		scopes: JSON.parse(row.scopes_json || '[]') as string[],
	};
}
