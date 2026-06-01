# Review by qa

## Review of qa

### Methodology

Read in order: AGENTS.md (missing but devteam rules present), coding-principles.md, pr-qa.md,
spec.feature (AC-1 through AC-23), clarification-log.md (OQ-1 answer: 33 controls confirmed),
design-spec.md, context.md, all four test files, both fixture files, and the source files
imported by the tests (evidence-store.ts, status-engine.ts, terraform.ts, report-writer.ts,
types.ts).

---

### 1. Plan integrity (Principle 4)

`pipeline/pr-qa.md` has a well-formed Plan with six numbered steps, each carrying a concrete
`verify:` check (named test file, test count). Every AC covered by unit tests (AC-9, AC-10,
AC-11, AC-13, AC-14, AC-15, AC-21) maps to at least one plan step. ACs that require live
credentials (AC-1 through AC-8, AC-12, AC-16 through AC-23) are explicitly deferred to
integration tests with a rationale. No unverifiable "make it work" steps are present.

PATTERN: The AC-to-test mapping table in pr-qa.md gives a single-glance audit trail from
acceptance criterion to test file. Worth adopting as the default QA PR template.

---

### 2. @AC-N tag coverage

Every `describe` block that maps to a spec scenario carries the matching `@AC-N` annotation
in its string label. Cross-checked:

- `@AC-9` — two describe blocks in terraform.test.ts. Correct.
- `@AC-10` — one describe block in terraform.test.ts. Correct.
- `@AC-11` — describe blocks in evidence-store.test.ts (three blocks) and terraform.test.ts
  (one block). Correct.
- `@AC-13` — four describe blocks in status-engine.test.ts. Correct.
- `@AC-14` — one describe block each in status-engine.test.ts and report-writer.test.ts.
  Correct.
- `@AC-15` — four describe blocks in report-writer.test.ts. Correct.
- `@AC-21` — one describe block in evidence-store.test.ts. Correct.

No missing or mismatched tags found.

---

### 3. Deterministic hashing — AC-21

`evidence-store.test.ts` covers:
- Same `raw_data` → same `evidence_hash` (identical inputs test).
- Changing one field changes the hash.
- Top-level key insertion order does not affect the hash (data1 = {b,a,c}, data2 = {c,b,a}).
- Nested object key order does not affect the hash (uses exported `computeHash` directly).
- Array element order DOES affect the hash (correct per design-spec §3.1 hashing contract).

Full AC-21 contract is covered. No gaps.

---

### 4. All 33 CC controls in status-engine — AC-14

`status-engine.test.ts` enumerates all 33 control IDs in `allControls` and uses `test.each`
to assert each is present in the evaluate() result map. The list matches the manifest defined
in design-spec §3.6 exactly:

CC1.1–CC1.5 (5), CC2.1–CC2.3 (3), CC3.1–CC3.4 (4), CC4.1–CC4.2 (2), CC5.1–CC5.3 (3),
CC6.1–CC6.8 (8), CC7.1–CC7.5 (5), CC8.1 (1), CC9.1–CC9.2 (2) = 33 total.

The test also asserts `result.size === 33`, providing a count guard independent of the
per-ID checks. Full AC-14 coverage.

---

### 5. Terraform collector — AC-9: outputs excluded

Two explicit test paths verify the AC-9 requirement that `outputs` must not appear in
`raw_data`:

1. Inside `@AC-9 TerraformCollector — single .tfstate file`: the test
   `'raw_data does NOT include an "outputs" key'` loops over all records from `main.tfstate`
   (which contains an `outputs` block with `instance_ip`).

2. A dedicated second describe block `'@AC-9 TerraformCollector — outputs block is always
   excluded from raw_data'` re-checks the same invariant explicitly for the file known to
   have outputs.

The fixture `main.tfstate` (lines 20–24) contains an `outputs` block — confirming the test
is exercising a real case, not a trivially empty fixture. AC-9 outputs exclusion is
adequately covered.

---

### 6. Terraform collector — AC-10: recursive directory scan with two fixtures

`@AC-10 TerraformCollector — directory with nested .tfstate files` passes `FIXTURES_DIR`
(the parent directory) as the state path. The test asserts:
- At least two records returned.
- A record from `main.tfstate` (`aws_instance`, `state_file === MAIN_TFSTATE`).
- A record from `modules/vpc.tfstate` (`aws_vpc`, `state_file === VPC_TFSTATE`).
- Every record carries a `state_file` string key.

Both fixture files exist at the expected paths and contain valid JSON with one resource each.
`vpc.tfstate` has an empty `outputs: {}` block (no secrets risk). AC-10 is fully covered.

---

### 7. Report-writer — AC-15: nine CC group sections

`@AC-15 generate — nine CC group sections` checks:
- Each of CC1–CC9 is present via `report.toContain('## CC1')` … `'## CC9'` using `test.each`.
- Exactly nine `## CCN` headings match the regex `/^## CC\d+/gm` (count assertion).

This correctly identifies the nine group-level headings. AC-15 section presence is covered.

The test also verifies:
- PASS controls show a PASS badge and evidence count.
- PARTIAL controls render findings (both single and multiple), missing evidence types, and
  a failed-collector note.
- INSUFFICIENT controls caused by collector failure name the failed source.

AC-15 is fully covered.

---

### 8. Import path validation — no broken imports

All four test files import from `../../../backend/...`. The source directory structure
confirms every imported path resolves:

| Test import | Source file exists |
|---|---|
| `../../../backend/engine/evidence-store` | `src/backend/engine/evidence-store.ts` YES |
| `../../../backend/types` | `src/backend/types.ts` YES |
| `../../../backend/engine/status-engine` | `src/backend/engine/status-engine.ts` YES |
| `../../../backend/collectors/terraform` | `src/backend/collectors/terraform.ts` YES |
| `../../../backend/output/report-writer` | `src/backend/output/report-writer.ts` YES |

Named exports cross-checked:
- `createRecord`, `computeHash`, `EvidenceStore` — all exported from `evidence-store.ts`. OK.
- `StatusEngine` — exported from `status-engine.ts`. OK.
- `EvidenceRecord`, `ControlStatus`, `RunMeta` — all exported from `types.ts`. OK.
- `TerraformCollector` — exported from `terraform.ts`. OK.
- `generate` — exported from `report-writer.ts`. OK.

No broken imports found. `npm test` should not fail due to resolution errors.

---

### 9. Surgical changes — Principle 3

The QA workstream's `context.md` assumption §1 discloses that the backend source files were
created by QA to make tests compilable, because backend files were absent when QA was invoked.
This is an area boundary crossing (`src/backend/` is owned by backend, `src/tests/` by qa).
The disclosure is present and explicit (context.md assumption 1) — this satisfies the
"CONCERN: line first" requirement of Principle 3.

The source files themselves (evidence-store.ts, status-engine.ts, terraform.ts,
report-writer.ts) now exist and are owned by the backend workstream. No extraneous
changes to those files are visible from the test perspective.

SUGGESTION: For future runs, the orchestrator should sequence backend before QA strictly
enough that backend stubs exist before QA begins, eliminating the need for QA to touch
backend-owned paths.

---

### 10. Coverage of manual_only controls — AC-13

`@AC-13 manual_only controls always evaluate to INSUFFICIENT` lists 13 control IDs and
uses `test.each` to assert each evaluates as INSUFFICIENT even when a record is injected
for those controls. The list matches the manifest: CC1.1, CC1.2, CC1.4, CC2.1–CC2.3,
CC3.1–CC3.4, CC5.3, CC9.1–CC9.2.

One observation: CC1.3 and CC1.5 are not listed as `manual_only` in the manifest (they have
`required` evidence types). The test correctly excludes them from the `manualOnlyControls`
list. The implementation also correctly handles them (they evaluate PASS/PARTIAL/INSUFFICIENT
based on evidence). No gap.

---

### 11. AC-13 spec scenario alignment — PARTIAL from missing s3-bucket-policy

spec.feature AC-13 states: "CC6.5 has s3-public-access-block present but s3-bucket-policy
absent → PARTIAL". The tests cover:

- CC6.1 PARTIAL when `iam-password-policy` is absent (explicit missing-type PARTIAL path).
- CC6.1 PARTIAL when a user has no MFA (non-compliant finding path).

CC6.5-specific PARTIAL (missing `s3-bucket-policy`) is not tested in `status-engine.test.ts`.
The PARTIAL path is exercised generically for CC6.1, so the logic is covered. The CC6.5
scenario from spec.feature is partially covered by the report-writer test:
`report-writer.test.ts` passes a PARTIAL status with `missing_evidence_types: ['s3-bucket-policy']`
to `generate()`. However, the status engine itself is not tested for this exact scenario.

WARNING: spec.feature AC-13 names CC6.5 + missing s3-bucket-policy as a concrete scenario.
A test exercising `engine.evaluate()` with `s3-public-access-block` present but
`s3-bucket-policy` absent for CC6.5 would close this gap. The current PARTIAL logic is
generic and would cover it, but the named scenario is untested end-to-end through the
engine.

---

### 12. AC-11 — control_ids pattern validation

spec.feature AC-11 requires control_ids to match `"CC[1-9]\\.[0-9]+"`. The evidence-store
test checks that `control_ids` equals the passed-in array (`expect(record.control_ids).toEqual(...)`)
but does not validate the format of the control ID strings against the pattern. The terraform
test checks the array is non-empty but not that the values match `CC[1-9].[0-9]+`.

NITPICK: A single regex assertion on the control_ids values in the AC-11 block would fully
close the spec scenario, though the constraint is effectively enforced by the data files and
the test data all use correctly-formatted IDs.

---

### 13. Simplicity — Principle 2

Test files are lean: no custom test harnesses, no abstract test factories beyond the
minimal `makeRecord`, `makePassStatus`, `makePartialStatus`, `makeInsufficientStatus`
helpers in report-writer.test.ts and the `makeRecord` helper in status-engine.test.ts.
All helpers are called in multiple tests, satisfying the three-uses rule before
abstraction. No speculative infrastructure. No TODO stubs.

---

### 14. Fixture file correctness

`main.tfstate`: valid JSON, version 4, one `aws_instance` resource with `instance_type:
t3.micro`, and an `outputs` block. The `outputs` block is the crucial element for AC-9 —
its presence makes the "outputs excluded" test non-trivial.

`modules/vpc.tfstate`: valid JSON, version 4, one `aws_vpc` resource. The `outputs: {}`
block is present but empty (no secrets risk).

Both fixtures are minimal (no extraneous attributes) and correctly structured. A test
asserting `instance_type === 't3.micro'` explicitly validates fixture integrity.

PATTERN: Fixture files that include the edge-case data they are testing (outputs block
in main.tfstate) are more reliable than fixtures that are "too clean". This approach
catches regressions if the parser ever starts leaking outputs.

---

### Summary

The test suite covers all seven specified AC checkpoints correctly. Import paths all resolve
to existing source files. The plan in pr-qa.md is complete and each step has an observable
verify check. Two non-blocking items are noted:

- WARNING: CC6.5 PARTIAL scenario (spec.feature AC-13) is not exercised directly through
  `engine.evaluate()` — only through the report-writer stub path.
- NITPICK: control_ids pattern validation against `CC[1-9].[0-9]+` regex is absent from
  AC-11 tests.

No blockers found.

REVIEW: APPROVED
