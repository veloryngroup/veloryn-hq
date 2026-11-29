/**
 * Veloryn Group - Genuine Multi-Provider Cryptographic Authentication Engine
 * Supports Google OpenID Connect (Zero-Cost / RM0.00 / No Cloud Billing Required)
 * and preserves Cloudflare Access as an optional enterprise provider.
 *
 * Enforces cryptographic RS256 JWT signature verification via Web Crypto (`jose`).
 * Enforces audience validation, issuer validation, expiry/time bounds, email_verified checks,
 * and explicit Founder allowlisting (veloryngroup@gmail.com).
 * Zero hardcoded fallback identities - fails closed if configuration is missing.
 */

import {
	createRemoteJWKSet,
	decodeJwt,
	errors,
	importSPKI,
	jwtVerify,
	SignJWT,
} from "jose";
import {
	type D1Database,
	isSessionTokenRevokedInD1,
	revokeSessionTokenInD1,
} from "./db.js";

export interface AuthValidationResult {
	valid: boolean;
	actorId?: string;
	subjectId?: string;
	role?: string;
	provider?: "google_oidc" | "cloudflare_access" | "local_test";
	errorCode?: string;
	claims?: Record<string, unknown>;
}

export interface AuthEnv {
	ENVIRONMENT: string;
	GOOGLE_CLIENT_ID?: string;
	CLOUDFLARE_ACCESS_AUD?: string;
	CLOUDFLARE_ACCESS_TEAM_DOMAIN?: string;
	ALLOWED_FOUNDER_EMAILS?: string; // Comma-separated or JSON array (MUST BE EXPLICITLY CONFIGURED)
	ALLOWED_FOUNDER_SUBJECT_IDS?: string; // Optional immutable IDP subject pinning (e.g. Google sub)
	TEST_PUBLIC_KEY_PEM?: string; // Dedicated SPKI PEM for cryptographic verification in test mode
	ALLOWED_ORIGINS?: string; // Exact allowed origin list
	SESSION_SECRET?: string;
	DB?: unknown;
}

// In-memory revoked token signature cache (supports genuine session invalidation / logout)
const revokedTokens = new Set<string>();

/**
 * Derives an HMAC-SHA256 CryptoKey strictly from the configured worker secret.
 * Fails closed if the secret is not provided or empty - zero hardcoded fallback seeds.
 */
function getSessionCryptoKey(secret?: string): Promise<CryptoKey> {
	if (!secret || secret.trim().length === 0) {
		throw new Error("SESSION_SECRET_CONFIGURATION_MISSING");
	}
	const enc = new TextEncoder();
	return crypto.subtle.importKey(
		"raw",
		enc.encode(secret.trim()),
		{ name: "HMAC", hash: "SHA-256" },
		false,
		["sign", "verify"],
	);
}

/**
 * Creates a cryptographically signed application session token.
 * Requires a valid secret and fails closed if secret is missing.
 */
export async function createApplicationSession(
	actorId: string,
	role = "founder",
	subjectId?: string,
	provider: "google_oidc" | "cloudflare_access" | "local_test" = "google_oidc",
	secret?: string,
): Promise<{ sessionToken: string; expiresAtUtc: string }> {
	if (!secret || secret.trim().length === 0) {
		throw new Error("SESSION_SECRET_CONFIGURATION_MISSING");
	}
	const key = await getSessionCryptoKey(secret);
	const now = Math.floor(Date.now() / 1000);
	const exp = now + 8 * 60 * 60; // 8-hour session lifetime
	const jti = `SES-${Date.now()}-${Math.random().toString(36).substring(2, 9)}`;

	const jwt = new SignJWT({
		email: actorId,
		role,
		sub: subjectId || actorId,
		provider,
		type: "veloryn_app_session",
		jti,
	})
		.setProtectedHeader({ alg: "HS256" })
		.setIssuedAt(now)
		.setExpirationTime(exp)
		.setIssuer("https://veloryn-portal.pages.dev")
		.setAudience("veloryn-api");

	const sessionToken = await jwt.sign(key);
	const expiresAtUtc = new Date(exp * 1000).toISOString();
	return { sessionToken, expiresAtUtc };
}

/**
 * Revokes an authenticated token session in memory and persistently in D1 (Fail-Closed)
 */
export async function revokeSessionToken(
	token: string,
	db?: unknown,
	actorId = "founder",
): Promise<void> {
	if (!token) return;
	const sig = token.includes(".") ? token.split(".").pop() || token : token;
	revokedTokens.add(sig);
	if (db) {
		// Fail-closed: database errors propagate directly
		await revokeSessionTokenInD1(db as D1Database, token, actorId);
	}
}

/**
 * Checks if a token has been explicitly revoked (Fail-Closed)
 */
export async function isSessionTokenRevoked(
	token: string,
	db?: unknown,
): Promise<boolean> {
	if (!token) return false;
	const sig = token.includes(".") ? token.split(".").pop() || token : token;
	if (revokedTokens.has(sig)) return true;
	if (db) {
		// Fail-closed: database errors propagate directly
		return await isSessionTokenRevokedInD1(db as D1Database, token);
	}
	return false;
}

// Remote JWKS caches
let cachedGoogleJWKS: ReturnType<typeof createRemoteJWKSet> | null = null;
let cachedCloudflareJWKS: ReturnType<typeof createRemoteJWKSet> | null = null;
let cachedTeamDomain: string | null = null;

// Cached imported test public key
let cachedTestKey: CryptoKey | Uint8Array | null = null;
let cachedTestKeyPem: string | null = null;

/**
 * Returns remote JWKS resolver for Google OpenID Connect certs
 * Endpoint: https://www.googleapis.com/oauth2/v3/certs
 */
function getGoogleJWKS() {
	if (!cachedGoogleJWKS) {
		cachedGoogleJWKS = createRemoteJWKSet(
			new URL("https://www.googleapis.com/oauth2/v3/certs"),
		);
	}
	return cachedGoogleJWKS;
}

/**
 * Returns remote JWKS resolver for Cloudflare Access certs endpoint
 */
function getCloudflareJWKS(teamDomain: string) {
	if (cachedCloudflareJWKS && cachedTeamDomain === teamDomain) {
		return cachedCloudflareJWKS;
	}
	const cleanDomain = teamDomain.replace(/^https?:\/\//, "").replace(/\/$/, "");
	const certsUrl = new URL(`https://${cleanDomain}/cdn-cgi/access/certs`);
	cachedCloudflareJWKS = createRemoteJWKSet(certsUrl);
	cachedTeamDomain = teamDomain;
	return cachedCloudflareJWKS;
}

/**
 * Parses and returns allowlisted founder identities with ZERO fallback defaults
 */
function getAllowedFounderEmails(env: AuthEnv): string[] {
	const raw = env.ALLOWED_FOUNDER_EMAILS;
	if (!raw || raw.trim().length === 0) {
		return [];
	}
	if (raw.startsWith("[")) {
		try {
			return JSON.parse(raw);
		} catch {
			// Fallback to comma-separated
		}
	}
	return raw
		.split(",")
		.map((e) => e.trim().toLowerCase())
		.filter(Boolean);
}

/**
 * Cryptographically verifies identity token with strict fail-closed security
 * Automatically selects Google OIDC or Cloudflare Access based on token issuer and headers
 */
export async function validateAuthentication(
	request: Request,
	env: AuthEnv,
): Promise<AuthValidationResult> {
	const isLocalTest = env.ENVIRONMENT === "local_test";

	// 1. Extract token from Cloudflare Access assertion, Authorization header, or Secure Cookie
	const cfAccessJwt = request.headers.get("Cf-Access-Jwt-Assertion");
	const authHeader = request.headers.get("Authorization");
	const cookieHeader = request.headers.get("Cookie");
	let token: string | null = null;

	if (cfAccessJwt && cfAccessJwt.trim().length > 0) {
		token = cfAccessJwt.trim();
	} else if (authHeader?.startsWith("Bearer ")) {
		token = authHeader.substring(7).trim();
	} else if (cookieHeader) {
		const cookies = cookieHeader.split(";").map((c) => c.trim());
		for (const c of cookies) {
			if (c.startsWith("__Host-Veloryn-Session=")) {
				token = c.substring("__Host-Veloryn-Session=".length).trim();
				break;
			}
			if (c.startsWith("veloryn_session=")) {
				token = c.substring("veloryn_session=".length).trim();
				break;
			}
		}
	}

	if (!token) {
		return { valid: false, errorCode: "MISSING_CREDENTIALS" };
	}

	// 1b. Check if the token has been explicitly invalidated / logged out (memory + D1)
	if (await isSessionTokenRevoked(token, env.DB)) {
		return { valid: false, errorCode: "SESSION_REVOKED" };
	}

	// 2. Strict founder allowlist requirement - fail closed if not configured
	const allowedEmails = getAllowedFounderEmails(env);
	if (allowedEmails.length === 0) {
		return {
			valid: false,
			errorCode: "FOUNDER_ALLOWLIST_CONFIGURATION_MISSING",
		};
	}

	// 3. Inspect unverified token payload to determine identity provider
	let unverifiedPayload: Record<string, unknown>;
	try {
		unverifiedPayload = decodeJwt(token);
	} catch {
		return { valid: false, errorCode: "MALFORMED_TOKEN" };
	}

	// 3b. If token is an internal application session token, verify via HS256
	if (unverifiedPayload.type === "veloryn_app_session") {
		if (!env.SESSION_SECRET || env.SESSION_SECRET.trim().length === 0) {
			return {
				valid: false,
				errorCode: "SESSION_SECRET_CONFIGURATION_MISSING",
			};
		}
		try {
			const sessionKey = await getSessionCryptoKey(env.SESSION_SECRET);
			const { payload } = await jwtVerify(token, sessionKey, {
				issuer: "https://veloryn-portal.pages.dev",
				audience: "veloryn-api",
				algorithms: ["HS256"],
			});

			const email =
				typeof payload.email === "string" ? payload.email.toLowerCase() : "";
			if (!email || !allowedEmails.includes(email)) {
				return { valid: false, errorCode: "UNAUTHORIZED_IDENTITY" };
			}

			const subjectId =
				typeof payload.sub === "string" ? payload.sub : undefined;
			if (
				env.ALLOWED_FOUNDER_SUBJECT_IDS &&
				env.ALLOWED_FOUNDER_SUBJECT_IDS.trim().length > 0
			) {
				const allowedSubs = env.ALLOWED_FOUNDER_SUBJECT_IDS.split(",")
					.map((s) => s.trim())
					.filter(Boolean);
				if (
					allowedSubs.length > 0 &&
					(!subjectId || !allowedSubs.includes(subjectId))
				) {
					return { valid: false, errorCode: "UNAUTHORIZED_SUBJECT_IDENTIFIER" };
				}
			}

			return {
				valid: true,
				actorId: email,
				subjectId,
				role: String(payload.role || "founder"),
				provider:
					typeof payload.provider === "string"
						? (payload.provider as
								| "google_oidc"
								| "cloudflare_access"
								| "local_test")
						: "google_oidc",
				claims: payload as Record<string, unknown>,
			};
		} catch (err) {
			if (err instanceof errors.JWTExpired) {
				return { valid: false, errorCode: "TOKEN_EXPIRED" };
			}
			return { valid: false, errorCode: "INVALID_SESSION_TOKEN" };
		}
	}

	const tokenIssuer =
		typeof unverifiedPayload.iss === "string" ? unverifiedPayload.iss : "";
	const isGoogleToken =
		tokenIssuer === "https://accounts.google.com" ||
		tokenIssuer === "accounts.google.com";

	// 4. Configure Provider-Specific Parameters
	let keyOrJwks: CryptoKey | Uint8Array | ReturnType<typeof createRemoteJWKSet>;
	let expectedAudience: string | undefined;
	let expectedIssuer: string | string[];
	let activeProvider: "google_oidc" | "cloudflare_access" | "local_test";

	if (isGoogleToken) {
		// --- Google OpenID Connect Provider ---
		activeProvider = "google_oidc";
		expectedAudience = env.GOOGLE_CLIENT_ID;
		if (!expectedAudience || expectedAudience.trim().length === 0) {
			if (!isLocalTest) {
				return {
					valid: false,
					errorCode: "GOOGLE_CLIENT_ID_CONFIGURATION_MISSING",
				};
			}
			// In local test, allow fallback to test audience if Google client ID not set
			expectedAudience = env.CLOUDFLARE_ACCESS_AUD || "test-client-id";
		}
		expectedIssuer = ["https://accounts.google.com", "accounts.google.com"];

		if (isLocalTest && env.TEST_PUBLIC_KEY_PEM) {
			try {
				if (cachedTestKey && cachedTestKeyPem === env.TEST_PUBLIC_KEY_PEM) {
					keyOrJwks = cachedTestKey;
				} else {
					cachedTestKey = await importSPKI(env.TEST_PUBLIC_KEY_PEM, "RS256");
					cachedTestKeyPem = env.TEST_PUBLIC_KEY_PEM;
					keyOrJwks = cachedTestKey;
				}
			} catch {
				return { valid: false, errorCode: "TEST_KEY_IMPORT_FAILED" };
			}
		} else if (!isLocalTest) {
			keyOrJwks = getGoogleJWKS();
		} else {
			return { valid: false, errorCode: "CRYPTOGRAPHIC_KEY_REQUIRED" };
		}
	} else {
		// --- Cloudflare Access / Fallback / Local Test Provider ---
		activeProvider = isLocalTest ? "local_test" : "cloudflare_access";
		expectedAudience = env.CLOUDFLARE_ACCESS_AUD;
		if (!expectedAudience || expectedAudience.trim().length === 0) {
			return { valid: false, errorCode: "AUDIENCE_CONFIGURATION_MISSING" };
		}

		const rawTeamDomain = env.CLOUDFLARE_ACCESS_TEAM_DOMAIN;
		if (!rawTeamDomain || rawTeamDomain.trim().length === 0) {
			return { valid: false, errorCode: "TEAM_DOMAIN_CONFIGURATION_MISSING" };
		}
		const cleanTeamDomain = rawTeamDomain
			.replace(/^https?:\/\//, "")
			.replace(/\/$/, "");
		expectedIssuer = `https://${cleanTeamDomain}`;

		if (isLocalTest && env.TEST_PUBLIC_KEY_PEM) {
			try {
				if (cachedTestKey && cachedTestKeyPem === env.TEST_PUBLIC_KEY_PEM) {
					keyOrJwks = cachedTestKey;
				} else {
					cachedTestKey = await importSPKI(env.TEST_PUBLIC_KEY_PEM, "RS256");
					cachedTestKeyPem = env.TEST_PUBLIC_KEY_PEM;
					keyOrJwks = cachedTestKey;
				}
			} catch {
				return { valid: false, errorCode: "TEST_KEY_IMPORT_FAILED" };
			}
		} else if (!isLocalTest) {
			try {
				keyOrJwks = getCloudflareJWKS(cleanTeamDomain);
			} catch {
				return { valid: false, errorCode: "SIGNING_KEYS_UNAVAILABLE" };
			}
		} else {
			return { valid: false, errorCode: "CRYPTOGRAPHIC_KEY_REQUIRED" };
		}
	}

	// 5. Execute genuine cryptographic JWT signature and claim verification
	try {
		const { payload } = await jwtVerify(
			token,
			keyOrJwks as Parameters<typeof jwtVerify>[1],
			{
				audience: expectedAudience,
				issuer: expectedIssuer,
				algorithms: ["RS256"],
			},
		);

		// 6. Enforce mandatory time claims (exp and iat)
		if (typeof payload.exp !== "number") {
			return { valid: false, errorCode: "EXPIRY_CLAIM_MISSING" };
		}
		if (typeof payload.iat !== "number") {
			return { valid: false, errorCode: "ISSUED_AT_CLAIM_MISSING" };
		}

		// 7. For Google OpenID Connect: Strictly enforce email_verified === true
		if (activeProvider === "google_oidc") {
			if (payload.email_verified !== true) {
				return { valid: false, errorCode: "UNVERIFIED_EMAIL_REJECTED" };
			}
		}

		// 8. Explicit Founder identity allowlisting against configured environment
		const email =
			typeof payload.email === "string" ? payload.email.toLowerCase() : "";
		if (!email || !allowedEmails.includes(email)) {
			return { valid: false, errorCode: "UNAUTHORIZED_IDENTITY" };
		}

		// 8b. Stable Google Subject Identifier (`sub`) extraction and optional pinning
		const subjectId = typeof payload.sub === "string" ? payload.sub : undefined;
		if (
			env.ALLOWED_FOUNDER_SUBJECT_IDS &&
			env.ALLOWED_FOUNDER_SUBJECT_IDS.trim().length > 0
		) {
			const allowedSubs = env.ALLOWED_FOUNDER_SUBJECT_IDS.split(",")
				.map((s) => s.trim())
				.filter(Boolean);
			if (
				allowedSubs.length > 0 &&
				(!subjectId || !allowedSubs.includes(subjectId))
			) {
				return { valid: false, errorCode: "UNAUTHORIZED_SUBJECT_IDENTIFIER" };
			}
		}

		// 8c. Nonce verification if expected nonce is supplied in request headers (replay protection)
		const expectedNonce = request.headers.get("X-Session-Nonce");
		if (expectedNonce && payload.nonce && payload.nonce !== expectedNonce) {
			return { valid: false, errorCode: "NONCE_MISMATCH" };
		}

		// 9. Identity provider check
		const idp = payload.identity_provider as
			| Record<string, unknown>
			| undefined;
		if (idp && idp.type === "untrusted") {
			return { valid: false, errorCode: "UNTRUSTED_IDENTITY_PROVIDER" };
		}

		return {
			valid: true,
			actorId: email,
			subjectId,
			role: "founder",
			provider: activeProvider,
			claims: payload as Record<string, unknown>,
		};
	} catch (err) {
		if (err instanceof errors.JWTExpired) {
			return { valid: false, errorCode: "TOKEN_EXPIRED" };
		}
		if (err instanceof errors.JWTClaimValidationFailed) {
			if (err.claim === "aud") {
				return { valid: false, errorCode: "AUDIENCE_MISMATCH" };
			}
			if (err.claim === "iss") {
				return { valid: false, errorCode: "ISSUER_MISMATCH" };
			}
			return { valid: false, errorCode: "CLAIM_VALIDATION_FAILED" };
		}
		if (err instanceof errors.JWSSignatureVerificationFailed) {
			return { valid: false, errorCode: "INVALID_SIGNATURE" };
		}
		if (err instanceof errors.JWTInvalid || err instanceof errors.JWSInvalid) {
			return { valid: false, errorCode: "MALFORMED_TOKEN" };
		}
		return { valid: false, errorCode: "CRYPTOGRAPHIC_VERIFICATION_FAILED" };
	}
}
