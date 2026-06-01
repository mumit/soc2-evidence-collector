# Product Brief — soc2-collect CLI

**Track:** full  
**Stage:** 01 — Requirements  
**Date:** 2026-05-30  

---

## 1. Problem Statement

Startups preparing for their first SOC 2 Type II audit face a manual, error-prone, and time-consuming evidence-gathering process. Engineering and security leads must manually pull logs, screenshots, and configuration exports from GitHub, AWS, and infrastructure-as-code systems — then hand-sort them against the 29 Common Criteria controls. This takes days, produces inconsistent artefacts, and leaves gaps that only surface during the auditor review.

`soc2-collect` eliminates that manual work by connecting directly to a company's GitHub org, AWS account, and Terraform state files, programmatically collecting evidence mapped to each control, and producing a machine-readable evidence store plus a human-readable gap report — in a single CLI invocation.

---

## 2. User Stories

**US-1:** As a startup security lead, I want to run a single CLI command that collects evidence across GitHub, AWS, and Terraform so that I don't have to manually pull data from three different systems.

**US-2:** As an engineering lead preparing for a SOC 2 audit, I want each piece of evidence clearly mapped to the control it satisfies so that I can hand auditors a structured, traceable package.

**US-3:** As a security lead, I want a per-control PASS/PARTIAL/INSUFFICIENT status report so that I can immediately see which controls need remediation before the audit window opens.

**US-4:** As a developer integrating this into an audit workflow, I want machine-readable output (`evidence.json`) with a stable schema including a content hash so that I can diff runs over time and detect evidence drift.

**US-5:** As a security lead, I want the tool to be stateless and re-runnable so that I can run it on demand without worrying about stale state or database migrations.

---

## 3. Acceptance Criteria

### GitHub integration

**AC-1:** Given a valid GitHub personal access token and org name, the CLI lists all repositories in the org and retrieves branch protection rules (required reviews, dismiss stale reviews, require status checks) for each default branch.

**AC-2:** The CLI collects evidence of PR code-review requirements: number of required approving reviewers, whether CODEOWNERS reviews are required, and whether force-pushes to the default branch are blocked.

**AC-3:** The CLI collects GitHub Actions workflow run history for the past N days (configurable, default 90) per repository, recording at minimum: workflow name, run status, triggering event, and actor.

**AC-4:** The CLI retrieves the list of org members and their roles (owner/member), outside collaborators per repository, and any configured SAML/SSO enforcement status.

### AWS integration

**AC-5:** Given valid AWS credentials (environment variables, instance profile, or shared credentials file), the CLI reads CloudTrail event history for the past N days (configurable, default 90 days) covering: `CreateUser`, `DeleteUser`, `AttachUserPolicy`, `DetachUserPolicy`, `CreateRole`, `DeleteRole`, `PutBucketPolicy`, `ConsoleLogin`, and related IAM/access-change events.

**AC-6:** The CLI reads IAM users, groups, roles, and attached policies, including: MFA device enrollment per user, access key age and last-used date, and password policy configuration.

**AC-7:** The CLI reads AWS Config compliance evaluation results for all active Config rules in the account, recording rule name, compliance type (COMPLIANT/NON_COMPLIANT/NOT_APPLICABLE), and evaluation timestamp.

**AC-8:** The CLI reads S3 bucket policies and public-access-block settings for all buckets in the account.

### Terraform state integration

**AC-9:** Given a file path or directory path, the CLI parses `.tfstate` files and extracts resource types, resource names, and key configuration attributes (e.g., IAM role ARNs, security group rules, KMS key IDs, S3 bucket names) as evidence of declared infrastructure.

**AC-10:** When a directory path is provided, the CLI recursively scans for all `*.tfstate` files and processes each one; results are aggregated into the evidence set.

### Evidence structure

**AC-11:** Every evidence record in `evidence.json` contains exactly these fields:
  - `id` (UUID v4, stable within a run)
  - `source` (string: `github`, `aws-cloudtrail`, `aws-iam`, `aws-config`, `aws-s3`, `terraform`)
  - `timestamp` (ISO-8601 UTC)
  - `collected_at` (ISO-8601 UTC — time the CLI fetched the record)
  - `control_ids` (array of strings, e.g. `["CC6.1", "CC6.2"]`)
  - `evidence_type` (string, e.g. `branch-protection`, `iam-mfa-status`)
  - `evidence_hash` (SHA-256 hex of the JSON-serialised `raw_data` field, deterministic key sort)
  - `raw_data` (object — the source payload as returned by the API or parsed from file)

**AC-12:** `evidence.json` is an object with two top-level keys: `"meta"` (run metadata) and `"records"` (array of evidence records). The schema is validated against a bundled JSON Schema before the file is written; the CLI exits with a non-zero code if validation fails.

### Control status logic

**AC-13:** Controls are classified as:
  - **PASS** — all expected evidence types for the control are present and no evidence record indicates a non-compliant state.
  - **PARTIAL** — some expected evidence types are present but at least one required type is missing, or at least one record indicates a non-compliant finding (e.g., user without MFA, public S3 bucket).
  - **INSUFFICIENT** — no evidence records are mapped to this control.

**AC-14:** All 29 SOC 2 Common Criteria controls (CC1.1 through CC9.9, scoped to the 2017 TSC framework — 29 controls total) appear in both outputs, even when no evidence is collected for a control.

### Output files

**AC-15:** `report.md` is a Markdown document with one section per CC control group (CC1–CC9). Each section lists every control within the group with its status badge (`PASS` / `PARTIAL` / `INSUFFICIENT`), the count of evidence records mapped to it, and a bulleted list of findings for PARTIAL controls.

**AC-16:** Both output files are written to an output directory specified by `--output` (default: `./soc2-output/<ISO-date>/`). The directory is created if it does not exist.

### CLI behaviour

**AC-17:** The CLI is invoked as `soc2-collect [options]` and accepts a YAML or JSON config file via `--config <path>` that can supply all credential and path options. CLI flags override config-file values.

**AC-18:** If a data source connection fails (network error, auth failure, permission denied), the CLI logs a structured warning to stderr and continues collecting from remaining sources. The affected controls are marked INSUFFICIENT or PARTIAL as appropriate, and the failing source is noted in `report.md`.

**AC-19:** Progress messages are written to stderr; `evidence.json` and `report.md` are written to the output directory only (not stdout).

**AC-20:** The CLI exits with code `0` if every control is PASS, code `1` if any control is PARTIAL or INSUFFICIENT, and code `2` for fatal errors (missing required config, unreadable output directory).

**AC-21:** Running the CLI twice with identical inputs and external state produces `evidence.json` files where every `evidence_hash` value is identical (deterministic hashing; `collected_at` may differ).

**AC-22:** `--dry-run` flag causes the CLI to connect to all sources and validate credentials without writing output files, reporting what would be collected.

**AC-23:** `--controls <CC6.1,CC7.2,...>` flag restricts collection to only the specified controls, reducing API calls for targeted re-runs.

---

## 4. Out of Scope (v1)

- **Non-common-criteria TSCs:** Availability, Confidentiality, Processing Integrity, and Privacy trust service criteria are not covered. Only the 29 Common Criteria (CC1–CC9) are in scope.
- **Automated remediation:** The tool identifies gaps; it does not fix them.
- **Non-AWS cloud providers:** GCP, Azure, and other clouds are not supported.
- **CI/CD pipeline integration:** No GitHub Actions/Jenkins plugin; v1 is a manual CLI invocation only.
- **Persistent database or state store:** No database, no caching between runs. Every run re-fetches all data.
- **SOC 2 Type I:** Designed for Type II (operating effectiveness over time), though output may be partially useful for Type I point-in-time assessments.
- **Evidence submission to auditor portals:** The tool produces files for manual upload; no direct integration with audit platforms (Vanta, Drata, Secureframe, etc.).
- **Multi-account AWS aggregation:** v1 targets a single AWS account per run. Multi-account via AWS Organizations is a v2 concern.
- **Custom or extended control frameworks:** Only the 29 SOC 2 CC controls are mapped. Custom frameworks are not supported.
- **Human-process-only controls:** Controls that require evidence from HR systems, vendor contracts, or physical security (e.g., CC1.3 board oversight) are flagged as INSUFFICIENT with an explanatory note rather than attempting to automate collection.

---

## 5. Open Questions

**OQ-1:** Should the CC control mapping follow the **2017 AICPA TSC framework** (29 CC controls) or the **2022 revised framework**? This affects which sub-criteria exist. Assumption: 2017 framework until explicitly updated.

**OQ-2:** For **GitHub authentication**, should the CLI support only Personal Access Tokens (PAT), or also GitHub App tokens (installation tokens)? PAT-only simplifies v1 but GitHub Apps are the preferred pattern for org-level access.

**OQ-3:** What is the **configurable time window** for CloudTrail and GitHub workflow history? Default assumed 90 days (minimum for Type II), but some auditors ask for 12 months.

**OQ-4:** For **Terraform state**, should the CLI support remote state backends (S3, Terraform Cloud) in addition to local `.tfstate` files? v1 is assumed to be local files only, but remote backend access would significantly expand coverage.

**OQ-5:** Should `evidence_hash` be computed from the **raw API response** before any normalization, or from the **normalized evidence record** stored in `raw_data`? This affects reproducibility when the API response format changes.

**OQ-6:** For controls where **no automated evidence is possible** (e.g., CC1.2 — management philosophy and operating style), should the CLI emit a placeholder record of type `manual-required` or simply leave the control INSUFFICIENT?

**OQ-7:** Is there a requirement to support **AWS GovCloud** or **FIPS endpoints**?

---

## 6. Rollback Plan

`soc2-collect` is a stateless CLI tool with no server component and no shared infrastructure. Rollback is:

1. If published to npm: `npm unpublish soc2-collect@<bad-version>` (within 72 hours) or publish a patch version.
2. Users on a bad version can pin to the previous version: `npm install -g soc2-collect@<good-version>`.
3. There is no server-side state to roll back. No database, no deployed service.

---

## 7. Feature Flag / Rollout Strategy

No feature flags. This is a standalone CLI with no runtime server. Rollout follows npm semver:

- Publish as `1.0.0-beta.1` for early adopters.
- Promote to `1.0.0` stable after at least two real audit-prep runs validate the control mappings.
- Breaking changes to the `evidence.json` schema increment the major version.

No canary or staged rollout required — each user installs independently.

---

## 8. Data Migration Safety

None — no data layer changes. The CLI reads from external APIs (GitHub REST API, AWS SDK) and local files (Terraform `.tfstate`), and writes to a local output directory. There are no databases, no schemas, and no migrations in any version of this tool.

---

## 9. Observability Requirements

| Acceptance Criterion | Observable Signal |
|---|---|
| AC-1 – AC-4 (GitHub collection) | Structured log line on stderr: `[github] collected N records from M repos` |
| AC-5 – AC-8 (AWS collection) | Structured log line per service: `[aws-cloudtrail] N events collected`, `[aws-iam] N users` |
| AC-9 – AC-10 (Terraform) | `[terraform] N resources from M state files` |
| AC-12 (schema validation) | `[output] evidence.json schema validation PASS/FAIL` |
| AC-13 (control status) | Summary table on stderr: `CC1: 3 PASS, 1 PARTIAL, 0 INSUFFICIENT` |
| AC-18 (partial failure) | Warning log: `[WARN] source aws-config failed: <reason> — affected controls: CC7.1` |
| AC-20 (exit code) | Exit code `0` / `1` / `2` observable in CI or shell scripts |
| AC-21 (determinism) | `evidence_hash` field in each record — compare between runs via `jq` |

Each run also writes a `meta` block in `evidence.json` capturing: `run_id` (UUID), `started_at`, `finished_at`, `cli_version`, `controls_evaluated`, `controls_pass`, `controls_partial`, `controls_insufficient`.

---

## 10. SLO / Error-Budget Impact

None expected. `soc2-collect` is a stateless CLI with no service component. It does not affect any existing service's availability, latency, or error-rate envelope.

---

## 11. Cost Impact

- **AWS API calls:** CloudTrail `LookupEvents`, IAM `ListUsers`/`GetAccountPasswordPolicy`, Config `GetComplianceDetailsByConfigRule`, S3 `ListBuckets`/`GetBucketPolicy` — all within the free tier or negligible cost for a typical startup account (<$0.01 per run).
- **GitHub API:** GitHub REST API v3 has a 5,000 req/hour rate limit for authenticated requests. A typical org with 20–50 repos is well within this limit per run.
- **No additional infrastructure required.** Runs locally on the user's machine.
