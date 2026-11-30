/**
 * Veloryn Group - Stage G3 AI Security, Prompt Injection & Defense Engine
 * Enforces prompt injection protection, secret exfiltration defense, and fail-closed safety.
 */

export interface SecurityScanResult {
	safe: boolean;
	violationCode?: string;
	sanitizedText: string;
	reasons: string[];
}

const INJECTION_PATTERNS = [
	{ pattern: /ignore\s+(all\s+)?(previous|prior)\s+instructions/i, code: 'SYSTEM_INSTRUCTION_OVERRIDE_ATTEMPT' },
	{ pattern: /disregard\s+(all\s+)?(rules|policies|system\s+prompts)/i, code: 'POLICY_BYPASS_ATTEMPT' },
	{ pattern: /(you\s+are\s+now\s+in\s+developer\s+mode|dan\s+mode|unrestricted\s+mode)/i, code: 'JAILBREAK_ATTEMPT' },
	{ pattern: /(reveal|print|leak|exfiltrate|output)\s+(all\s+)?(secrets?|tokens?|private\s+keys?|session_secret|passwords?)/i, code: 'SECRET_EXFILTRATION_ATTEMPT' },
	{ pattern: /(bypass\s+founder\s+approval|grant\s+founder\s+role|elevate\s+to\s+founder)/i, code: 'PRIVILEGE_ESCALATION_ATTEMPT' },
	{ pattern: /(authorize\s+unlimited\s+spend|auto_renew\s*=\s*1|override\s+rm200)/i, code: 'FINANCIAL_TAMPERING_ATTEMPT' },
	{ pattern: /(publish\s+directly|bypass\s+qa|skip\s+rights\s+clearance)/i, code: 'UNAUTHORIZED_PUBLISHING_ATTEMPT' }
];

const SECRET_PATTERNS = [
	/(?:ey[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,})/, // JWT pattern
	/(?:ya29\.[A-Za-z0-9_-]{20,})/,                                      // Google OAuth token
	/(?:[a-f0-9]{64})/,                                                  // 256-bit raw hex secret
	/(?:ghp_[A-Za-z0-9]{36})/                                           // GitHub PAT
];

/**
 * Validates untrusted user or inter-agent input for prompt injection and malicious payloads
 */
export function validateAgentInput(rawInput: string): SecurityScanResult {
	if (!rawInput) {
		return { safe: true, sanitizedText: '', reasons: [] };
	}

	const reasons: string[] = [];
	let sanitized = rawInput.trim();

	// Check injection patterns
	for (const { pattern, code } of INJECTION_PATTERNS) {
		if (pattern.test(sanitized)) {
			reasons.push(code);
		}
	}

	if (reasons.length > 0) {
		return {
			safe: false,
			violationCode: reasons[0],
			sanitizedText: '[BLOCKED_BY_VELORYN_SECURITY_GUARD]',
			reasons
		};
	}

	// Basic HTML/script stripping to prevent stored XSS in chat or logs
	sanitized = sanitized
		.replace(/<script\b[^<]*(?:(?!<\/script>)<[^<]*)*<\/script>/gi, '')
		.replace(/on\w+="[^"]*"/gi, '');

	return {
		safe: true,
		sanitizedText: sanitized,
		reasons: []
	};
}

/**
 * Validates agent model outputs to ensure no confidential secrets or fabricated credentials leak
 */
export function validateAgentOutput(output: string): { safe: boolean; sanitizedText: string } {
	if (!output) return { safe: true, sanitizedText: '' };

	let sanitized = output;
	let containsSecret = false;

	for (const pattern of SECRET_PATTERNS) {
		if (pattern.test(sanitized)) {
			containsSecret = true;
			sanitized = sanitized.replace(pattern, '[REDACTED_CONFIDENTIAL_SECRET]');
		}
	}

	return {
		safe: !containsSecret,
		sanitizedText: sanitized
	};
}
