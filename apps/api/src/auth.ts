/**
 * Veloryn Group - Genuine Cryptographic Authentication & Cloudflare Access Verifier
 * Implements cryptographic JWT signature verification via Web Crypto (`jose`).
 * Enforces audience validation, issuer validation, expiry/time bounds, and explicit Founder allowlisting.
 * Zero hardcoded fallback identities - all identity configuration must be explicitly provided via environment.
 */

import { jwtVerify, createRemoteJWKSet, importSPKI, errors } from 'jose';

export interface AuthValidationResult {
  valid: boolean;
  actorId?: string;
  role?: string;
  errorCode?: string;
  claims?: Record<string, unknown>;
}

export interface AuthEnv {
  ENVIRONMENT: string;
  CLOUDFLARE_ACCESS_AUD?: string;
  CLOUDFLARE_ACCESS_TEAM_DOMAIN?: string;
  ALLOWED_FOUNDER_EMAILS?: string; // Comma-separated or JSON array (MUST BE EXPLICITLY CONFIGURED)
  TEST_PUBLIC_KEY_PEM?: string;    // Dedicated SPKI PEM for cryptographic verification in test mode
  ALLOWED_ORIGINS?: string;        // Exact allowed origin list
}

// Remote JWKS cache for Cloudflare Access public keys
let cachedRemoteJWKS: ReturnType<typeof createRemoteJWKSet> | null = null;
let cachedTeamDomain: string | null = null;

// Cached imported test public key
let cachedTestKey: CryptoKey | Uint8Array | null = null;
let cachedTestKeyPem: string | null = null;

/**
 * Returns remote JWKS resolver for Cloudflare Access certs endpoint
 */
function getRemoteJWKS(teamDomain: string) {
  if (cachedRemoteJWKS && cachedTeamDomain === teamDomain) {
    return cachedRemoteJWKS;
  }
  const cleanDomain = teamDomain.replace(/^https?:\/\//, '').replace(/\/$/, '');
  const certsUrl = new URL(`https://${cleanDomain}/cdn-cgi/access/certs`);
  cachedRemoteJWKS = createRemoteJWKSet(certsUrl);
  cachedTeamDomain = teamDomain;
  return cachedRemoteJWKS;
}

/**
 * Parses and returns allowlisted founder identities with ZERO fallback defaults
 */
function getAllowedFounderEmails(env: AuthEnv): string[] {
  const raw = env.ALLOWED_FOUNDER_EMAILS;
  if (!raw || raw.trim().length === 0) {
    return [];
  }
  if (raw.startsWith('[')) {
    try {
      return JSON.parse(raw);
    } catch {
      // Fallback to comma-separated
    }
  }
  return raw.split(',').map(e => e.trim().toLowerCase()).filter(Boolean);
}

/**
 * Cryptographically verifies identity token with strict fail-closed security
 */
export async function validateAuthentication(
  request: Request,
  env: AuthEnv
): Promise<AuthValidationResult> {
  const isLocalTest = env.ENVIRONMENT === 'local_test';

  // 1. Extract token from Cloudflare Access assertion or Authorization header
  const cfAccessJwt = request.headers.get('Cf-Access-Jwt-Assertion');
  const authHeader = request.headers.get('Authorization');
  let token: string | null = null;

  if (cfAccessJwt && cfAccessJwt.trim().length > 0) {
    token = cfAccessJwt.trim();
  } else if (authHeader?.startsWith('Bearer ')) {
    token = authHeader.substring(7).trim();
  }

  if (!token) {
    return { valid: false, errorCode: 'MISSING_CREDENTIALS' };
  }

  // 2. Strict audience requirement - fail closed if not configured
  const expectedAudience = env.CLOUDFLARE_ACCESS_AUD;
  if (!expectedAudience || expectedAudience.trim().length === 0) {
    return { valid: false, errorCode: 'AUDIENCE_CONFIGURATION_MISSING' };
  }

  // 3. Strict team domain & issuer requirement - fail closed with NO fallback defaults
  const rawTeamDomain = env.CLOUDFLARE_ACCESS_TEAM_DOMAIN;
  if (!rawTeamDomain || rawTeamDomain.trim().length === 0) {
    return { valid: false, errorCode: 'TEAM_DOMAIN_CONFIGURATION_MISSING' };
  }
  const cleanTeamDomain = rawTeamDomain.replace(/^https?:\/\//, '').replace(/\/$/, '');
  const expectedIssuer = `https://${cleanTeamDomain}`;

  // 4. Strict founder allowlist requirement - fail closed if not configured
  const allowedEmails = getAllowedFounderEmails(env);
  if (allowedEmails.length === 0) {
    return { valid: false, errorCode: 'FOUNDER_ALLOWLIST_CONFIGURATION_MISSING' };
  }

  // 5. Resolve cryptographic key verification source
  let keyOrJwks: CryptoKey | Uint8Array | ReturnType<typeof createRemoteJWKSet>;

  if (isLocalTest && env.TEST_PUBLIC_KEY_PEM) {
    // In local isolated test mode, cryptographically verify against the isolated test public key
    try {
      if (cachedTestKey && cachedTestKeyPem === env.TEST_PUBLIC_KEY_PEM) {
        keyOrJwks = cachedTestKey;
      } else {
        cachedTestKey = await importSPKI(env.TEST_PUBLIC_KEY_PEM, 'RS256');
        cachedTestKeyPem = env.TEST_PUBLIC_KEY_PEM;
        keyOrJwks = cachedTestKey;
      }
    } catch {
      return { valid: false, errorCode: 'TEST_KEY_IMPORT_FAILED' };
    }
  } else if (!isLocalTest) {
    // In staging and production, strictly use Cloudflare Access remote JWKS
    try {
      keyOrJwks = getRemoteJWKS(cleanTeamDomain);
    } catch {
      return { valid: false, errorCode: 'SIGNING_KEYS_UNAVAILABLE' };
    }
  } else {
    // Local test without test public key configured
    return { valid: false, errorCode: 'CRYPTOGRAPHIC_KEY_REQUIRED' };
  }

  // 6. Execute genuine cryptographic JWT signature and claim verification
  try {
    const { payload } = await jwtVerify(token, keyOrJwks as Parameters<typeof jwtVerify>[1], {
      audience: expectedAudience,
      issuer: expectedIssuer,
      algorithms: ['RS256']
    });

    // 7. Enforce mandatory time claims (exp and iat)
    if (typeof payload.exp !== 'number') {
      return { valid: false, errorCode: 'EXPIRY_CLAIM_MISSING' };
    }
    if (typeof payload.iat !== 'number') {
      return { valid: false, errorCode: 'ISSUED_AT_CLAIM_MISSING' };
    }

    // 8. Explicit Founder identity allowlisting against configured environment
    const email = typeof payload.email === 'string' ? payload.email.toLowerCase() : '';
    if (!email || !allowedEmails.includes(email)) {
      return { valid: false, errorCode: 'UNAUTHORIZED_IDENTITY' };
    }

    // 9. Check identity provider / MFA claims if present
    const idp = payload.identity_provider as Record<string, unknown> | undefined;
    if (idp && idp.type === 'untrusted') {
      return { valid: false, errorCode: 'UNTRUSTED_IDENTITY_PROVIDER' };
    }

    return {
      valid: true,
      actorId: email,
      role: 'founder',
      claims: payload as Record<string, unknown>
    };
  } catch (err) {
    if (err instanceof errors.JWTExpired) {
      return { valid: false, errorCode: 'TOKEN_EXPIRED' };
    }
    if (err instanceof errors.JWTClaimValidationFailed) {
      if (err.claim === 'aud') {
        return { valid: false, errorCode: 'AUDIENCE_MISMATCH' };
      }
      if (err.claim === 'iss') {
        return { valid: false, errorCode: 'ISSUER_MISMATCH' };
      }
      return { valid: false, errorCode: 'CLAIM_VALIDATION_FAILED' };
    }
    if (err instanceof errors.JWSSignatureVerificationFailed) {
      return { valid: false, errorCode: 'INVALID_SIGNATURE' };
    }
    if (err instanceof errors.JWTInvalid || err instanceof errors.JWSInvalid) {
      return { valid: false, errorCode: 'MALFORMED_TOKEN' };
    }
    return { valid: false, errorCode: 'CRYPTOGRAPHIC_VERIFICATION_FAILED' };
  }
}
