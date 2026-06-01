# 0003 — Data-Driven Control Mapping

**Status**: Accepted  
**Date**: 2026-05-30

## Context

The mapping from evidence types to CC controls, and the definition of which evidence types are required for each control, must be maintained and auditable. These mappings change when the AICPA framework is updated, when new evidence types are added, or when an auditor's expectations change.

## Decision

Two JSON data files are the authoritative source of truth — not TypeScript:

- **`src/mapping/control-map.json`**: `evidence_type` → `CC control IDs[]`. Every evidence type produced by a collector must have an entry. New evidence types require a new entry here before they affect any control.
- **`src/mapping/control-manifest.json`**: `CC control ID` → `{ required: string[], manual_only: bool, description: string }`. Defines what evidence types are *required* for a control to be PASS-eligible. Controls with `manual_only: true` always evaluate to INSUFFICIENT (documented as by-design, not a gap).

The `StatusEngine` reads these files at startup. It does not hard-code any control IDs or evidence type strings.

A third file, `src/mapping/cc-controls.json`, is a static registry of all CC control IDs with human-readable names. It is the authoritative list — the status engine rejects any control ID in `control-manifest.json` that is not in this registry.

## Rationale

If control mappings were embedded in TypeScript, every mapping change would require a code change, a PR, a build, and a release. With data files:
- Auditors or security leads can review the mapping independently of the code.
- Mapping changes can be reviewed as data diffs, not code diffs.
- The CLI can be patched for control mapping changes without changing logic.

Alternative rejected: single flat mapping embedded in `status-engine.ts`. This couples framework knowledge to implementation, making it harder to audit and update.

## Consequences

- `control-map.json` and `control-manifest.json` must be included in the npm published package (`files` field in `package.json`).
- The status engine must validate that every `control_id` in `control-manifest.json` exists in `cc-controls.json` at startup and throw a startup error if not.
- When adding a new collector that produces new evidence types, the developer must also update `control-map.json` — this is enforced by a startup assertion.
- The control count (currently 33 per the 2017 AICPA TSC framework) is determined by `cc-controls.json`, not by code. OQ-1 resolution simply requires updating these two files.
