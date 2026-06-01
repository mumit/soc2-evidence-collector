## Plan

1. Write `src/backend/types.ts` (shared interfaces)
   → verify: file contains EvidenceRecord, RunMeta, EvidenceFile, ControlStatus, Collector interfaces matching design-spec §3

2. Write `src/backend/mapping/control-map.json`, `control-manifest.json`, `cc-controls.json`
   → verify: control-manifest.json has 33 entries matching CC1.1–CC9.2; cc-controls.json has 33 items; all manifest keys appear in cc-controls.json

3. Write `src/backend/engine/evidence-store.ts`
   → verify: computeHash produces identical SHA-256 for same raw_data regardless of insertion order (satisfies AC-21); EvidenceStore.add/getAll/count are correct

4. Write `src/backend/engine/schema.json`
   → verify: JSON Schema draft-07 structure validates a well-formed EvidenceFile and rejects a record missing evidence_hash

5. Write `src/backend/engine/status-engine.ts`
   → verify: manual_only controls always return INSUFFICIENT; controls with all required types and no findings return PASS; controls missing evidence types return PARTIAL or INSUFFICIENT (AC-13)

6. Write `src/backend/config.ts`
   → verify: env vars GITHUB_TOKEN, GITHUB_ORG, AWS_DEFAULT_REGION override file values; missing config path throws (AC-17)

7. Write `src/backend/collectors/github.ts`
   → verify: implements Collector interface; handles 404 on branch protection without error; paginates repos (AC-1–AC-4)

8. Write `src/backend/collectors/aws-cloudtrail.ts`
   → verify: implements Collector; paginates LookupEvents with correct EventName attribute filters; timestamp from EventTime (AC-5)

9. Write `src/backend/collectors/aws-iam.ts`
   → verify: collects iam-user-list (with MFADevices + AccessKeys), iam-password-policy, iam-role-policies, iam-mfa-status, iam-access-key-age (AC-6)

10. Write `src/backend/collectors/aws-config.ts`
    → verify: handles ResourceNotFoundException (Config not enabled) gracefully; returns empty result not error (AC-7)

11. Write `src/backend/collectors/aws-s3.ts`
    → verify: handles NoSuchBucketPolicy gracefully; collects s3-bucket-policy and s3-public-access-block per bucket (AC-8)

12. Write `src/backend/collectors/terraform.ts`
    → verify: pure file parser (no network); recursively scans directories for *.tfstate; skips outputs block; produces terraform-resource records (AC-9, AC-10)

13. Write `src/backend/collectors/index.ts`
    → verify: exports all six collector classes and the Collector-related types

14. Write `src/backend/output/evidence-writer.ts`
    → verify: validates against schema.json; throws with details on validation failure; writes evidence.json to outputDir (AC-12)

15. Write `src/backend/output/report-writer.ts`
    → verify: generates Markdown with one section per CC group; every control appears even with no evidence (AC-14, AC-15)

16. Write `src/backend/cli.ts`
    → verify: all flags defined; collectors run via Promise.allSettled; fail-open produces collection-error records; dry-run skips writing; exit codes 0/1/2 (AC-17 through AC-23)

17. Write `pipeline/gates/stage-04-backend.json` with status PASS
    → verify: valid JSON with all required fields

---

## What Was Built

Complete Node.js/TypeScript implementation of the `soc2-collect` CLI, covering all files in `src/backend/`. The platform workstream owns `package.json`, `tsconfig.json`, and `jest.config.ts`.

### Files created

- `src/backend/types.ts` — all shared TypeScript interfaces
- `src/backend/mapping/control-map.json` — evidence_type → CC control IDs
- `src/backend/mapping/control-manifest.json` — CC control → required evidence_types (33 controls)
- `src/backend/mapping/cc-controls.json` — static CC control list (33 entries)
- `src/backend/engine/evidence-store.ts` — SHA-256 hashing with deterministic key sort, EvidenceStore class
- `src/backend/engine/schema.json` — JSON Schema draft-07 for EvidenceFile
- `src/backend/engine/status-engine.ts` — PASS/PARTIAL/INSUFFICIENT evaluation with finding detection
- `src/backend/config.ts` — YAML/JSON config loading with env-var overrides
- `src/backend/collectors/github.ts` — GitHub org collector (repos, branch protection, PR reviews, workflows, members)
- `src/backend/collectors/aws-cloudtrail.ts` — CloudTrail LookupEvents paginator
- `src/backend/collectors/aws-iam.ts` — IAM users, MFA, access keys, password policy, roles
- `src/backend/collectors/aws-config.ts` — Config rule compliance (handles Config-not-enabled)
- `src/backend/collectors/aws-s3.ts` — S3 bucket policies and public access blocks
- `src/backend/collectors/terraform.ts` — pure .tfstate parser, no network, skips outputs
- `src/backend/collectors/index.ts` — re-exports for all collectors and types
- `src/backend/output/evidence-writer.ts` — AJV schema validation + file write
- `src/backend/output/report-writer.ts` — Markdown report generator
- `src/backend/cli.ts` — Commander.js entry point, full orchestration

### Spec deviations

None. All acceptance criteria (AC-1 through AC-23) are addressed. The 33-control count (CC1.1–CC9.2 in the 2017 AICPA TSC framework) is used as specified in design-spec §3.6 note and the task brief.

### Reviewer attention

- `status-engine.ts`: The `detectFindings` function checks three specific evidence types (iam-user-list MFA, s3-public-access-block, aws-config-compliance). This matches the spec's examples exactly — no generalisation.
- `cli.ts`: The orchestrator catches Promise.allSettled rejections and also catches errors thrown inside CollectorResult (i.e., errors returned in the `.errors` array become collection-error records per ADR-0005).
- `evidence-writer.ts`: Uses `ajv-formats` for date-time format validation. The AJV instance is configured with `strict: false` to allow the `format` keyword under draft-07 without requiring format-specific compilation.
- `report-writer.ts`: For INSUFFICIENT controls, the report distinguishes three sub-cases: manual_only, no evidence collected, and collector failed — per ADR-0005 requirement.
- The `--no-github`, `--no-aws`, `--no-terraform` flags use Commander's negation feature. When `--no-github` is passed, `opts.github` is `false`.

## Out of Scope — Noticed

- `github-saml-sso` evidence type is referenced in `control-map.json` but the GitHubCollector does not collect SAML SSO status. The GitHub REST API requires org admin scope and a specific endpoint (`GET /orgs/{org}/credential-authorizations`) that behaves differently from other endpoints. The control-map maps it to CC6.2 and CC6.3. If SAML is not collected, those controls may be PARTIAL rather than failing the run. This is a coverage gap, not a crash — left as noticed.
