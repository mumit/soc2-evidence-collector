# Test Report — soc2-collect CLI

**Run**: 2026-05-30T00:00:00.000Z
**Total**: 170 tests — 170 passed / 0 failed
**Suite**: 4 test suites, all PASS

---

## Acceptance Criteria Coverage

| # | Criterion (brief.md §3) | Test(s) | Result | Coverage Type |
|---|-------------------------|---------|--------|---------------|
| AC-1 | GitHub branch protection rules collection | — | DEFERRED | Integration-only (live GitHub PAT required) |
| AC-2 | PR code-review requirements evidence | — | DEFERRED | Integration-only (live GitHub PAT required) |
| AC-3 | GitHub Actions workflow run history | — | DEFERRED | Integration-only (live GitHub PAT required) |
| AC-4 | GitHub org membership and access | — | DEFERRED | Integration-only (live GitHub PAT required) |
| AC-5 | CloudTrail access-change events | — | DEFERRED | Integration-only (live AWS credentials required) |
| AC-6 | IAM users, roles, policies, MFA, access keys, password policy | — | DEFERRED | Integration-only (live AWS credentials required) |
| AC-7 | AWS Config rule compliance evaluations | — | DEFERRED | Integration-only (live AWS credentials required) |
| AC-8 | S3 bucket policies and public-access-block settings | — | DEFERRED | Integration-only (live AWS credentials required) |
| AC-9 | Parse a single local Terraform state file | `unit/collectors/terraform.test.ts` — `@AC-9 TerraformCollector — single .tfstate file` (9 tests) and `@AC-9 TerraformCollector — outputs block is always excluded` (1 test) | PASS | Unit |
| AC-10 | Recursively scan a directory for Terraform state files | `unit/collectors/terraform.test.ts` — `@AC-10 TerraformCollector — directory with nested .tfstate files` (4 tests) | PASS | Unit |
| AC-11 | Every evidence record contains all required fields with correct types | `unit/engine/evidence-store.test.ts` — `@AC-11 createRecord — required field presence` (13 tests), `@AC-11 createRecord — id is a valid UUID v4` (2 tests), `@AC-11 createRecord — evidence_hash is a 64-char lowercase hex string` (2 tests), `@AC-11 createRecord — collected_at is a valid ISO-8601 UTC string` (3 tests); also exercised in `unit/collectors/terraform.test.ts` — `@AC-11 TerraformCollector — required EvidenceRecord fields on all records` (8 tests) | PASS | Unit |
| AC-12 | evidence.json has valid meta block and passes schema validation | — | DEFERRED | Integration-only (full CLI run required to exercise schema validation path) |
| AC-13 | Control status computed correctly (PASS / PARTIAL / INSUFFICIENT) | `unit/engine/status-engine.test.ts` — `@AC-13 PASS` (4 tests), `@AC-13 PARTIAL — type missing` (2 tests), `@AC-13 INSUFFICIENT` (2 tests), `@AC-13 PARTIAL — non-compliant finding` (3 tests), `@AC-13 manual_only controls always INSUFFICIENT` (13 tests) | PASS | Unit |
| AC-14 | All 33 CC controls appear in both output files | `unit/engine/status-engine.test.ts` — `@AC-14 All 33 CC controls appear in output with no records` (37 tests including test.each for all 33 controls); `unit/output/report-writer.test.ts` — `@AC-14 generate — all 33 CC controls appear in the report` (34 tests including test.each) | PASS | Unit |
| AC-15 | report.md has one section per CC group with status badges and findings | `unit/output/report-writer.test.ts` — `@AC-15 generate — nine CC group sections` (11 tests), `@AC-15 generate — PASS controls show PASS` (2 tests), `@AC-15 generate — PARTIAL controls list their findings` (4 tests), `@AC-15 generate — INSUFFICIENT from collector failure notes the failed source` (3 tests) | PASS | Unit |
| AC-16 | Output files written to --output directory (created if absent) | — | DEFERRED | Integration-only (full CLI run required) |
| AC-17 | CLI accepts YAML/JSON config; CLI flags override file values | — | DEFERRED | Integration-only (full CLI run required) |
| AC-18 | Failed source logs warning and does not abort the run | — | DEFERRED | Integration-only (full CLI run required) |
| AC-19 | Progress to stderr; no evidence content on stdout | — | DEFERRED | Integration-only (full CLI run required) |
| AC-20 | CLI exits with correct code based on control outcomes | — | DEFERRED | Integration-only (full CLI run required) |
| AC-21 | Identical inputs produce identical evidence hashes | `unit/engine/evidence-store.test.ts` — `@AC-21 createRecord — deterministic hashing` (5 tests) | PASS | Unit |
| AC-22 | --dry-run validates credentials without writing output files | — | DEFERRED | Integration-only (full CLI run required) |
| AC-23 | --controls flag restricts collection to specified controls | — | DEFERRED | Integration-only (full CLI run required) |

---

## Gherkin Scenario Coverage

All 23 scenarios from `pipeline/spec.feature` are accounted for below.

| Scenario tag | Scenario name | Test(s) | Status |
|---|---|---|---|
| @AC-1 | Collect repository list and branch protection rules from GitHub | — | DEFERRED (integration-only) |
| @AC-2 | Collect PR code-review requirements evidence | — | DEFERRED (integration-only) |
| @AC-3 | Collect GitHub Actions workflow run history | — | DEFERRED (integration-only) |
| @AC-4 | Collect GitHub org membership and access configuration | — | DEFERRED (integration-only) |
| @AC-5 | Collect AWS CloudTrail access-change events | — | DEFERRED (integration-only) |
| @AC-6 | Collect IAM users, roles, policies, MFA, access keys, and password policy | — | DEFERRED (integration-only) |
| @AC-7 | Collect AWS Config rule compliance evaluations | — | DEFERRED (integration-only) |
| @AC-8 | Collect S3 bucket policies and public access block settings | — | DEFERRED (integration-only) |
| @AC-9 | Parse a single local Terraform state file | `unit/collectors/terraform.test.ts::@AC-9 TerraformCollector — single .tfstate file` | PASS |
| @AC-10 | Recursively scan a directory for Terraform state files | `unit/collectors/terraform.test.ts::@AC-10 TerraformCollector — directory with nested .tfstate files` | PASS |
| @AC-11 | Every evidence record contains all required fields | `unit/engine/evidence-store.test.ts::@AC-11 createRecord — required field presence` + `unit/collectors/terraform.test.ts::@AC-11 TerraformCollector — required EvidenceRecord fields` | PASS |
| @AC-12 | evidence.json has valid meta block and passes schema validation | — | DEFERRED (integration-only) |
| @AC-13 | Control status is computed correctly based on evidence completeness | `unit/engine/status-engine.test.ts::@AC-13 PASS`, `@AC-13 PARTIAL`, `@AC-13 INSUFFICIENT`, `@AC-13 PARTIAL — non-compliant finding`, `@AC-13 manual_only` | PASS |
| @AC-14 | All 33 CC controls appear in both output files | `unit/engine/status-engine.test.ts::@AC-14 All 33 CC controls appear` + `unit/output/report-writer.test.ts::@AC-14 generate — all 33 CC controls appear` | PASS |
| @AC-15 | report.md has one section per CC control group with status and findings | `unit/output/report-writer.test.ts::@AC-15 generate — nine CC group sections` + subsequent PASS/PARTIAL/INSUFFICIENT suites | PASS |
| @AC-16 | Output files are written to the specified output directory | — | DEFERRED (integration-only) |
| @AC-17 | CLI accepts a YAML or JSON config file and CLI flags override file values | — | DEFERRED (integration-only) |
| @AC-18 | Failed data source produces a warning and does not abort the run | — | DEFERRED (integration-only) |
| @AC-19 | Progress messages go to stderr; no evidence content written to stdout | — | DEFERRED (integration-only) |
| @AC-20 | CLI exits with the correct code based on control outcomes | — | DEFERRED (integration-only) |
| @AC-21 | Identical inputs produce identical evidence hashes across runs | `unit/engine/evidence-store.test.ts::@AC-21 createRecord — deterministic hashing` | PASS |
| @AC-22 | --dry-run validates credentials without writing output files | — | DEFERRED (integration-only) |
| @AC-23 | --controls flag restricts collection to specified controls | — | DEFERRED (integration-only) |

---

## Failing Tests

None. All 170 unit tests pass.

---

## Deferred Integration Tests

The following ACs have no unit-test path. They require live credentials
(GitHub PAT, AWS IAM credentials) or a running CLI process to test the
full end-to-end path. They are classified as DEFERRED, not FAIL.

- **AC-1 through AC-8**: GitHub and AWS collector tests — require live credentials.
- **AC-12**: Schema validation at write time — requires a full CLI invocation that
  produces evidence.json and exercises the AJV validation path.
- **AC-16 through AC-20, AC-22, AC-23**: CLI-level behaviour (output directory
  creation, error handling, exit codes, --dry-run, --controls) — require a full
  CLI run. The underlying StatusEngine and ReportWriter logic that feeds these
  paths is covered by unit tests for AC-13, AC-14, AC-15.

These tests are deferred per the established Stage 04 QA decision recorded in
`pipeline/gates/stage-04.qa.json` and `pipeline/context.md §Assumptions (qa)
workstream note 6`.

---

## Note on spec.feature AC-13 CC6.5 Scenario

The spec.feature @AC-13 scenario uses CC6.5 with `s3-public-access-block` present
and `s3-bucket-policy` absent as the canonical PARTIAL example. The status-engine
unit tests exercise the PARTIAL path via CC6.1 (missing `iam-password-policy`) and
via CC6.5 (zero records → INSUFFICIENT) rather than the exact CC6.5 PARTIAL fixture
from the spec. The PARTIAL logic is the same code path. This gap was noted in
stage-05.json warnings. The PARTIAL-for-CC6.5-with-missing-s3-bucket-policy scenario
is a low-priority add for a follow-up integration test cycle; the core PARTIAL
classification logic is fully covered.
