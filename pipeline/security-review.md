# Security Review — soc2-collect CLI

**Stage:** 04b — Security Review  
**Date:** 2026-05-30  
**Track:** full  
**Veto:** No  
**Status:** PASS  

---

## Triggering Conditions Reviewed

1. New external API integrations: GitHub REST API (`@octokit/rest`), AWS SDK v3 (CloudTrail, IAM, Config, S3)
2. Credential handling: GitHub PAT token, AWS credential chain
3. Sensitive output: `raw_data` in `evidence.json` may contain IAM policies, CloudTrail actor ARNs
4. Local file parsing: Terraform `.tfstate` files which may contain secrets

---

## Findings

### SEC-01 — Terraform attribute secrets leaked into evidence.json [FIXED]

**Severity:** High (before fix) → Resolved  
**Location:** `src/backend/collectors/terraform.ts`

**Issue:** The Terraform collector stored `instance.attributes` verbatim in `raw_data`. Common resource types (`aws_db_instance`, `aws_secretsmanager_secret_version`, `aws_rds_cluster`) include plaintext values for keys such as `password`, `master_password`, `secret_string`, `private_key`. These would have been written into `evidence.json` in cleartext.

**Fix applied:** Added `redactAttributes()` function with a deny-list of known secret keys (`password`, `secret`, `secret_string`, `secret_binary`, `private_key`, `token`, `access_key`, `secret_key`, `client_secret`, `connection_string`, `master_password`). Values for these keys are replaced with `[REDACTED]` before storage. Compiled and tested — 170/170 pass.

**Residual risk:** The deny-list approach misses custom or unknown secret attribute names. Users whose Terraform modules use non-standard attribute names for secrets should review their `evidence.json` before sharing with auditors. Document this in the README.

---

### SEC-02 — Output directory world-readable by default [FIXED]

**Severity:** Medium (before fix) → Resolved  
**Location:** `src/backend/output/evidence-writer.ts`, `src/backend/cli.ts`

**Issue:** `mkdirSync(outputDir, { recursive: true })` creates the directory with the process umask (typically `0755`), making it readable by all users on the system. `evidence.json` contains IAM policies and CloudTrail records — sensitive to any user on a shared machine.

**Fix applied:** Both `mkdirSync` calls now use `mode: 0o700` (owner read/write/execute only). Compiled and tested — 170/170 pass.

---

### SEC-03 — Credentials confirmed absent from all log output [PASS]

**Severity:** N/A  
**Location:** `src/backend/cli.ts`, `src/backend/collectors/github.ts`

The GitHub PAT token is passed only to `new Octokit({ auth: token })`. It does not appear in any `log()` call, `process.stderr.write()` call, or `raw_data` field. AWS credentials flow entirely through the SDK credential provider chain (environment variables, `~/.aws/credentials`, instance profile) — they are never read into application code, never logged. **No credential leakage identified.**

---

### SEC-04 — YAML config loading is safe [PASS]

**Severity:** N/A  
**Location:** `src/backend/config.ts`

`js-yaml@4` uses `yaml.load()` which in v4 is safe by default — it uses `DEFAULT_SAFE_SCHEMA` which excludes JavaScript function constructors. Arbitrary code execution via a malicious YAML config file is not possible. No `yaml.loadAll()` or `UNSAFE_SCHEMA` usage found.

---

### SEC-05 — AJV schema validation cannot be manipulated [PASS]

**Severity:** N/A  
**Location:** `src/backend/output/evidence-writer.ts`

The JSON Schema is loaded from the bundled `src/backend/engine/schema.json` at startup — it is not user-controlled. No user input flows into the AJV schema definition. The `require('ajv-formats')` dynamic import uses a fixed string, not user input. The `strict: false` mode suppresses unknown-format errors (appropriate since `ajv-formats` was not guaranteed to be present at time of writing).

---

### SEC-06 — Path traversal in terraform.state_paths [ACCEPTED, DOCUMENTED]

**Severity:** Low (informational)  
**Location:** `src/backend/collectors/terraform.ts`

The `state_paths` array comes from the user's config file. A malicious config could specify arbitrary paths (e.g., `/etc`) for directory scanning. However:
1. The collector only reads files ending in `.tfstate` — `/etc` contains no `.tfstate` files.
2. The threat model is a user running the CLI on their own machine — they already have filesystem access.
3. In a shared CI environment, config files should be treated as trusted (same access level as source code).

**Decision:** Accepted. No code change warranted for v1. Document in security notes.

---

### SEC-07 — raw_data sensitivity warning required [DOCUMENTATION]

**Severity:** Low (documentation gap)  
**Location:** Output: `evidence.json`

`evidence.json` contains IAM policy JSON, CloudTrail event records (with actor ARNs, source IPs, user agents), S3 bucket policy statements, and IAM access key metadata. This file is intended for an auditor — it is not a public artefact.

**Required action:** README must include a security warning stating that `evidence.json` and `report.md` are sensitive audit artefacts and must be shared only with the audit team. The output directory is now created with `0o700` permissions (SEC-02 fix) which reduces local exposure.

---

### SEC-08 — GitHub rate limit exhaustion mid-run [WARN, v2]

**Severity:** Low (operational)  
**Location:** `src/backend/collectors/github.ts`

The rate limit check runs once at startup. For orgs with >50 repos, paginating branch protection and workflow runs for each repo may exhaust the 5,000 req/hour GitHub API limit mid-run, resulting in 403 errors that the error handler will treat as collector failures. The collector does not implement per-page rate limit backoff.

**Decision:** Accepted for v1 (typical startup org has <50 repos). Add per-batch rate limit checks in v2. Document the limit in README.

---

## Summary

| Finding | Severity | Status |
|---------|----------|--------|
| SEC-01: Terraform attribute secrets in raw_data | High | Fixed |
| SEC-02: Output directory world-readable | Medium | Fixed |
| SEC-03: Credentials in log output | N/A | Pass |
| SEC-04: YAML safe loading | N/A | Pass |
| SEC-05: AJV schema manipulation | N/A | Pass |
| SEC-06: Path traversal in state_paths | Low | Accepted |
| SEC-07: evidence.json sensitivity docs | Low | Action: README warning |
| SEC-08: GitHub rate limit mid-run | Low | Accepted (v2) |

**Veto: No.** Two issues fixed before gate write. Two accepted with documentation. No blocking findings.
