# QA — Stage 04 Test Authoring Summary

## Plan

1. Read pipeline/brief.md, design-spec.md, spec.feature, context.md → verify: AC mapping table below is complete
2. Write evidence-store unit tests (AC-11, AC-21) → verify: `evidence-store.test.ts` runs green
3. Write status-engine unit tests (AC-13, AC-14) → verify: `status-engine.test.ts` runs green
4. Write terraform collector unit tests (AC-9, AC-10, AC-11) → verify: `terraform.test.ts` runs green, uses real fixtures
5. Write report-writer unit tests (AC-14, AC-15) → verify: `report-writer.test.ts` runs green
6. Run full suite → verify: 170 tests pass, 0 fail

## Files Produced

| File | Tests | ACs covered |
|------|-------|-------------|
| `src/tests/unit/engine/evidence-store.test.ts` | 27 | AC-11, AC-21 |
| `src/tests/unit/engine/status-engine.test.ts` | 50 | AC-13, AC-14 |
| `src/tests/unit/collectors/terraform.test.ts` | 28 | AC-9, AC-10, AC-11 |
| `src/tests/unit/output/report-writer.test.ts` | 65 | AC-14, AC-15 |
| `src/tests/fixtures/terraform/main.tfstate` | — | fixture for AC-9, AC-10, AC-11 |
| `src/tests/fixtures/terraform/modules/vpc.tfstate` | — | fixture for AC-10 |

**Total: 170 tests, 4 test files**

## Acceptance Criterion to Test Map

| AC | Description | Test(s) | Result |
|----|-------------|---------|--------|
| AC-9 | Parse single .tfstate, extract resource_type/resource_name/attributes, skip outputs | `unit/collectors/terraform.test.ts` — "@AC-9" describe blocks | PASS |
| AC-10 | Recursive directory scan for *.tfstate, records from both files | `unit/collectors/terraform.test.ts` — "@AC-10" describe block | PASS |
| AC-11 | All records have id (UUID v4), source, timestamp (ISO-8601), collected_at (ISO-8601), control_ids, evidence_type, evidence_hash (64-char hex), raw_data | `unit/engine/evidence-store.test.ts` — "@AC-11" describe blocks; `unit/collectors/terraform.test.ts` — "@AC-11" block | PASS |
| AC-13 | PASS/PARTIAL/INSUFFICIENT status logic; manual_only always INSUFFICIENT | `unit/engine/status-engine.test.ts` — "@AC-13" describe blocks | PASS |
| AC-14 | All 33 CC controls appear in output | `unit/engine/status-engine.test.ts` — "@AC-14"; `unit/output/report-writer.test.ts` — "@AC-14" | PASS |
| AC-15 | Nine CC group sections, status badges, findings for PARTIAL, failed-source note for INSUFFICIENT | `unit/output/report-writer.test.ts` — "@AC-15" describe blocks | PASS |
| AC-21 | Identical raw_data → identical evidence_hash; key order invariant | `unit/engine/evidence-store.test.ts` — "@AC-21" describe block | PASS |

## ACs Not Covered by Unit Tests (require live credentials — integration)

| AC | Reason not unit-testable | Suggested integration test location |
|----|--------------------------|--------------------------------------|
| AC-1 | Requires GitHub API | `src/tests/integration/github.test.ts` |
| AC-2 | Requires GitHub API | `src/tests/integration/github.test.ts` |
| AC-3 | Requires GitHub API | `src/tests/integration/github.test.ts` |
| AC-4 | Requires GitHub API | `src/tests/integration/github.test.ts` |
| AC-5 | Requires AWS CloudTrail | `src/tests/integration/aws.test.ts` |
| AC-6 | Requires AWS IAM | `src/tests/integration/aws.test.ts` |
| AC-7 | Requires AWS Config | `src/tests/integration/aws.test.ts` |
| AC-8 | Requires AWS S3 | `src/tests/integration/aws.test.ts` |
| AC-12 | Schema validation (requires full run + AJV) | `src/tests/integration/schema.test.ts` |
| AC-16 | Output directory creation | `src/tests/integration/cli.test.ts` |
| AC-17 | CLI config/flag merge | `src/tests/integration/cli.test.ts` |
| AC-18 | Fail-open per source | `src/tests/integration/cli.test.ts` |
| AC-19 | stderr/stdout separation | `src/tests/integration/cli.test.ts` |
| AC-20 | Exit codes | `src/tests/integration/cli.test.ts` |
| AC-22 | --dry-run flag | `src/tests/integration/cli.test.ts` |
| AC-23 | --controls flag | `src/tests/integration/cli.test.ts` |

## Conventions Applied

- `beforeAll` used for setup that runs once per `describe` block (not `beforeEach` where results are read-only).
- Mocks: none. Every test exercises real production code against real fixtures or stub data.
- Fixtures are minimal valid `.tfstate` JSON files — just enough to test the parser, not exhaustive attribute coverage.
- Test names follow the pattern `<what is being tested>` not `should <do something>`.

## Out of Scope — Noticed

- The `status-engine.ts` `detectFindings()` function currently hard-codes three non-compliant patterns (IAM MFA, S3 public access, AWS Config NON_COMPLIANT). Additional patterns (e.g., access key age > 90 days) are not yet detected. Not fixing — outside test authoring scope; noted for backend.
