# 0002 — Evidence Schema and Hashing Contract

**Status**: Accepted  
**Date**: 2026-05-30

## Context

The `evidence.json` output must be machine-readable, stable across runs, and hashable for diffing. Two design tensions exist: (a) the `id` field should uniquely identify a record within a run but may legitimately differ between runs; (b) the `evidence_hash` must be deterministic across runs when the underlying data is unchanged.

## Decision

1. **`id`** is a UUID v4 generated fresh each run. It is a within-run identifier only. It is NOT expected to be stable across runs.

2. **`evidence_hash`** = `SHA-256(JSON.stringify(raw_data, sortedKeyReplacer))` where `sortedKeyReplacer` recursively sorts all object keys alphabetically before serialisation. Arrays are serialised in their original order (API response order is semantically meaningful — e.g., IAM policy statement order).

3. **`collected_at`** is excluded from the hash computation (it changes every run by definition).

4. **`timestamp`** reflects the event time from the source system, not the CLI's clock. For resources with no natural event time (e.g., an IAM user record), `timestamp` is set to the `collected_at` time.

5. **`raw_data`** stores the source payload verbatim after minimal normalisation (string trimming, null removal). No field renaming or shape transformation. The hash and the raw data must be mutually verifiable.

6. **JSON Schema** for `EvidenceFile` is bundled at `src/engine/schema.json` and validated via AJV before writing. Schema version is `1.0.0` (semver). Breaking schema changes increment the major version.

## Rationale

UUID v4 for `id` avoids needing a content-addressable identity scheme (which would require stabilising all fields including `collected_at`). The `evidence_hash` gives stable identity for the *content* while `id` gives stable identity for the *record within a run*.

Deterministic key sorting is required because `JSON.stringify` does not guarantee key order across JavaScript engines or object construction paths.

Verbatim `raw_data` preserves auditability: an auditor can independently re-hash the raw data to verify the `evidence_hash`.

## Consequences

- The `evidence_hash` is a content hash, not an identity hash. Two records with identical `raw_data` (e.g., two identical IAM users in different accounts) produce the same hash.
- Users must not rely on `id` for cross-run deduplication — use `evidence_hash` instead.
- `raw_data` can be large (e.g., full CloudTrail event JSON). `evidence.json` may be multi-MB for accounts with heavy CloudTrail activity. Acceptable for v1 (audit package, not a streamed API).
- Schema version bump protocol: increment `schema_version` in `RunMeta` and document migration in CHANGELOG.
