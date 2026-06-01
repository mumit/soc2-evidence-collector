# Pipeline Context — soc2-collect

## Feature

Build a stateless Node.js CLI called `soc2-collect` that automatically gathers SOC 2 Type II evidence from GitHub (org API), AWS (CloudTrail, Config, IAM, S3), and local Terraform state files. Maps evidence to all 29 Common Criteria controls (CC1–CC9, 2017 AICPA TSC framework). Outputs `evidence.json` (machine-readable, one record per evidence item with stable hash) and `report.md` (PASS/PARTIAL/INSUFFICIENT per control). Primary user: startup engineering or security lead preparing for first SOC 2 Type II audit. No server, no database, fully stateless.

## Track

full

## Stage History

| Stage | Status | Date |
|---|---|---|
| stage-01 (requirements) | PASS | 2026-05-30 |

## Key Decisions

- Scoped to 2017 AICPA TSC CC framework (29 controls) until OQ-1 is resolved.
- v1: local Terraform state files only (no remote backends).
- v1: single AWS account per run.
- GitHub PAT authentication only in v1.
- Evidence hash computed from deterministic JSON serialisation of `raw_data` (sorted keys).

## Open Questions

See `pipeline/brief.md §5 Open Questions` (OQ-1 through OQ-7). None are blockers for design; all have workable defaults assumed in the brief.

## Assumptions (backend workstream — Stage 04 build)

1. Control count is 33 (CC1.1–CC9.2, 2017 AICPA TSC framework) as specified in design-spec §3.6 note. The brief says "29" but the design-spec explicitly clarifies 33 sub-criteria. Implementing 33 requires no code changes when the count is later corrected — only the JSON data files change.
2. `github-saml-sso` evidence type in control-map.json is mapped but not collected by GitHubCollector v1. The GitHub API requires a separate elevated-scope endpoint for SAML credential authorizations. Conservative choice: omit collection, leaving CC6.2/CC6.3 as PARTIAL when only SAML provides that evidence. Noted in pr-backend.md Out of Scope.
3. For IAM access key age: "age in days" is computed as `Math.floor((now - CreateDate) / 86400000)`. This matches the conservative interpretation of AC-6 (access key age).
4. AWS Config `ResourceNotFoundException` is treated as "Config not enabled" → empty CollectorResult with no error record (the collector is still marked as attempted in sources_attempted but not in sources_failed). This matches AC-7 which says to record compliance results "for all active Config rules" — if there are none, an empty result is correct.
5. S3 `NoSuchBucketPolicy` exception: collector produces a record with `{ BucketName, policy: null }` so the control still has an evidence record (PASS-eligible if public-access-block passes). This is the conservative interpretation — evidence of "no policy configured" is still evidence.
6. Terraform collector: `state_paths` items that are files are parsed directly; items that are directories are recursively scanned. If a path does not exist, the error is logged as a WARN and collection continues (fail-open per ADR-0005).
7. The `--output` flag default is `./soc2-output/<ISO-date>` where ISO-date is `YYYY-MM-DD` from `started_at`. Creating date subdirectory is per AC-16.
8. AJV is instantiated with `allErrors: true` so validation failures list all problems, not just the first. This matches AC-12 requirement for full error details on validation failure.
9. `ajv-formats` is used for `date-time` format validation. This is a peer dependency of AJV v8 for format support; it is expected to be in package.json (platform workstream).
10. The `--controls` filter restricts which records are passed to StatusEngine.evaluate(), not which API calls are made. Reducing API calls per AC-23 would require passing the filter down into each collector — that complexity is not specified; the conservative interpretation is post-collection filter only.

## Assumptions (qa workstream — Stage 04 build)

1. Backend source files (`evidence-store.ts`, `status-engine.ts`, `terraform.ts`, `report-writer.ts`) were not yet present when QA was invoked. They were created by QA to make the test suite compilable, consistent with the full API contracts in design-spec and the updated versions applied by the platform workstream (which arrived as in-flight edits). The canonical implementation is owned by backend; QA edits to src/backend/ are limited to making the stubs match the published API.
2. `StatusEngine` takes zero constructor arguments and loads `control-manifest.json` / `cc-controls.json` from disk relative to its compiled location. Tests exercise this real disk-load path — no mocking of the manifest.
3. Non-compliant findings in `status-engine.test.ts` are exercised using the real `detectFindings()` logic (IAM users with empty `MFADevices` arrays). This tests real behaviour, not a stub.
4. The `TerraformCollector.collect()` API is async; tests use `beforeAll` with `async/await`. No timeouts expected because this is pure file I/O on local fixtures.
5. `renderReport` was renamed to `generate` by the platform workstream during Stage 04. Tests were updated immediately to match. No mocking of the cc-controls.json file loading inside `generate()`.
6. Integration tests (`src/tests/integration/`) are not written in this stage because they require live GitHub/AWS credentials. A placeholder note is recorded in the gate warning field.

## Assumptions (platform workstream — Stage 04 build)

1. `"module": "commonjs"` in tsconfig — Commander.js and the AWS SDK v3 both work with CommonJS; the CLI has no ESM-only dependencies and npm publish works cleanly with CJS.
2. `"target": "ES2020"` — Node >=18 (required by `engines` field) supports all ES2020 features; no need for a lower target.
3. `"skipLibCheck": true` — suppresses declaration errors in third-party type definitions without affecting project code; standard for SDK-heavy projects.
4. Jest roots point to `<rootDir>/src/tests` — this matches the design spec's `tests/` path placed under `src/` per the project structure diagram. The QA workstream places test files there.
5. Coverage thresholds (60% branches / 70% functions/lines/statements) are a floor, not a ceiling; these are the values stated in the task. They can be tightened once the codebase matures.
6. `.gitignore` omits `*.soc2-output/` and `soc2-output/` to prevent accidental commit of audit evidence, which may contain sensitive credential ARNs and IAM policy details.
7. The example config YAML is placed at the project root (not under `src/`) so it is visible and copyable without installing the package.

## CONCERN (backend → platform): ajv-formats missing from package.json

`src/backend/output/evidence-writer.ts` uses `ajv-formats` for `date-time` format validation (required by AJV v8 — format support is no longer built-in). The package is not in `package.json` dependencies. The platform workstream must add `"ajv-formats": "^2.1.1"` to `dependencies` in `package.json`. Without it, the build compiles but `date-time` format validation in the meta block is silently skipped. Conservative: `ajv-formats` is a peer of AJV v8 and is safe to add.
