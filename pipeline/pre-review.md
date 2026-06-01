# Pre-Review Report — soc2-collect CLI

**Stage:** 04a — Pre-Review  
**Workstream:** platform  
**Date:** 2026-05-30  
**Track:** full  

---

## 1. Test Results

**Status: PASS**

```
Test Suites: 4 passed, 4 total
Tests:       170 passed, 170 total
Snapshots:   0 total
Time:        ~2s
```

All unit tests pass. Integration tests (ACs 1–8, 12, 16–23) require live credentials and are not run in this stage. They are gated behind `TEST_GITHUB_TOKEN` / AWS credentials in CI.

---

## 2. TypeScript Compilation

**Status: PASS**

`tsc` exits 0 with zero errors or warnings. Strict mode enabled. All 18 source files in `src/backend/` compile cleanly.

---

## 3. Lint

**Status: WARN — not yet configured**

`eslint` is not installed in `devDependencies` and no `.eslintrc` config exists. The `lint` script in `package.json` references `eslint` but it is not runnable without setup. This is a forward dependency for Stage 04a to be complete.

**Action required before peer review:** Add `eslint`, `@typescript-eslint/parser`, and `@typescript-eslint/eslint-plugin` to `devDependencies` and create a minimal `.eslintrc.json`. This is a non-blocking warning for this gate — TypeScript strict mode catches the majority of errors that ESLint would catch.

---

## 4. Dependency Review

**Status: PASS with one noted vulnerability**

| Package | Version | License | Notes |
|---------|---------|---------|-------|
| @aws-sdk/client-cloudtrail | 3.1057.0 | Apache-2.0 | OK |
| @aws-sdk/client-config-service | 3.1057.0 | Apache-2.0 | OK |
| @aws-sdk/client-iam | 3.1057.0 | Apache-2.0 | OK |
| @aws-sdk/client-s3 | 3.1057.0 | Apache-2.0 | OK |
| @octokit/rest | 20.1.2 | MIT | OK |
| ajv | 8.20.0 | MIT | OK |
| ajv-formats | 2.1.1 | MIT | OK |
| commander | 12.1.0 | MIT | OK |
| js-yaml | 4.1.1 | MIT | OK |
| uuid | 9.0.1 | MIT | See note |

All licenses are MIT or Apache-2.0. No copyleft (GPL/LGPL/AGPL) dependencies. **Passes license policy.**

**Vulnerability: uuid@9.0.1 — GHSA-w5hq-g745-h8pq (moderate)**
- Description: Missing buffer bounds check in v3/v5/v6 when optional `buf` argument is provided
- **Our usage:** `uuidv4()` only, with no `buf` argument. v4 is not affected by this CVE.
- **Fix:** uuid@14 is available but is a breaking change (ESM-only). Not required for this project — our usage pattern is not vulnerable.
- **Decision:** Accept and document. No upgrade action required for v1.

---

## 5. Security Review Trigger

**security_review_required: true**

This project introduces new external dependencies and makes outbound API calls to:
- GitHub REST API (authenticated with PAT token)
- AWS APIs (CloudTrail, IAM, Config, S3) using AWS SDK v3
- Local filesystem (Terraform `.tfstate` files which may contain secrets)

Triggering Stage 04b security review per pipeline rules.

Key security concerns to review:
1. Credential handling — GitHub token and AWS credentials must never appear in output files
2. `raw_data` in `evidence.json` contains IAM policy JSON and CloudTrail actor ARNs (sensitive)
3. Terraform `.tfstate` `outputs` block is intentionally skipped (may contain secrets)
4. No SSRF risk (no user-supplied URLs executed as HTTP requests)
5. `ajv-formats` `date-time` format validation is active (no user input injection vectors in schema validation path)

---

## 6. Migration Safety Trigger

**migration_safety_required: false**

No database schema, no data migrations, no persistent storage. This is a stateless CLI tool. Stage 04d is not required.

---

## 7. Build Artifact Check

The `package.json` `files` field includes:
- `dist/` — compiled output
- `src/backend/mapping/` — control-map.json, control-manifest.json, cc-controls.json
- `src/backend/engine/schema.json` — JSON Schema for evidence.json validation

The `bin` field correctly points to `./dist/backend/cli.js`. Verified: `node dist/backend/cli.js --help` outputs the expected help text.

---

## Summary

| Check | Result |
|-------|--------|
| Tests (170 unit) | ✓ PASS |
| TypeScript build | ✓ PASS |
| Lint | ⚠ WARN — ESLint not configured |
| License scan | ✓ PASS (all MIT/Apache-2.0) |
| Vulnerability scan | ⚠ WARN — uuid moderate (not exploitable in our usage) |
| Security review trigger | → Stage 04b required |
| Migration safety trigger | → Stage 04d not required |
