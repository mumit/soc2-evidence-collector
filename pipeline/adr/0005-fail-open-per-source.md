# 0005 — Fail-Open Error Handling Per Source

**Status**: Accepted  
**Date**: 2026-05-30

## Context

Users may run `soc2-collect` without all sources configured (e.g., GitHub token not set, AWS Config not enabled in their account). The tool should still produce useful output for the sources that do work, rather than aborting the entire run.

## Decision

Each collector is wrapped in a try/catch at the orchestrator level. If a collector throws (auth failure, network error, AWS service not enabled), the orchestrator:

1. Logs a `WARN` line to stderr: `[WARN] [<source>] collection failed code=<code> message=<msg> affected_types=[...]`
2. Inserts a synthetic `EvidenceRecord` with:
   - `source: 'collection-error'`
   - `evidence_type: 'collection-error'`
   - `control_ids: []` (collection-error records do not map to controls)
   - `raw_data: { source, code, message, affected_evidence_types }`
3. Marks the failed source in `RunMeta.sources_failed`.

Controls that required evidence from a failed source are evaluated as:
- **INSUFFICIENT** if zero evidence records remain for that control from other sources.
- **PARTIAL** if some required evidence types are present from other sources.

The `report.md` includes a section "**Collection Errors**" listing failed sources and their affected controls.

## Rationale

A startup preparing for their first audit likely has some controls not yet fully implemented. A hard failure on a missing GitHub token (for example) would produce an unusable output. The fail-open approach maximises useful output while clearly surfacing gaps.

Alternative rejected: `--strict` mode that treats any collector failure as fatal. This was considered but deferred to v2 as an optional flag. The default behaviour must be fail-open to match the primary user's situation.

## Consequences

- A `collection-error` record in `evidence.json` is a signal that the run was incomplete. Downstream tooling must check `meta.sources_failed` before treating INSUFFICIENT controls as definitive gaps.
- The `report.md` **must** clearly distinguish "INSUFFICIENT because no evidence collected" from "INSUFFICIENT because collector failed" to avoid misleading the auditor. The ReportWriter uses the `sources_failed` list to annotate affected controls.
- Exit code `1` is returned when any control is PARTIAL or INSUFFICIENT — this includes controls affected by collector failures. The caller can inspect `meta.sources_failed` in `evidence.json` to determine if the gap is due to a misconfiguration.
