# Clarification Log — soc2-collect CLI

**Stage:** 03 — Pre-Build Clarification  
**Date:** 2026-05-30  
**Track:** full  

All open questions from `pipeline/brief.md` (OQ-1 through OQ-7) and `pipeline/design-spec.md` (Design Questions 1–3) are resolved below. No questions require escalation. No scope changes.

---

## Brief Open Questions

### OQ-1: CC Framework Version (2017 vs 2022)

**PM-ANSWER:** Use the **2017 AICPA Trust Services Criteria** framework. The majority of first-time SOC 2 Type II engagements still reference the 2017 criteria; auditors working with startups almost universally use it. The 2022 version made minor corrections but did not restructure the CC controls meaningfully for a first audit.

The actual control count under the 2017 framework is **33 sub-criteria** (CC1.1–CC9.2), not 29 as stated in the original feature request. The "29" figure in the brief was an approximation. The design spec uses 33 — this is correct and no code change is needed. The brief will be noted as containing an approximation.

**Impact:** No scope change. The control manifest already has 33 entries. The `cc-controls.json` file will list all 33.

---

### OQ-2: GitHub Authentication (PAT vs GitHub App)

**PM-ANSWER:** **Personal Access Token (PAT) only in v1.** A startup engineering lead running an ad-hoc audit tool will have a PAT readily available. GitHub App installation is appropriate for production integrations but adds OAuth flow complexity that is out of scope for a manual CLI run. GitHub App support is a v2 enhancement.

**Impact:** No scope change.

---

### OQ-3: Lookback Window for CloudTrail and Workflow History

**PM-ANSWER:** **90-day default, configurable via `--lookback-days <n>` CLI flag** (already specified in the design). 90 days is the minimum meaningful window for a Type II audit. Auditors often request the full audit period (typically 6–12 months for a first audit); the flag accommodates this. The config file also exposes `aws.lookback_days`.

Note: AWS CloudTrail `LookupEvents` API supports a maximum of 90 days for the management events lookup. For longer windows, users must have CloudTrail logs stored in S3 and query via Athena — this is out of scope for v1. The CLI documentation must clearly state this limit.

**Impact:** Minor documentation requirement added. No scope change.

---

### OQ-4: Terraform State Backends (Local vs Remote)

**PM-ANSWER:** **Local `.tfstate` files only in v1.** Users provide file paths or a directory. Remote backends (S3, Terraform Cloud, Azure Blob) require additional authentication configuration and are a common v2 ask. For a first audit, most startups can run `terraform state pull > local.tfstate` to get a local copy.

Document the workaround (`terraform state pull`) in the README.

**Impact:** No scope change.

---

### OQ-5: Evidence Hash Source (Raw API Response vs Normalized Record)

**PM-ANSWER:** **Hash the `raw_data` field as stored in the evidence record** (post minimal normalization: null removal, string trimming). This matches ADR-0002. The hash and the stored data are always mutually verifiable — an auditor or tool can re-hash the `raw_data` value in any record and compare against `evidence_hash`.

Pre-normalization hashing was considered but rejected: the raw API response format varies between SDK versions and response encodings, making cross-version reproducibility unreliable.

**Impact:** No scope change. ADR-0002 already specifies this.

---

### OQ-6: Controls with No Automated Evidence (Manual-Only Controls)

**PM-ANSWER:** **Emit a synthetic `manual-required` evidence record** for each `manual_only: true` control. The record's `raw_data` contains:
- `control_id`: the CC control
- `description`: what the control requires
- `suggested_sources`: a list of suggested evidence sources (e.g., "Board meeting minutes", "HR onboarding records", "Vendor risk assessment")
- `guidance`: one or two sentences of audit-prep guidance

These records make manual-only controls explicit in `evidence.json` (visible to tooling) and give the security lead an actionable checklist. They always evaluate as INSUFFICIENT in the status engine, but `report.md` distinguishes them with the note "**Automation not possible — manual evidence required**" rather than treating them as gaps.

**Impact:** Minor scope addition. Adds a `manual-required` source type to the EvidenceRecord (already listed as a SourceType in the design spec). Requires updating `control-manifest.json` with guidance text — a data-only change.

---

### OQ-7: AWS GovCloud / FIPS Endpoints

**PM-ANSWER:** **Standard commercial AWS endpoints only in v1.** GovCloud users operate under different compliance regimes (FedRAMP, ITAR) that require specialised tooling and are not representative of the primary user (startup preparing for commercial SOC 2). Document this as a known limitation.

**Impact:** No scope change.

---

## Design Open Questions

### Design Q1: CC Framework Version

Already resolved by OQ-1 above.

---

### Design Q2: Non-Compliant Flag Placement (Individual Records vs Control Level)

**PM-ANSWER:** **Report non-compliant findings at the `ControlStatus` level only** — do not annotate individual `raw_data` records with a CLI-generated `non_compliant` field.

Rationale: `raw_data` is a verbatim source payload (see ADR-0002). Injecting a `non_compliant` annotation would pollute the evidence record with CLI interpretation, undermining its value as an objective source artefact. Findings (e.g., "user alice@acme.com has no MFA device") are derived by the `StatusEngine` and stored as `Finding` objects in `ControlStatus`, which feeds `report.md` only.

**Impact:** No scope change. StatusEngine produces findings; `raw_data` remains unmodified.

---

### Design Q3: Hosted schema_url in evidence.json

**PM-ANSWER:** **No hosted schema URL in v1.** Bundle the JSON Schema at `src/engine/schema.json` and ship it in the npm package. The `meta.schema_version` field (`"1.0.0"`) allows external tools to locate the bundled schema via `require.resolve`. Hosting a schema URL introduces an external dependency (DNS, uptime) and CDN costs with no user benefit in v1.

**Impact:** No scope change.

---

## Summary

| Question | Resolved | Scope Change |
|---|---|---|
| OQ-1: CC framework version | 2017 TSC, 33 controls (not 29) | No — data file count correction only |
| OQ-2: GitHub auth | PAT only in v1 | No |
| OQ-3: Lookback window | 90d default, configurable; CloudTrail 90d API limit must be documented | No |
| OQ-4: Terraform state backends | Local files only; `terraform state pull` workaround documented | No |
| OQ-5: Evidence hash source | raw_data as stored (post-normalization) | No |
| OQ-6: Manual-only controls | synthetic manual-required records with guidance | Minor addition — data only |
| OQ-7: GovCloud / FIPS | Out of scope v1 | No |
| Design Q1 | Same as OQ-1 | No |
| Design Q2 | Findings at ControlStatus level only; raw_data unmodified | No |
| Design Q3 | No hosted schema URL; bundle in npm package | No |

**All 10 questions resolved. No blockers. Build may proceed.**
