# Review by backend

## Review of backend

Reviewed against: `pipeline/brief.md` AC-1–AC-23, `pipeline/design-spec.md` §3–§4, ADR-0002, ADR-0005, `pipeline/security-review.md`, `pipeline/red-team-report.md`.

---

### Finding 1 — `--dry-run` always exits 0, violating AC-20

**Severity:** BLOCKING

**File:line:** `src/backend/cli.ts:303–307`

AC-20 states: "The CLI exits with code 0 if every control is PASS, code 1 if any control is PARTIAL or INSUFFICIENT, and code 2 for fatal errors." This rule carries no dry-run exception. AC-22 says `--dry-run` causes the CLI to "validate credentials and sources without writing output files, reporting what would be collected" — it says nothing about suppressing exit-code semantics.

The current implementation unconditionally calls `process.exit(0)` at line 306 after printing the dry-run summary. If the dry run reveals PARTIAL or INSUFFICIENT controls, callers integrating this in CI scripts will see exit 0 and incorrectly assume a clean run. The control status is computed before the dry-run check (lines 238–258), so the counts are available.

**Fix:** Replace `process.exit(0)` in the dry-run block with the same exit-code logic used at the end of the normal path:

```typescript
if (opts.dryRun) {
  log('INFO', 'cli', `dry-run complete — ${allRecords.length} records would be written`);
  log('INFO', 'cli', `controls: PASS=${passCount} PARTIAL=${partialCount} INSUFFICIENT=${insufficientCount}`);
  if (partialCount > 0 || insufficientCount > 0) {
    process.exit(1);
  }
  process.exit(0);
}
```

---

### Finding 2 — GitHub org member role (owner/member) not captured

**Severity:** BLOCKING

**File:line:** `src/backend/collectors/github.ts:197–220`

AC-4 requires: "the CLI retrieves the list of org members and their roles (owner/member)." The `octokit.orgs.listMembers` call with `role: 'all'` returns basic GitHub user objects. The `rawMember` record stores `type` (the account type: `"User"`, `"Bot"`) and `site_admin` — neither is the org-level membership role. The GitHub REST API's `listMembers` response object does not include the org role field; that requires a separate call to `GET /orgs/{org}/memberships/{username}` (i.e., `octokit.orgs.getMembershipForUser`), which returns `role: "member" | "admin"`.

As written, every `github-org-members` record has `type: "User"` but no `role` field. An auditor reading the evidence package cannot determine which org members are owners — the primary purpose of this evidence type for CC6.1 (logical access controls).

**Fix:** After fetching each member, call `octokit.orgs.getMembershipForUser({ org, username: member.login })` and include `role: membership.data.role` (either `"admin"` or `"member"`) in `rawMember`. Wrap in a try/catch to handle 404s (e.g., the token lacks the `read:org` scope for some members) and default to `role: 'unknown'` in that case.

---

### Finding 3 — `relevantFailed` filter in report-writer is tautological (all failed sources annotate every PARTIAL control)

**Severity:** WARNING

**File:line:** `src/backend/output/report-writer.ts:35, 116–118`

At line 35, `failedSourceSet = new Set(sourcesFailed)`. At lines 116–118:

```typescript
const relevantFailed = sourcesFailed.filter((src) =>
  failedSourceSet.has(src)
);
```

This filter tests every element of `sourcesFailed` against a Set built from `sourcesFailed`. The predicate is always true. `relevantFailed` is always identical to `sourcesFailed`. The intent was clearly to find which failed sources are relevant to the current control (e.g., only `aws-iam` should annotate CC6.1, not `aws-cloudtrail`), but no per-control scoping was implemented.

Consequence: every PARTIAL control in the report appends "**Collector failed:** aws-iam, aws-cloudtrail, aws-s3, ..." regardless of whether those collectors produce evidence for that control. This is misleading to the auditor: a PARTIAL finding on CC8.1 (change management) will incorrectly cite `aws-iam` as a contributing failure even when CC8.1 evidence comes exclusively from GitHub.

The code compiles and runs; it does not cause silent data loss or wrong PASS/FAIL verdicts — it only produces inaccurate explanatory text in `report.md`. Leaving as WARNING rather than BLOCKING but it is materially misleading for the audit audience.

**Suggested fix:** Load the `ControlManifest` inside `generate()` and filter to sources whose `produces` intersect with the control's `required` evidence types. Alternatively, pass a pre-computed `Map<string, SourceType[]>` of which sources are relevant per control from the orchestrator.

---

### Finding 4 — `sources_failed` omits partial-success sources that return CollectorErrors alongside records

**Severity:** WARNING

**File:line:** `src/backend/cli.ts:200–210`

ADR-0005 defines `sources_failed` as the mechanism for the report to annotate "INSUFFICIENT because collector failed" vs "INSUFFICIENT because no evidence exists." The current logic at lines 200–210 only adds a source to `sourcesFailed` when `records.length === 0`. If a collector returns some records AND some errors (e.g., IAM pagination for users succeeds but the password-policy fetch fails), the source is not added to `sourcesFailed`. The `collection-error` record IS created (line 212), but the source never appears in `meta.sources_failed` or in the report's "Collection Errors" section.

For the controls that depended on the failed sub-fetch (e.g., `iam-password-policy`), they will show PARTIAL or INSUFFICIENT with no collector-failure annotation, misleading the auditor into investigating a "gap" that is actually a permission or configuration issue.

This is documented as a design tradeoff in Assumption #10 of `pipeline/context.md`, but it is materially inconsistent with ADR-0005's intent. The `collection-error` records in `evidence.json` still surface the failures, but `report.md` will not call them out prominently.

**Suggested fix:** Add any `err.source` that appears in the `errors` array to `sourcesFailed`, regardless of whether other records succeeded, and deduplicate. Update the report-writer to scope the annotation to affected controls (see Finding 3).

---

### Evidence-hash computation (ADR-0002) — CORRECT

`src/backend/engine/evidence-store.ts` lines 4–26: `sortKeys()` recursively sorts object keys alphabetically. Arrays are mapped through `sortKeys` (preserving order) but not sorted. `computeHash()` applies `JSON.stringify` on the sorted object and digests with SHA-256. This matches ADR-0002's contract exactly: "object keys are recursively sorted; array order is preserved." AC-21 determinism is satisfied.

PATTERN: The `sortKeys` implementation is clean and correct. The recursive descent handles all JSON-representable types. This is the right shape for any hash-over-JSON-data implementation.

---

### StatusEngine PASS/PARTIAL/INSUFFICIENT logic — CORRECT

`src/backend/engine/status-engine.ts`: The three-branch evaluation matches design-spec §4.2 exactly. `manual_only` controls always return INSUFFICIENT. Zero-record controls return INSUFFICIENT with `missing_evidence_types` set to all required types. Controls with records check both missing types and `detectFindings`. The three-way classification in `detectFindings` (iam-user-list MFA, s3-public-access-block, aws-config-compliance) matches the spec's examples.

The `validateManifest()` call at construction time satisfies the ADR-0003 startup assertion requirement.

---

### Terraform collector — CORRECT

`src/backend/collectors/terraform.ts`: The `outputs` key is not declared in `TfState` (line 43 comment explains this intentionally), so it is never read. `redactAttributes()` is applied at line 62 before storing in `raw_data`. The `REDACTED_ATTRIBUTE_KEYS` set includes the full list from RT-05 fix (`db_password`, `master_db_password`, `auth_token`, etc.). SEC-01 is confirmed resolved.

---

### CloudTrail cap (RT-01 fix) — CORRECT

`src/backend/collectors/aws-cloudtrail.ts` lines 63–112: The `maxEventsPerType` cap is applied inside the pagination loop. The first event that would exceed the cap triggers the WARN log, sets `nextToken = undefined`, and breaks the inner for-loop. Line 102 then also sets `nextToken = undefined` as a guard. The `do { } while (nextToken)` exits cleanly. RT-01 is confirmed resolved.

---

### `--controls` filter — CORRECT and post-collection

`src/backend/cli.ts` lines 114–131, 226–233: The `--controls` filter is validated against `StatusEngine.evaluate([]).keys()` before collection. Unknown IDs emit WARN; all-unknown exits with code 2. The filter is applied at line 226–233 after all collectors have run (post-collection filter on records). `collection-error` records are always retained regardless of the filter. This satisfies RT-03 and the AC-23 requirement. Context.md Assumption #10 documents the intentional interpretation.

---

### `sources_failed` for thrown exceptions — CORRECT

`src/backend/cli.ts` lines 178–191: When a collector throws (Promise.allSettled `rejected`), the source is always added to `sourcesFailed` (line 183). A `collection-error` record is created. This is the primary failure path per ADR-0005 and it is implemented correctly.

---

### Plan verification (coding-principles §4)

The `pipeline/pr-backend.md` Plan has 17 steps, each with an observable `verify` check tied to an acceptance criterion or a named file/interface. Every AC-1 through AC-23 maps to at least one step. The plan is satisfactory.

---

## Summary

Two BLOCKING findings. One is a correctness bug in exit-code behavior that will break CI integrations using `--dry-run`. The other is a data gap in evidence capture — org member roles — that directly contradicts the AC-4 requirement text. Both have clear, bounded fixes.

Two WARNINGs. Both concern accuracy of the `report.md` human-readable output and `meta.sources_failed`; neither causes wrong control verdicts or data loss.

REVIEW: CHANGES REQUESTED
