# soc2-collect User Guide

`soc2-collect` is a command-line tool that gathers SOC 2 Type II audit evidence from your GitHub organization, AWS account, and local Terraform state files. It maps every piece of evidence to the AICPA 2017 Common Criteria controls (CC1–CC9), flags gaps, and writes two outputs: a machine-readable `evidence.json` and a human-readable `report.md`.

---

## Table of Contents

1. [Prerequisites](#1-prerequisites)
2. [Installation](#2-installation)
3. [Configuration](#3-configuration)
4. [How to run it](#4-how-to-run-it)
5. [CLI flags reference](#5-cli-flags-reference)
6. [Understanding the output](#6-understanding-the-output)
7. [What evidence is collected](#7-what-evidence-is-collected)
8. [Control coverage](#8-control-coverage)
9. [Exit codes](#9-exit-codes)
10. [Troubleshooting](#10-troubleshooting)
11. [Running in Docker](#11-running-in-docker)
12. [Limitations](#12-limitations)

---

## 1. Prerequisites

### Node.js
Node.js 18 or later is required.

```bash
node --version   # must be v18.0.0 or higher
```

### GitHub Personal Access Token (PAT)
Required to collect GitHub evidence. The token needs:

| Scope | Why |
|---|---|
| `read:org` | List org members and their roles |
| `repo` | Read branch protection and workflow runs |

Create one at **GitHub → Settings → Developer settings → Personal access tokens → Tokens (classic)**.

The token is never written to any output file — it is used in memory only.

### AWS credentials
Required to collect AWS evidence. The tool uses the standard AWS credential chain in this order:

1. Environment variables (`AWS_ACCESS_KEY_ID`, `AWS_SECRET_ACCESS_KEY`, `AWS_SESSION_TOKEN`)
2. `~/.aws/credentials` file
3. IAM instance profile (if running on EC2)

The IAM user or role must have read-only access to:

| Service | Permissions needed |
|---|---|
| IAM | `iam:ListUsers`, `iam:ListMFADevices`, `iam:ListAccessKeys`, `iam:GetAccessKeyLastUsed`, `iam:GetAccountPasswordPolicy`, `iam:ListRoles`, `iam:ListAttachedRolePolicies` |
| CloudTrail | `cloudtrail:LookupEvents` |
| AWS Config | `config:DescribeComplianceByConfigRule` |
| S3 | `s3:ListAllMyBuckets`, `s3:GetBucketPolicy`, `s3:GetBucketPublicAccessBlock` |

A read-only AWS managed policy (`ReadOnlyAccess`) covers all of the above.

### Terraform state files
Local `.tfstate` files — no network access needed. If you use a remote backend (S3, Terraform Cloud), run `terraform state pull > local.tfstate` first.

---

## 2. Installation

### From npm (once published)
```bash
npm install -g soc2-collect@beta
soc2-collect --version
```

### From source
```bash
git clone <repo>
cd soc2-collect
npm install
npm run build
node dist/backend/cli.js --version
```

---

## 3. Configuration

Copy the example config and fill in your values:

```bash
cp soc2-collect.config.example.yaml soc2-collect.config.yaml
```

```yaml
# soc2-collect.config.yaml

github:
  token: "ghp_xxxxxxxxxxxxxxxxxxxx"   # your GitHub PAT
  org: "acme-corp"                    # your GitHub org name

aws:
  region: us-east-1                   # AWS region to collect from
  lookback_days: 90                   # days of history (max 90 for CloudTrail)

terraform:
  state_paths:
    - ./terraform                     # directory — scanned recursively for *.tfstate
    - ./infra/prod.tfstate            # or a specific file
```

### Using environment variables instead of a config file

AWS credentials are always read from the environment — you don't need to put them in the config. For GitHub, you can pass the token inline:

```bash
GITHUB_TOKEN=ghp_xxx soc2-collect --config soc2-collect.config.yaml
```

Or override individual values with CLI flags (see §5).

---

## 4. How to run it

### Step 1 — choose your invocation method

The npm package (`soc2-collect@beta`) is the intended distribution channel, but if it isn't published to the registry yet, run directly from source:

```bash
# From source (always works)
npm run build
node dist/backend/cli.js --config soc2-collect.config.yaml

# Once published to npm
soc2-collect --config soc2-collect.config.yaml
```

Both are equivalent. The rest of this section uses the `soc2-collect` form for brevity.

---

### Step 2 — decide which sources to enable

You don't need all three sources for a first run. Start with what you have credentials for.

#### Option A — Terraform only (no credentials needed)

If you have local `.tfstate` files but no GitHub or AWS credentials yet, this is the fastest way to get a first run working:

```bash
soc2-collect --config soc2-collect.config.yaml --no-github --no-aws
```

This gives you evidence for CC5.1, CC6.6, and CC8.1 from your infrastructure-as-code. Everything else shows INSUFFICIENT — that's expected and not an error.

#### Option B — GitHub only

```bash
soc2-collect --config soc2-collect.config.yaml --no-aws --no-terraform
```

Covers CC1.3, CC1.5, CC6.1–CC6.4, CC8.1. Requires a GitHub PAT in your config.

#### Option C — AWS only

```bash
soc2-collect --config soc2-collect.config.yaml --no-github --no-terraform
```

Covers CC4.1, CC4.2, CC5.2, CC6.1–CC6.8, CC7.1–CC7.5. Requires AWS credentials in your environment.

#### Option D — Full run (all sources)

```bash
soc2-collect --config soc2-collect.config.yaml
```

Runs all collectors concurrently. A failed source (e.g. bad AWS credentials) produces a warning and a `collection-error` record in `evidence.json` — it does not abort the run.

---

### Step 3 — validate before committing to a full run

Use `--dry-run` to check that credentials work and sources are reachable before writing any files:

```bash
soc2-collect --config soc2-collect.config.yaml --dry-run
```

This connects to all configured sources, reports what would be collected, and exits — no `evidence.json` or `report.md` is written. The exit code still reflects control status (0 = all PASS, 1 = gaps found), making it safe for CI health checks.

---

### Step 4 — run and read the report

```bash
soc2-collect --config soc2-collect.config.yaml
# Output: ./soc2-output/YYYY-MM-DD/evidence.json
#         ./soc2-output/YYYY-MM-DD/report.md
```

Open `report.md` first. It shows PASS / PARTIAL / INSUFFICIENT per control with a plain-English explanation of what's missing. Share `evidence.json` with your auditor as the supporting artefact.

---

### Other common scenarios

```bash
# Collect evidence for specific controls only
soc2-collect --config soc2-collect.config.yaml --controls CC6.1,CC6.2,CC8.1

# Write output to a named directory instead of the date-stamped default
soc2-collect --config soc2-collect.config.yaml --output ./audit-2026-q2

# Shorten the lookback window (useful for faster test runs)
soc2-collect --config soc2-collect.config.yaml --lookback-days 7

# See verbose API-level logging
soc2-collect --config soc2-collect.config.yaml --verbose
```

> **CloudTrail cap:** the `LookupEvents` API is hard-capped at 90 days regardless of `--lookback-days`. For longer windows you need CloudTrail logs in S3, which is not supported in v1.

---

## 5. CLI flags reference

| Flag | Default | Description |
|---|---|---|
| `--config <path>` | none | YAML or JSON config file path |
| `--output <dir>` | `./soc2-output/<date>` | Output directory for evidence.json and report.md |
| `--controls <ids>` | all | Comma-separated CC control IDs to include (e.g. `CC6.1,CC8.1`) |
| `--dry-run` | off | Validate credentials and sources without writing output files |
| `--lookback-days <n>` | `90` | Days of CloudTrail and GitHub workflow history to collect |
| `--no-github` | off | Skip GitHub collection entirely |
| `--no-aws` | off | Skip all AWS collection (CloudTrail, IAM, Config, S3) |
| `--no-terraform` | off | Skip Terraform state collection |
| `--verbose` | off | Enable debug-level stderr logging |
| `--version` | — | Print version and exit |
| `--help` | — | Print help and exit |

---

## 6. Understanding the output

### Directory structure

```
soc2-output/
└── 2026-05-31/
    ├── evidence.json   ← machine-readable, all evidence records
    └── report.md       ← human-readable, PASS/PARTIAL/INSUFFICIENT per control
```

### evidence.json

```json
{
  "meta": {
    "run_id": "550e8400-e29b-41d4-a716-446655440000",
    "started_at": "2026-05-31T09:00:00.000Z",
    "finished_at": "2026-05-31T09:02:15.342Z",
    "cli_version": "1.0.0-beta.1",
    "schema_version": "1.0.0",
    "controls_evaluated": 33,
    "controls_pass": 8,
    "controls_partial": 4,
    "controls_insufficient": 21,
    "sources_attempted": ["github", "aws-cloudtrail", "aws-iam", "aws-config", "aws-s3", "terraform"],
    "sources_failed": []
  },
  "records": [
    {
      "id": "uuid-v4",
      "source": "github",
      "evidence_type": "branch-protection",
      "control_ids": ["CC8.1"],
      "timestamp": "2026-05-31T09:00:01.000Z",
      "collected_at": "2026-05-31T09:00:01.000Z",
      "evidence_hash": "sha256-hex-of-raw_data",
      "raw_data": {
        "repo": "my-api",
        "branch": "main",
        "required_status_checks": { "strict": true, "contexts": ["ci/tests"] },
        "required_pull_request_reviews": { "required_approving_review_count": 1 },
        "enforce_admins": true,
        "allow_force_pushes": false
      }
    }
  ]
}
```

**Key fields:**
- `evidence_hash` — SHA-256 of the `raw_data` content with keys sorted. Identical across runs if the underlying data hasn't changed. Use this to detect changes between audit periods.
- `source` — which collector produced the record (`github`, `aws-iam`, `terraform`, etc.)
- `evidence_type` — what kind of evidence it is (see §7)
- `control_ids` — which CC controls this record counts toward

### report.md

Organized by CC group (CC1 through CC9). Each control shows:

```
### CC6.1 — Logical access security measures

**Status:** PARTIAL

**Evidence collected:**
- iam-user-list: 3 records
- iam-mfa-status: 3 records

**Findings:**
- IAM user "alice@acme.com" has no MFA device enrolled.

**Missing evidence types:**
- iam-password-policy
```

**Status meanings:**

| Status | Meaning |
|---|---|
| **PASS** | All required evidence types collected, no adverse findings |
| **PARTIAL** | Some evidence collected but findings exist or required types are missing |
| **INSUFFICIENT** | No evidence collected for this control, or control requires manual evidence |

---

## 7. What evidence is collected

### GitHub

| Evidence type | What it captures | Requires |
|---|---|---|
| `branch-protection` | Required status checks, force-push protection, admin enforcement per repo | `repo` scope |
| `pr-review-requirements` | Required approver count, code owner reviews, stale review dismissal | `repo` scope |
| `github-workflow-runs` | CI/CD run history — status, conclusion, actor, branch (last N days) | `repo` scope |
| `github-org-members` | Org member list with roles (`admin`/`member`) and outside collaborators | `read:org` scope |

### AWS — IAM

| Evidence type | What it captures |
|---|---|
| `iam-user-list` | All IAM users, creation date, password last used |
| `iam-mfa-status` | MFA device enrollment per user (virtual, hardware, TOTP) |
| `iam-access-key-age` | Access key age in days and last-used date |
| `iam-password-policy` | Account-level password complexity and rotation policy |
| `iam-role-policies` | All IAM roles and their attached managed policies |

### AWS — CloudTrail

| Evidence type | What it captures |
|---|---|
| `cloudtrail-events` | `ConsoleLogin`, `CreateUser`, `DeleteUser`, `AttachUserPolicy`, `DetachRolePolicy`, `CreateAccessKey`, `DeleteAccessKey`, `PutBucketPolicy`, `PutBucketAcl` events for the lookback window |

> **Note:** CloudTrail collection is capped at 10,000 events per event type to prevent out-of-memory issues on large accounts. You will see a `[WARN]` on stderr if the cap is hit.

### AWS — Config

| Evidence type | What it captures |
|---|---|
| `aws-config-compliance` | Compliance status (COMPLIANT / NON_COMPLIANT / NOT_APPLICABLE) for all active Config rules |

> If AWS Config is not enabled in your account, collection returns a named error (`CONFIG_NOT_ENABLED`) rather than silently producing no evidence. The report will say INSUFFICIENT for the affected controls.

### AWS — S3

| Evidence type | What it captures |
|---|---|
| `s3-public-access-block` | Account and bucket-level public access block settings |
| `s3-bucket-policy` | Bucket policy JSON (or `null` if no policy is set) |

### Terraform

| Evidence type | What it captures |
|---|---|
| `terraform-resource` | All resource instances from every `.tfstate` file — resource type, name, mode, and attributes |

> **Security:** Known secret attribute names are redacted before storage. The following keys are replaced with `[REDACTED]`: `password`, `secret`, `secret_string`, `secret_binary`, `private_key`, `token`, `access_key`, `secret_key`, `client_secret`, `connection_string`, `master_password`, `db_password`, `master_db_password`, `auth_token`, `bearer_token`, `oauth_token`, `api_token`, `client_password`, `service_account_key`. If your Terraform modules use non-standard attribute names for secrets, review `evidence.json` before sharing.

---

## 8. Control coverage

### Automated controls (20 of 33)

These controls are populated from GitHub, AWS, or Terraform data:

| Control | Description | Evidence sources |
|---|---|---|
| CC1.3 | Organizational structure | `github-org-members` |
| CC1.5 | Accountability | `iam-user-list`, `github-org-members` |
| CC4.1 | Monitoring controls | `aws-config-compliance`, `cloudtrail-events` |
| CC4.2 | Evaluation of control deficiencies | `aws-config-compliance` |
| CC5.1 | Infrastructure as code | `terraform-resource` |
| CC5.2 | Control activities over technology | `aws-config-compliance`, `iam-role-policies` |
| CC6.1 | Logical access controls | `iam-user-list`, `iam-mfa-status`, `iam-password-policy` |
| CC6.2 | Authentication | `iam-mfa-status`, `cloudtrail-events` |
| CC6.3 | Authorization | `iam-role-policies`, `github-org-members` |
| CC6.4 | Access removal | `cloudtrail-events`, `iam-access-key-age` |
| CC6.5 | Data protection | `s3-bucket-policy`, `s3-public-access-block` |
| CC6.6 | Infrastructure security | `terraform-resource` |
| CC6.7 | Data transmission | `s3-bucket-policy` |
| CC6.8 | Vulnerability management | `aws-config-compliance`, `iam-role-policies` |
| CC7.1 | System monitoring | `aws-config-compliance`, `cloudtrail-events` |
| CC7.2 | Anomaly detection | `cloudtrail-events` |
| CC7.3 | Incident monitoring | `aws-config-compliance` |
| CC7.4 | Incident response | `cloudtrail-events` |
| CC7.5 | Incident recovery | `cloudtrail-events` |
| CC8.1 | Change management | `branch-protection`, `pr-review-requirements`, `github-workflow-runs` |

### Manual-only controls (13 of 33)

These controls require documentation that cannot be collected automatically. They always show **INSUFFICIENT** in the report, with a note describing what evidence an auditor will ask for.

| Control | What your auditor will want |
|---|---|
| CC1.1 | Management philosophy statement, code of conduct |
| CC1.2 | Board meeting minutes, audit committee charter |
| CC1.4 | Job descriptions, training records, performance reviews |
| CC2.1 | Internal security policy documentation |
| CC2.2 | External security policy (e.g. trust center, website) |
| CC2.3 | Customer-facing security commitments, SLA documentation |
| CC3.1 | Formal risk assessment process documentation |
| CC3.2 | Risk register |
| CC3.3 | Risk scoring methodology |
| CC3.4 | Risk treatment decisions |
| CC5.3 | Vendor risk assessments, SOC 2 reports from key vendors |
| CC9.1 | Business continuity / disaster recovery plan |
| CC9.2 | Vendor contracts with security terms |

---

## 9. Exit codes

| Code | Meaning |
|---|---|
| `0` | All controls PASS |
| `1` | One or more controls are PARTIAL or INSUFFICIENT |
| `2` | Fatal error (config load failure, output write failure, all controls unknown) |

These codes work the same in `--dry-run` mode, making the tool safe to use in CI health checks.

```bash
soc2-collect --config config.yaml && echo "All controls passing" || echo "Gaps found — check report.md"
```

---

## 10. Troubleshooting

### `[WARN] [aws-config] AWS Config is not enabled`

AWS Config is not turned on in the specified region. The controls that depend on Config rules (CC4.1, CC4.2, CC5.2, CC6.8, CC7.1, CC7.3) will be INSUFFICIENT until Config is enabled. Enable it at https://console.aws.amazon.com/config/

### `[WARN] [github] rate limit low remaining=N`

Your GitHub token has fewer than 100 API calls remaining. The collection will continue but may fail partway through on large orgs. Wait for the rate limit to reset (shown in `resets_at`) and re-run.

### `[WARN] [aws-cloudtrail] event cap reached event=ConsoleLogin cap=10000`

Your account has more than 10,000 of this event type in the lookback window. The oldest events are omitted. This is expected on active production accounts — the cap prevents out-of-memory failures. The most recent 10,000 events are kept.

### `[WARN] [terraform] path not found, skipping path=./terraform`

The path in your config does not exist on disk. Check the `state_paths` value in your config file. If you use a remote Terraform backend, pull the state locally first:

```bash
terraform state pull > local.tfstate
```

Then set `state_paths: [./local.tfstate]` in your config.

### `[WARN] [cli] unknown control ID "CC10.1" — ignored`

The `--controls` flag was given a control ID that doesn't exist in the 2017 AICPA TSC framework. Valid IDs are CC1.1–CC9.2. Check spelling.

### All controls show INSUFFICIENT

This usually means credentials failed silently. Run with `--verbose` to see all API call details:

```bash
soc2-collect --config config.yaml --verbose 2>&1 | head -50
```

Or use `--dry-run` to validate credentials before a full run.

### report.md shows "Collector failed: aws-iam"

The IAM collector encountered an error. The most common causes:
- **Access denied**: the IAM user/role lacks one of the required permissions
- **No such entity**: the account has no password policy set (run `aws iam get-account-password-policy` to confirm)
- **Network**: VPN or proxy blocking AWS API calls

The `collection-error` records in `evidence.json` contain the exact error message and affected evidence types.

---

## 11. Running in Docker

If you don't want to install Node.js locally:

**Dockerfile** (create at project root):

```dockerfile
FROM node:18-alpine
WORKDIR /app
COPY package*.json ./
RUN npm ci --omit=dev
COPY dist/ ./dist/
COPY src/backend/mapping/ ./src/backend/mapping/
COPY src/backend/engine/schema.json ./src/backend/engine/schema.json
ENTRYPOINT ["node", "dist/backend/cli.js"]
```

**Build:**

```bash
npm run build
docker build -t soc2-collect .
```

**Run:**

```bash
docker run --rm \
  -v "$(pwd)/soc2-collect.config.yaml:/app/soc2-collect.config.yaml:ro" \
  -v "$(pwd)/terraform:/app/terraform:ro" \
  -v "$(pwd)/soc2-output:/app/soc2-output" \
  -e AWS_ACCESS_KEY_ID="$AWS_ACCESS_KEY_ID" \
  -e AWS_SECRET_ACCESS_KEY="$AWS_SECRET_ACCESS_KEY" \
  -e AWS_SESSION_TOKEN="$AWS_SESSION_TOKEN" \
  soc2-collect \
  --config /app/soc2-collect.config.yaml \
  --output /app/soc2-output
```

Output lands in `./soc2-output/` on your host. You can also mount `~/.aws` instead of passing env vars:

```bash
-v "$HOME/.aws:/root/.aws:ro"
```

---

## 12. Limitations

### CloudTrail lookback is capped at 90 days

The `LookupEvents` API supports a maximum of 90 days. For a Type II audit covering 12 months, you need CloudTrail logs stored in S3 and queried via Athena — not supported in v1. Your auditor will want the full audit period covered; plan accordingly.

### Single AWS account per run

The tool connects to one AWS account per invocation. To collect evidence across multiple accounts, run it once per account with different credentials and different `--output` directories, then combine the evidence.json files manually.

### GitHub only — no GitLab, Bitbucket, or ADO

Only GitHub orgs via the GitHub REST API are supported. Local git clones are not a substitute — the tool reads API data (branch protection rules, PR reviews, workflow runs) that does not exist in a local `.git` directory.

### GitHub PAT only — no GitHub App

Personal Access Tokens are the only authentication method in v1. GitHub App installation (which supports fine-grained org-level permissions and webhook-based collection) is a v2 enhancement.

### No SAML/SSO evidence

`github-saml-sso` evidence (CC6.2, CC6.3) is listed in the control map but not collected in v1. The GitHub API endpoint for SAML credential authorizations requires elevated scopes not included in the standard PAT. These controls will show PARTIAL regardless of your SAML configuration.

### Terraform outputs are not collected

The `outputs` block in `.tfstate` files is intentionally skipped — outputs frequently contain plaintext secrets. Only `resources` are collected.

### Manual controls always show INSUFFICIENT

The 13 manual-only controls (governance, risk, vendor management) cannot be satisfied by any automated collection. They are included in the report to remind you to gather this documentation separately before your audit.

### `evidence.json` is not a complete audit package

The tool collects evidence. A SOC 2 Type II audit also requires narrative control descriptions, management assertions, and testing performed by a licensed CPA firm. Share `evidence.json` and `report.md` with your auditor as supporting artifacts, not as a substitute for the audit itself.
