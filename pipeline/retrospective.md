# Retrospective — soc2-collect CLI

**Stage:** 09 — Retrospective  
**Date:** 2026-05-31  
**Track:** full  
**Pipeline run:** stages 01–09  

---

## Summary

`soc2-collect` v1.0.0-beta.1 shipped through the full Stagecraft pipeline. The tool collects SOC 2 Type II evidence from GitHub (org API), AWS (CloudTrail, Config, IAM, S3), and local Terraform state files; maps evidence to all 33 CC controls (2017 AICPA TSC); and produces `evidence.json` and `report.md`. The build is clean (0 TypeScript errors), 170/170 unit tests pass, and the package is ready for `npm publish --tag beta`.

---

## Stage-by-Stage Outcome

| Stage | Status | Notable |
|---|---|---|
| stage-01 requirements | PASS | 23 ACs, 7 OQs — all resolved. Brief said "29 controls"; corrected to 33 via OQ-1. |
| stage-02 design | PASS | Full architecture, 5 ADRs, data-driven control mapping. |
| stage-03 clarification | PASS | All 10 open questions resolved; no scope changes. |
| stage-03b executable-spec | PASS | 23 Gherkin scenarios, 1:1 to brief ACs. |
| stage-04 build | PASS | All 6 collectors + engine + output implemented. 170/170 tests. |
| stage-04a pre-review | PASS | Lint, build, test all green. |
| stage-04b security-review | PASS | 2 findings fixed (SEC-01 TF secret redaction, SEC-02 output dir 0o700). |
| stage-04c red-team | PASS | 5 must-fix findings resolved; 4 deferred to v2. |
| stage-05 peer-review | PASS | 2 blocking findings fixed (dry-run exit code, GitHub org role). 2 warnings deferred. |
| stage-06 qa | WARN | 170/170 pass. 16/23 ACs integration-only — deferred to CI pass with live credentials. |
| stage-07 sign-off | PASS | PM signed off. Platform wrote npm publish runbook. |
| stage-08 deploy | PASS | Build + test verified; npm publish --dry-run succeeded. |
| stage-09 retrospective | PASS | This document. |

---

## What Went Well

### 1. Data-driven control mapping eliminated hard-coded logic
Placing the CC control → evidence-type mapping in `control-map.json` and `control-manifest.json` means the StatusEngine has no hard-coded control IDs. Adding or correcting a control required only a JSON edit. When OQ-1 corrected the control count from 29 to 33, the code needed zero changes.

### 2. Fail-open architecture absorbed every collector failure gracefully
ADR-0005 and `Promise.allSettled` meant every failed collector produced a `collection-error` synthetic record without aborting the run. The red-team tested this path; the implementation was correct.

### 3. Red-team and security review caught real defects before peer review
- RT-01 (CloudTrail OOM on large accounts) would have caused a silent kill with no output.
- SEC-01 (Terraform secret leakage) would have written plaintext `db_password` values into the evidence package shared with auditors.
Both were fixed before any code review, keeping the peer review clean of security blockers.

### 4. Deterministic hashing (ADR-0002) passed every verification
The sorted-key recursive hash is clean, correct, and well-tested (5 dedicated AC-21 tests). The evidence-store module is the right abstraction boundary.

### 5. TypeScript strict mode caught interface mismatches at build time
No runtime type errors surfaced in tests. All SourceType enums, Record interfaces, and ControlStatus shapes were verified at compile time.

---

## What Could Be Improved

### 1. GitHub org member role was missing from the initial implementation
AC-4 explicitly says "roles (owner/member)" — the collector stored `type` (account type) instead of the org membership role. A simple cross-reference of AC-4 text against the GitHub API docs before build would have caught this. The peer review caught it; the fix was a 10-line change.

### 2. `--dry-run` exit code violated AC-20
The dry-run block unconditionally called `process.exit(0)`. AC-20's exit-code semantics carry no dry-run exception. The fix was 3 lines. Closer reading of AC-20 against the dry-run implementation during build would have prevented the peer review blocking finding.

### 3. Integration-only ACs (16/23) have no automated test coverage
The test suite cannot exercise collectors without live credentials. This is a known structural gap; all 16 deferred ACs require a CI integration pass with real GitHub/AWS credentials. This should be prioritized before the v1.0.0 stable release.

### 4. `relevantFailed` filter in report-writer is tautological
The filter `sourcesFailed.filter(src => failedSourceSet.has(src))` is always identity — it was building the Set from the same array it's filtering. The result is that every PARTIAL control in report.md annotates all failed sources from the run rather than only the relevant ones. This is a v2 cleanup item.

### 5. `sources_failed` misses partial-success collectors
When a collector returns records AND errors (e.g., IAM users succeed but password-policy fetch fails), the source is not added to `sourcesFailed`. The `collection-error` record exists in evidence.json but the report.md annotation is missing. Design clarification in context.md §Assumption 10 documents this; the implementation should align with the ADR-0005 intent in v2.

---

## v2 Backlog (Promoted from Findings)

| Item | Source | Priority |
|---|---|---|
| IAM N+1 API pattern — replace per-user calls with Promise.all + concurrency limit | RT-06 | High |
| GitHub repos with no branch protection emit a gap record (protection_enabled: false) instead of silently dropping | RT-07 | Medium |
| AJV allErrors truncated to 20 errors max to prevent huge error strings on malformed input | RT-09 | Low |
| Fix `relevantFailed` filter to scope per control (load manifest, intersect produces with required types) | Stage-05 backend WARNING | Medium |
| Add `err.source` to `sourcesFailed` for partial-success collectors with errors | Stage-05 backend WARNING | Medium |
| Integration test suite with live GitHub PAT + AWS credentials covering AC-1–8, 12, 16–23 | Stage-06 WARN | High (before stable) |
| Remote Terraform state backends (S3, Terraform Cloud) | OQ-4 v2 item | Low |
| GitHub App authentication support | OQ-2 v2 item | Low |

---

## Patterns Worth Adopting

- **AC-to-test mapping table in pr-qa.md** gives a single-glance audit trail from acceptance criterion to test file. Worth adopting as the default QA PR template.
- **Fixture files that include edge-case data** (outputs block in main.tfstate) are more reliable than "clean" fixtures — they catch regressions if the parser ever starts leaking outputs.
- **Cross-boundary CONCERN mechanism** (backend logging ajv-formats missing → platform adding it to package.json) worked correctly. The trace from CONCERN in context.md to resolution in the committed file is visible.
- **Data-driven mapping with startup validation** (validateManifest() at construction time) satisfies ADR-0003 and catches data-file rot at process start rather than at runtime when evaluating specific controls.
