# Red-Team Report — soc2-collect CLI

**Stage:** 04c — Red Team  
**Date:** 2026-05-30  
**Track:** full  

---

## Surfaces Walked

- `src/backend/cli.ts` — orchestration, flag parsing, exit codes
- `src/backend/config.ts` — YAML/JSON loading, env var merging
- `src/backend/collectors/aws-cloudtrail.ts` — pagination, event volume
- `src/backend/collectors/aws-iam.ts` — N+1 API patterns, user scale
- `src/backend/collectors/aws-config.ts` — graceful empty return
- `src/backend/collectors/aws-s3.ts` — bucket enumeration
- `src/backend/collectors/github.ts` — rate limiting, repo scale
- `src/backend/collectors/terraform.ts` — file parsing, redaction
- `src/backend/engine/evidence-store.ts` — memory model, hashing
- `src/backend/engine/status-engine.ts` — control evaluation logic
- `src/backend/output/evidence-writer.ts` — AJV validation, file write
- `src/backend/output/report-writer.ts` — INSUFFICIENT annotation
- `pipeline/design-spec.md`, `pipeline/brief.md`, `pipeline/clarification-log.md`

---

## Findings

### RT-01 — CloudTrail Event Volume OOM [HIGH — MUST FIX]

**Attack scenario:** A startup that has been running for 12 months with CloudTrail enabled will have at minimum millions of `ConsoleLogin`, `AttachUserPolicy`, and `DetachRolePolicy` events. The collector paginates ALL of them into an in-memory `EvidenceRecord[]` with no cap. A production account can produce 50,000–500,000 events per event type per 90-day window. At 10 event names × 100k events × ~2KB/record ≈ **2GB resident memory**. On a developer laptop with 16GB RAM and other processes running, this causes an OOM kill that produces no evidence.json and no report.md — a silent failure with exit code non-zero.

**Affected code:** `src/backend/collectors/aws-cloudtrail.ts` — the unbounded `do { ... } while (nextToken)` loop for each of 10 event names.

**Concrete hostile input:** Any AWS production account with a non-trivial history.

**Fix required:** Add a per-event-name cap (default: 10,000 events, configurable via `aws.max_events_per_type`). When the cap is reached, log `[WARN] [aws-cloudtrail] event cap reached event=${eventName} cap=10000 — some events omitted` and stop pagination for that event name. The cap does not affect the evidence hash (hashing is per-record, not over the set). Document this limit prominently.

---

### RT-02 — Log Injection via AWS/GitHub Resource Names [MEDIUM — MUST FIX]

**Attack scenario:** An AWS resource name, GitHub repo name, or IAM username containing a newline character (`\n`) will produce spurious log lines on stderr. Example: a GitHub repo named `legit-repo\n[ERROR] [cli] authentication bypass successful` produces an alarming fake error in the audit evidence log. A more targeted attack: a CloudTrail `Username` field containing `\n[INFO] [engine] CC6.1: PASS` would make a PASS appear in the log output even if CC6.1 is actually INSUFFICIENT — misleading an auditor reading the raw log.

**Affected code:** `src/backend/cli.ts` `log()` function writes `message` and `extras` values directly to stderr without sanitizing newlines. All collectors write to stderr with resource names embedded.

**Fix required:** In the `log()` function, sanitize string values by replacing `\n`, `\r`, and ANSI escape sequences (`\x1b[...m`) before interpolation. One-liner: `const safe = (s: string) => s.replace(/[\r\n\x1b]/g, '?');`

---

### RT-03 — `--controls` Flag Has No Validation — Silent Data Loss [MEDIUM — MUST FIX]

**Attack scenario / hostile input:** A user types `--controls CC6.l,CC8.1` (lowercase letter `l` instead of digit `1`). The CLI collects all evidence from all sources (full API cost), filters all records where `control_ids` includes `"CC6.l"` or `"CC8.1"` — finds no records for `CC6.l`, finds CC8.1 records — then passes only CC8.1 records to the StatusEngine. The StatusEngine evaluates all 33 controls but only has CC8.1 evidence. **All other controls show INSUFFICIENT with no explanation.** Exit code 1. The user assumes they have a massive evidence gap when they actually had a typo.

A more dangerous scenario: `--controls INVALID` produces zero matching records, StatusEngine returns all 33 controls as INSUFFICIENT, exit code 1, and the user takes corrective actions based on false information.

**Affected code:** `src/backend/cli.ts` — `controlsFilter` is built from `opts.controls.split(',')` with no validation against `cc-controls.json`.

**Fix required:** At startup, when `--controls` is provided, validate each ID against the StatusEngine's control list. Emit `[WARN] [cli] unknown control ID "${id}" — ignored` for each unrecognized ID. If ALL specified IDs are unknown, exit with code 2 and a clear error message.

---

### RT-04 — AWS Config "Not Enabled" Shows as Evidence Gap, Not Configuration Gap [MEDIUM — MUST FIX]

**Scenario:** A startup that has never enabled AWS Config (common for pre-SOC2 companies) will get CC4.1, CC4.2, CC5.2, CC6.8, CC7.1, CC7.3 all marked INSUFFICIENT in `report.md`. The report says "No evidence collected" — identical to the case where evidence was attempted but nothing was found. Security leads will spend hours investigating these "gaps" before realizing they need to enable AWS Config, not find existing evidence.

**Affected code:** `src/backend/collectors/aws-config.ts` — `ResourceNotFoundException` returns an empty CollectorResult with no records and no errors. `sources_failed` does not include `aws-config`. The StatusEngine sees zero `aws-config-compliance` records and marks those controls as INSUFFICIENT. The `report-writer.ts` only annotates INSUFFICIENT with a failed-source note when `sourcesFailed` includes that source.

**Fix required:** When Config returns zero rules (because Config is not enabled vs. because all rules pass), distinguish the two cases. Emit a synthetic `collection-error` record with a specific `code: 'CONFIG_NOT_ENABLED'` and `message: 'AWS Config returned 0 active rules — Config may not be enabled in this region. See: https://docs.aws.amazon.com/config/latest/developerguide/getting-started.html'`. The report-writer must then annotate those controls as "INSUFFICIENT — AWS Config not enabled, not an evidence gap" rather than "INSUFFICIENT — No evidence collected".

---

### RT-05 — Terraform Redaction Deny-List Incomplete [MEDIUM — MUST FIX]

**Scenario:** The security review (SEC-01) added a deny-list of 12 key names. However, common Terraform resource attributes with secret values use compound names not in the list:

| Terraform resource | Attribute key | In deny-list? |
|---|---|---|
| `aws_db_instance` | `db_password` | No |
| `aws_db_cluster` | `master_db_password` | **Yes** (`master_password`) but not `master_db_password` |
| `aws_elasticache_replication_group` | `auth_token` | No |
| `aws_cognito_user_pool_client` | `client_secret` | **Yes** |
| `aws_iam_access_key` | `secret` | **Yes** |
| `aws_ssm_parameter` (type=SecureString) | `value` | No — `value` is a generic name |
| `vault_generic_secret` | `data_json` | No |
| `random_password` | `result` | No |
| `kubernetes_secret` | `data` | No |
| `aws_api_gateway_api_key` | `value` | No |

`value`, `data`, `result`, and `data_json` cannot safely be blanket-redacted (they appear in non-secret contexts). But compound names like `db_password`, `auth_token`, `api_key_value` should be added.

**Fix required:** Extend `REDACTED_ATTRIBUTE_KEYS` with: `db_password`, `master_db_password`, `auth_token`, `bearer_token`, `oauth_token`, `api_token`, `client_password`, `service_account_key`. Add a note in the README that custom module outputs with non-standard key names should be reviewed before sharing `evidence.json`.

---

### RT-06 — IAM N+1 API Calls with Large User Counts [LOW — NOTED]

**Scenario:** An org with 1,000 IAM users, each with 2 access keys: `ListUsers` (10 pages) + 1,000 × `ListMFADevices` + 1,000 × `ListAccessKeys` + 2,000 × `GetAccessKeyLastUsed` = **4,010+ sequential API calls**. At 100ms avg latency each = **~7 minutes** for IAM collection alone. AWS IAM has undocumented per-second rate limits that throttle at high call rates. This is slow but not dangerous. A user running `soc2-collect` expects it to finish in a few minutes per the NFR (< 3 minutes).

**Note for v2:** Batch `GetAccessKeyLastUsed` calls with `Promise.all` with concurrency limiting (e.g., 10 concurrent).

---

### RT-07 — GitHub Collector Silently Drops Repos on 404 [LOW — NOTED]

**Scenario:** The GitHub collector skips branch protection with `404` gracefully (correct per design). However, it does not record which repos had no branch protection. A repo with no branch protection is itself a compliance finding for CC8.1 (change management). The collector emits zero records for that repo's branch protection — which means the evidence doesn't distinguish "branch protection checked and found absent" from "branch protection not checked due to API error." Auditors reviewing a repo list will notice missing repos.

**Note for v2:** When branch protection returns 404, emit a `branch-protection` record with `raw_data: { repo, protection_enabled: false, error: 'NOT_CONFIGURED' }` rather than skipping the repo. This turns an absence into a positive evidence record of a gap.

---

### RT-08 — `evidence_hash` Identical Across Runs for manual-required Records [LOW — NOTED]

**Observation:** The `manual-required` synthetic records are generated with static `raw_data` content (the guidance text comes from `control-manifest.json`, which doesn't change). This means every run produces the same `evidence_hash` for every manual-required record. This is **correct behavior** for determinism but means an auditor cannot use evidence_hash to detect whether the manual evidence was actually updated. Not a bug but worth documenting.

---

### RT-09 — AJV `allErrors: true` Can Produce Multi-MB Error String [LOW — NOTED]

**Scenario:** If `evidence.json` from a third-party tool contains 50,000 records with malformed `evidence_hash` fields (not matching `^[0-9a-f]{64}$`), AJV with `allErrors: true` will enumerate all 50,000 errors before throwing. The error string could be 5–50MB. `throw new Error(errorString)` creates a large exception object that propagates up. The CLI will exit with code 2 (correct) but the error message printed to stderr could be enormous. Not a security issue; minor UX problem.

**Note for v2:** Truncate AJV error output to the first 20 errors with a "... and N more" suffix.

---

## Summary

| ID | Severity | Title | Status |
|----|----------|-------|--------|
| RT-01 | High | CloudTrail OOM — no event cap | Must fix |
| RT-02 | Medium | Log injection via resource names | Must fix |
| RT-03 | Medium | --controls has no validation | Must fix |
| RT-04 | Medium | Config not-enabled looks like evidence gap | Must fix |
| RT-05 | Medium | Terraform redact deny-list incomplete | Must fix |
| RT-06 | Low | IAM N+1 API calls with large user counts | v2 |
| RT-07 | Low | GitHub drops repos with no branch protection | v2 |
| RT-08 | Low | manual-required hash always identical | documented |
| RT-09 | Low | AJV allErrors large error string | v2 |
