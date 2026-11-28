# RUNBOOK: SECRET ROTATION & EMERGENCY REVOCATION

## 1. Principles
- Zero secrets in client browser, repository, or review exports.
- Cloudflare Worker secrets stored via encrypted secret bindings.
- Local developer runtime uses `.dev.vars` (strictly ignored by git).

## 2. Emergency Key Revocation Steps
1. **Immediate Revocation**:
   - Access Cloudflare Dashboard -> Workers & Pages -> `veloryn-api` -> Settings -> Variables.
   - Delete the compromised secret binding immediately.
2. **Engage Emergency Kill Switch**:
   ```bash
   curl -X POST https://staging-api.veloryn.workers.dev/api/v1/system/kill-switch \
     -H "X-Breakglass-Token: <BREAKGLASS_TOKEN>"
   ```
3. **Re-key and Deploy**:
   - Generate new random high-entropy token (min 32 chars).
   - Inject new secret binding:
     ```bash
     npx wrangler secret put JWT_SECRET
     ```
