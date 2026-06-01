# soc2-collect

A CLI tool that automatically gathers SOC 2 Type II audit evidence from your GitHub organization, AWS account, and local Terraform state files. Maps every piece of evidence to the AICPA 2017 Common Criteria controls (CC1–CC9), flags gaps, and produces two outputs:

- **`evidence.json`** — machine-readable records, one per evidence item, each with a stable SHA-256 hash for change detection across runs
- **`report.md`** — human-readable summary with PASS / PARTIAL / INSUFFICIENT status per control

Built for startup engineering and security teams preparing for their first SOC 2 Type II audit.

---

## What it collects

| Source | Evidence |
|---|---|
| **GitHub** | Branch protection rules, PR review requirements, Actions workflow history, org member roles |
| **AWS IAM** | Users, MFA enrollment, access key age, password policy, role policies |
| **AWS CloudTrail** | Console logins, access changes, policy modifications (90-day window) |
| **AWS Config** | Compliance status of all active Config rules |
| **AWS S3** | Bucket policies and public-access-block settings |
| **Terraform** | All managed resources from local `.tfstate` files |

20 of the 33 CC controls can be populated automatically. The remaining 13 (governance, risk, vendor management) require manual documentation — the report tells you exactly what to gather for each.

---

## Quick start

### Prerequisites

- Node.js 18+
- A GitHub Personal Access Token with `read:org` and `repo` scopes
- AWS credentials (env vars, `~/.aws/credentials`, or instance profile) with read-only access to IAM, CloudTrail, Config, and S3
- Local `.tfstate` files (run `terraform state pull > local.tfstate` if you use a remote backend)

### Install

```bash
npm install -g soc2-collect@beta
```

Or run from source:

```bash
git clone <this-repo>
cd soc2-collect
npm install && npm run build
```

### Configure

```bash
cp soc2-collect.config.example.yaml soc2-collect.config.yaml
# Edit the file: add your GitHub token, org name, and Terraform state paths
```

### Run

```bash
soc2-collect --config soc2-collect.config.yaml
```

Output lands in `./soc2-output/YYYY-MM-DD/`. Open `report.md` to see your control coverage at a glance.

---

## Usage examples

```bash
# Full run — all sources
soc2-collect --config soc2-collect.config.yaml

# Skip sources you don't have yet
soc2-collect --config soc2-collect.config.yaml --no-aws
soc2-collect --config soc2-collect.config.yaml --no-github --no-aws   # Terraform only

# Validate credentials without writing any files
soc2-collect --config soc2-collect.config.yaml --dry-run

# Collect evidence for specific controls only
soc2-collect --config soc2-collect.config.yaml --controls CC6.1,CC6.2,CC8.1

# Extend or shorten the lookback window (default: 90 days)
soc2-collect --config soc2-collect.config.yaml --lookback-days 30

# Write output to a specific directory
soc2-collect --config soc2-collect.config.yaml --output ./audit-2026-q2
```

### Exit codes

| Code | Meaning |
|---|---|
| `0` | All controls PASS |
| `1` | One or more controls PARTIAL or INSUFFICIENT |
| `2` | Fatal error (bad config, write failure) |

The exit code is the same in `--dry-run` mode, so the tool is safe to use in CI:

```bash
soc2-collect --config config.yaml --dry-run || echo "Compliance gaps found"
```

---

## Docker

```bash
# Build
npm run build && docker build -t soc2-collect .

# Run
docker run --rm \
  -v "$(pwd)/soc2-collect.config.yaml:/app/soc2-collect.config.yaml:ro" \
  -v "$(pwd)/terraform:/app/terraform:ro" \
  -v "$(pwd)/soc2-output:/app/soc2-output" \
  -e AWS_ACCESS_KEY_ID="$AWS_ACCESS_KEY_ID" \
  -e AWS_SECRET_ACCESS_KEY="$AWS_SECRET_ACCESS_KEY" \
  -e AWS_SESSION_TOKEN="$AWS_SESSION_TOKEN" \
  soc2-collect --config /app/soc2-collect.config.yaml --output /app/soc2-output
```

---

## Documentation

See [USER_GUIDE.md](./USER_GUIDE.md) for the full reference, including:

- **[How to run it](./USER_GUIDE.md#4-how-to-run-it)** — step-by-step guide covering running from source, partial runs (Terraform-only, GitHub-only, AWS-only), dry-run validation, and common scenarios
- Full configuration reference
- Complete evidence type descriptions (including secret-redaction behaviour for Terraform)
- All 33 CC controls with their evidence sources and manual requirements
- Troubleshooting common errors
- Detailed output format documentation

---

## Limitations

- **CloudTrail lookback is capped at 90 days** by the AWS API. For 12-month Type II audits you need CloudTrail logs in S3 (not supported in v1).
- **Single AWS account per run.** Run once per account with different credentials.
- **GitHub only** — no GitLab, Bitbucket, or Azure DevOps.
- **Local Terraform state files only.** Use `terraform state pull > local.tfstate` for remote backends.
- **No SAML/SSO evidence** in v1 — those controls will show PARTIAL regardless of your SSO configuration.
- `evidence.json` is supporting material for your audit, not a substitute for work performed by a licensed CPA firm.

---

## Contributing

1. Fork the repo and create a branch
2. `npm install && npm run build && npm test` — all 184 tests must pass
3. Open a pull request

---

## Built with Stagecraft

This project was designed and built using [Stagecraft](https://github.com/telus-labs/stagecraft) — a pipeline framework for AI-assisted software delivery. Stagecraft drove the full development lifecycle: requirements → design → security review → red-team → peer review → QA → deploy → retrospective, with each stage gated by structured JSON artifacts and human sign-off.

---

## License

[MIT](./LICENSE) © 2026 Mumit Khan
