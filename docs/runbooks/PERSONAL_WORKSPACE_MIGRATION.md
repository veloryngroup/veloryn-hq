# RUNBOOK: PERSONAL WORKSPACE & ACCOUNT ISOLATION

## Purpose
Veloryn Group is a 100% personal venture owned by the Founder. The initial development environment was inspected and identified as residing inside:
`C:\Users\kumarsl\OneDrive - Noventiq Holdings PLC\Documents\Project Vel`

This directory path is managed by an enterprise OneDrive tenant (`Noventiq Holdings PLC`). To eliminate intellectual property entanglement, device-management indexing, and accidental enterprise resource usage, this runbook details the procedure for establishing personal workspace ownership.

---

## Step-by-Step Isolation Protocol

### 1. Dedicated Personal Local Workspace
Instead of operating inside the employer-synced OneDrive directory, establish a local non-synced directory on your workstation:
- **Recommended Path**: `C:\Users\kumarsl\Projects\veloryn-hq` or `C:\Personal\veloryn-hq`
- **Command**:
  ```powershell
  mkdir "C:\Users\kumarsl\Projects"
  Copy-Item -Recurse "C:\Users\kumarsl\OneDrive - Noventiq Holdings PLC\Documents\Project Vel\veloryn-hq" "C:\Users\kumarsl\Projects\veloryn-hq"
  ```

### 2. Personal Git & GitHub Account Isolation
- Do **NOT** use a corporate GitHub Enterprise account.
- Configure local git identity strictly with your personal email:
  ```powershell
  cd "C:\Users\kumarsl\Projects\veloryn-hq"
  git config user.name "Your Personal Name"
  git config user.email "founder@personal-email.com"
  ```

### 3. Personal Cloudflare Account Ownership
- Use your personal email address to log into `dash.cloudflare.com`.
- Do not attach any corporate billing profile or corporate credit card.
- Use Cloudflare's Free Plan tier.
