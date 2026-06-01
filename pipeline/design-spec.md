# Design Spec — soc2-collect CLI

**Stage:** 02 — Design  
**Track:** full  
**Date:** 2026-05-30  
**Status:** DRAFT  

---

## Org-Memory Query

No prior ADRs apply. This is a greenfield standalone CLI project with no shared service dependencies. Org-memory query returned no related ADRs; this is a greenfield decision for all architectural choices below.

---

## 1. System Design

### Architecture Overview

```
┌───────────────────────────────────────────────────────────────────────┐
│                         soc2-collect CLI                               │
│                                                                        │
│  ┌──────────┐    ┌────────────────────────────────────────────────┐   │
│  │  cli.ts  │───▶│              Orchestrator                      │   │
│  │ (entry)  │    │  1. load config  2. run collectors  3. output  │   │
│  └──────────┘    └────────────────────────────────────────────────┘   │
│        │                           │                                   │
│  ┌─────▼──────┐    ┌──────────────▼─────────────────────────────┐    │
│  │ config.ts  │    │              Collector Layer                 │    │
│  │            │    │  ┌───────────┐  ┌──────────────────────┐    │    │
│  │ YAML/JSON  │    │  │  GitHub   │  │       AWS            │    │    │
│  │ file +     │    │  │ collector │  │  ┌──────────────┐    │    │    │
│  │ env vars + │    │  │           │  │  │  CloudTrail  │    │    │    │
│  │ CLI flags  │    │  │ - repos   │  │  │  IAM         │    │    │    │
│  └────────────┘    │  │ - branch  │  │  │  Config      │    │    │    │
│                    │  │   protect │  │  │  S3          │    │    │    │
│                    │  │ - PR rules│  │  └──────────────┘    │    │    │
│                    │  │ - members │  │                      │    │    │
│                    │  │ - workflows│  └──────────────────────┘    │    │
│                    │  └───────────┘  ┌──────────────────────┐    │    │
│                    │                 │    Terraform          │    │    │
│                    │                 │    collector          │    │    │
│                    │                 │    (.tfstate parser)  │    │    │
│                    │                 └──────────────────────┘    │    │
│                    └──────────────────────────────────────────────┘    │
│                                           │                            │
│                    ┌──────────────────────▼─────────────────────────┐  │
│                    │              Evidence Engine                    │  │
│                    │                                                 │  │
│                    │  EvidenceStore (in-memory array of records)     │  │
│                    │       │                                         │  │
│                    │  ControlMapper  (evidence_type → CC controls)   │  │
│                    │       │                                         │  │
│                    │  StatusEngine   (PASS / PARTIAL / INSUFFICIENT) │  │
│                    └──────────────────────┬─────────────────────────┘  │
│                                           │                            │
│                    ┌──────────────────────▼─────────────────────────┐  │
│                    │              Output Layer                       │  │
│                    │                                                 │  │
│                    │  SchemaValidator ──▶ evidence.json              │  │
│                    │  ReportWriter   ──▶ report.md                   │  │
│                    └─────────────────────────────────────────────────┘  │
└───────────────────────────────────────────────────────────────────────┘
```

### Key Principles

- **No I/O side effects during collection** — each collector returns records; the orchestrator writes files.
- **Fail-open per source** — a failed collector yields a `collection-error` record; other collectors continue.
- **All mapping is data, not code** — `control-map.json` and `control-manifest.json` are the authoritative source of truth for what evidence maps to which controls. Engineers update data files, not TypeScript, when controls change.
- **Deterministic output** — same inputs produce identical `evidence_hash` values across runs.

---

## 2. Project Structure

```
soc2-collect/
├── src/
│   ├── cli.ts                         # Commander.js entry point
│   ├── config.ts                      # config loading (file → env → flags)
│   ├── types.ts                       # all shared TypeScript interfaces
│   ├── collectors/
│   │   ├── github.ts
│   │   ├── aws-cloudtrail.ts
│   │   ├── aws-iam.ts
│   │   ├── aws-config.ts
│   │   ├── aws-s3.ts
│   │   ├── terraform.ts
│   │   └── index.ts                   # Collector interface + registry
│   ├── mapping/
│   │   ├── control-map.json           # evidence_type → CC control IDs[]
│   │   ├── control-manifest.json      # CC control → required evidence_types[]
│   │   └── cc-controls.json           # static list of all CC controls + descriptions
│   ├── engine/
│   │   ├── evidence-store.ts          # in-memory store, hash computation
│   │   ├── status-engine.ts           # PASS/PARTIAL/INSUFFICIENT logic
│   │   └── schema.json                # JSON Schema for evidence.json
│   └── output/
│       ├── evidence-writer.ts         # validates + writes evidence.json
│       └── report-writer.ts           # renders report.md
├── tests/
│   ├── unit/
│   │   ├── evidence-store.test.ts
│   │   ├── status-engine.test.ts
│   │   └── collectors/
│   │       └── terraform.test.ts      # no network; pure parser
│   └── integration/
│       └── github.integration.test.ts # requires TEST_GITHUB_TOKEN
├── soc2-collect.config.example.yaml
├── package.json
├── tsconfig.json
└── jest.config.ts
```

---

## 3. Data Models

### 3.1 EvidenceRecord

```typescript
type SourceType =
  | 'github'
  | 'aws-cloudtrail'
  | 'aws-iam'
  | 'aws-config'
  | 'aws-s3'
  | 'terraform'
  | 'collection-error'    // synthetic record for a failed collector
  | 'manual-required';    // placeholder for controls that need human evidence

interface EvidenceRecord {
  id: string;              // UUID v4
  source: SourceType;
  timestamp: string;       // ISO-8601 UTC — event time from the source system
  collected_at: string;    // ISO-8601 UTC — time the CLI fetched this record
  control_ids: string[];   // e.g. ['CC6.1', 'CC6.3']
  evidence_type: string;   // e.g. 'iam-mfa-status', 'branch-protection'
  evidence_hash: string;   // SHA-256 hex of deterministic JSON-serialize(raw_data)
  raw_data: Record<string, unknown>;
}
```

**Hashing contract:** `evidence_hash = sha256(JSON.stringify(raw_data, sortedReplacer))` where `sortedReplacer` recursively sorts object keys alphabetically. Arrays are NOT reordered (order is semantically meaningful in API responses).

### 3.2 EvidenceFile (evidence.json top-level)

```typescript
interface RunMeta {
  run_id: string;           // UUID v4
  started_at: string;       // ISO-8601 UTC
  finished_at: string;      // ISO-8601 UTC
  cli_version: string;      // from package.json
  schema_version: string;   // '1.0.0'
  controls_evaluated: number;
  controls_pass: number;
  controls_partial: number;
  controls_insufficient: number;
  sources_attempted: SourceType[];
  sources_failed: SourceType[];
}

interface EvidenceFile {
  meta: RunMeta;
  records: EvidenceRecord[];
}
```

### 3.3 ControlStatus (internal — not serialised to evidence.json)

```typescript
interface Finding {
  record_id: string;
  description: string;   // human-readable non-compliant detail
}

interface ControlStatus {
  control_id: string;
  status: 'PASS' | 'PARTIAL' | 'INSUFFICIENT';
  evidence_count: number;
  findings: Finding[];
  missing_evidence_types: string[];
}
```

### 3.4 Config (soc2-collect.config.yaml)

```yaml
# soc2-collect.config.example.yaml
github:
  token: ""          # or set GITHUB_TOKEN env var
  org: ""            # GitHub organization name

aws:
  region: us-east-1
  # credentials from env (AWS_ACCESS_KEY_ID etc.) or instance profile by default
  lookback_days: 90  # days of CloudTrail / workflow history

terraform:
  state_paths:       # list of .tfstate files or directories
    - ./terraform/

output:
  dir: ./soc2-output # output directory root; run date is appended automatically
```

### 3.5 Control-Map Data File (mapping/control-map.json)

```json
{
  "branch-protection":        ["CC8.1"],
  "pr-review-requirements":   ["CC8.1", "CC5.2"],
  "github-workflow-runs":     ["CC8.1", "CC7.1"],
  "github-org-members":       ["CC6.1", "CC6.3", "CC1.3"],
  "github-saml-sso":          ["CC6.2", "CC6.3"],
  "iam-user-list":            ["CC6.1", "CC6.4"],
  "iam-mfa-status":           ["CC6.1", "CC6.2"],
  "iam-access-key-age":       ["CC6.1", "CC6.4"],
  "iam-password-policy":      ["CC6.1", "CC6.3"],
  "iam-role-policies":        ["CC6.1", "CC6.3", "CC5.2"],
  "aws-config-compliance":    ["CC4.1", "CC4.2", "CC7.1", "CC7.3", "CC5.2"],
  "cloudtrail-events":        ["CC6.2", "CC6.4", "CC7.2", "CC7.4", "CC7.5"],
  "s3-bucket-policy":         ["CC6.5", "CC6.7"],
  "s3-public-access-block":   ["CC6.5", "CC6.7"],
  "terraform-resource":       ["CC8.1", "CC5.1", "CC6.6"],
  "collection-error":         [],
  "manual-required":          []
}
```

### 3.6 Control-Manifest Data File (mapping/control-manifest.json)

Defines which evidence types are **required** for a control to be PASS-eligible:

```json
{
  "CC1.1": { "required": [], "manual_only": true, "description": "Management philosophy and operating style" },
  "CC1.2": { "required": [], "manual_only": true, "description": "Board oversight" },
  "CC1.3": { "required": ["github-org-members"], "manual_only": false, "description": "Organizational structure" },
  "CC1.4": { "required": [], "manual_only": true, "description": "Commitment to competence" },
  "CC1.5": { "required": ["iam-user-list", "github-org-members"], "manual_only": false, "description": "Accountability" },
  "CC2.1": { "required": [], "manual_only": true, "description": "Internal communication" },
  "CC2.2": { "required": [], "manual_only": true, "description": "External communication" },
  "CC2.3": { "required": [], "manual_only": true, "description": "Communication to external parties" },
  "CC3.1": { "required": [], "manual_only": true, "description": "Risk assessment process" },
  "CC3.2": { "required": [], "manual_only": true, "description": "Risk identification" },
  "CC3.3": { "required": [], "manual_only": true, "description": "Risk analysis" },
  "CC3.4": { "required": [], "manual_only": true, "description": "Risk response" },
  "CC4.1": { "required": ["aws-config-compliance", "cloudtrail-events"], "manual_only": false, "description": "Performance monitoring" },
  "CC4.2": { "required": ["aws-config-compliance"], "manual_only": false, "description": "Deficiency evaluation" },
  "CC5.1": { "required": ["terraform-resource"], "manual_only": false, "description": "Control design and implementation" },
  "CC5.2": { "required": ["aws-config-compliance", "iam-role-policies"], "manual_only": false, "description": "Controls for technology" },
  "CC5.3": { "required": [], "manual_only": true, "description": "Vendor management" },
  "CC6.1": { "required": ["iam-user-list", "iam-mfa-status", "iam-password-policy"], "manual_only": false, "description": "Logical access controls" },
  "CC6.2": { "required": ["iam-mfa-status", "cloudtrail-events"], "manual_only": false, "description": "Authentication" },
  "CC6.3": { "required": ["iam-role-policies", "github-org-members"], "manual_only": false, "description": "Authorization" },
  "CC6.4": { "required": ["cloudtrail-events", "iam-access-key-age"], "manual_only": false, "description": "Removal of access" },
  "CC6.5": { "required": ["s3-bucket-policy", "s3-public-access-block"], "manual_only": false, "description": "Logical access to output" },
  "CC6.6": { "required": ["terraform-resource"], "manual_only": false, "description": "Network access controls" },
  "CC6.7": { "required": ["s3-bucket-policy"], "manual_only": false, "description": "Encryption of data" },
  "CC6.8": { "required": ["aws-config-compliance", "iam-role-policies"], "manual_only": false, "description": "Prevention of unauthorized access" },
  "CC7.1": { "required": ["aws-config-compliance", "cloudtrail-events"], "manual_only": false, "description": "System monitoring" },
  "CC7.2": { "required": ["cloudtrail-events"], "manual_only": false, "description": "Anomaly detection" },
  "CC7.3": { "required": ["aws-config-compliance"], "manual_only": false, "description": "Environmental threats" },
  "CC7.4": { "required": ["cloudtrail-events"], "manual_only": false, "description": "Incident detection" },
  "CC7.5": { "required": ["cloudtrail-events"], "manual_only": false, "description": "Incident response" },
  "CC8.1": { "required": ["branch-protection", "pr-review-requirements", "github-workflow-runs"], "manual_only": false, "description": "Change management" },
  "CC9.1": { "required": [], "manual_only": true, "description": "Risk mitigation" },
  "CC9.2": { "required": [], "manual_only": true, "description": "Vendor contracts" }
}
```

> **Note on control count:** The 2017 AICPA TSC CC framework has 33 sub-criteria (CC1.1–CC9.2). The brief references "29 controls". Per OQ-1, the exact framework version is unconfirmed. The manifest above uses the 2017 framework's 33 sub-criteria. The manifest is a data file — adjusting the count requires no code changes, only updating this file and `cc-controls.json`. See ADR-0001.

---

## 4. API Contracts

### 4.1 Collector Interface

```typescript
interface CollectorConfig {
  github?: { token: string; org: string; lookback_days: number };
  aws?: { region: string; lookback_days: number };
  terraform?: { state_paths: string[] };
}

interface CollectorResult {
  records: EvidenceRecord[];
  errors: CollectorError[];
}

interface CollectorError {
  source: SourceType;
  code: string;           // e.g. 'AUTH_FAILURE', 'NETWORK_ERROR'
  message: string;
  affected_evidence_types: string[];
}

interface Collector {
  readonly source: SourceType;
  readonly produces: string[];   // evidence_types this collector emits
  collect(config: CollectorConfig): Promise<CollectorResult>;
}
```

All collectors implement `Collector`. Errors are returned in `CollectorResult.errors`; exceptions are caught by the orchestrator and converted to `collection-error` records.

### 4.2 StatusEngine Interface

```typescript
interface StatusEngine {
  evaluate(
    records: EvidenceRecord[],
    manifest: ControlManifest
  ): Map<string, ControlStatus>;
}
```

Status rules (see ADR-0003):
- `manual_only: true` controls always evaluate to INSUFFICIENT (by design, not a gap).
- `manual_only: false` controls:
  - **INSUFFICIENT**: zero evidence records mapped to this control.
  - **PARTIAL**: at least one required `evidence_type` is missing from collected records, OR any record for this control has a non-compliant flag in its `raw_data`.
  - **PASS**: all required evidence types present AND no non-compliant records.

### 4.3 CLI Flags

```
soc2-collect [options]

Options:
  --config <path>          YAML or JSON config file
  --output <dir>           Output directory (default: ./soc2-output/<date>)
  --controls <ids>         Comma-separated CC control IDs to collect (e.g. CC6.1,CC8.1)
  --dry-run                Validate credentials and sources; do not write output
  --lookback-days <n>      Override CloudTrail/workflow lookback (default: 90)
  --no-github              Skip GitHub collection
  --no-aws                 Skip all AWS collection
  --no-terraform           Skip Terraform state collection
  --verbose                Debug-level stderr logging
  --version                Print version
  --help                   Print help
```

### 4.4 Exit Codes

| Code | Meaning |
|---|---|
| 0 | All controls PASS |
| 1 | One or more controls PARTIAL or INSUFFICIENT |
| 2 | Fatal error (missing config, unwritable output dir, schema validation failure) |

---

## 5. Component Ownership

| Component | Owner Workstream |
|---|---|
| `src/cli.ts`, `src/config.ts` | backend |
| `src/collectors/github.ts` | backend |
| `src/collectors/aws-*.ts` | backend |
| `src/collectors/terraform.ts` | backend |
| `src/engine/` | backend |
| `src/mapping/*.json` | backend (data) |
| `src/output/evidence-writer.ts` | backend |
| `src/output/report-writer.ts` | backend |
| `package.json`, `tsconfig.json`, `jest.config.ts` | platform |
| `tests/unit/` | qa |
| `tests/integration/` | qa |

No frontend workstream — this is a pure CLI tool.

---

## 6. Non-Functional Requirements

### Performance

- **Single-run target:** complete collection from all sources in < 3 minutes for a typical startup (≤ 50 GitHub repos, single AWS account, ≤ 10 Terraform state files).
- **GitHub API:** respect rate limits (5,000 req/hr for PAT). The GitHub collector must emit a warning if remaining rate limit < 100 before starting collection.
- **AWS CloudTrail:** `LookupEvents` is paginated. The collector must paginate fully; do not truncate at the first page. Expected latency ≤ 60s for 90-day lookback on a small account.
- **Parallelism:** GitHub, AWS, and Terraform collectors run concurrently (`Promise.allSettled`). Within AWS, individual service collectors (CloudTrail, IAM, Config, S3) also run concurrently.

### Security

- **Credentials never written to output files.** Config is loaded in memory only; no credential values appear in `evidence.json`, `report.md`, or any stderr output.
- **`raw_data` may contain sensitive values** (IAM policy JSON, CloudTrail actor ARNs). This is intentional — the evidence package is for the audit team, not for public distribution. Callers must treat output files as sensitive.
- **No network calls from the output layer.** `evidence-writer.ts` and `report-writer.ts` are pure file writers; they must not make API calls.
- **Terraform state files may contain secrets** (e.g., in `outputs`). The Terraform collector must skip `outputs` blocks and log a warning; it only parses `resources`.

### Reliability

- **Fail-open per source** (see ADR-0005). A collector panic/exception is caught; a `collection-error` EvidenceRecord is inserted and the run continues.
- **Idempotent output directory:** if the output directory already exists, the CLI overwrites files without prompting.

### Scalability

- v1 is single-account, single-org. Multi-account (AWS Organizations) is v2.

---

## 7. Observability Instrumentation

All instrumentation writes to **stderr** in a structured line format:
`[LEVEL] [source] message {key=value ...}`

### Log Lines (stderr)

| Event | Level | Line |
|---|---|---|
| Collector started | INFO | `[INFO] [github] starting collection org=acme lookback=90d` |
| Collector complete | INFO | `[INFO] [github] collected records=47 repos=23 duration_ms=1240` |
| Rate-limit warning | WARN | `[WARN] [github] rate limit low remaining=87 resets_at=<time>` |
| Collector error | WARN | `[WARN] [aws-cloudtrail] collection failed code=AUTH_FAILURE message=...` |
| Schema validation pass | INFO | `[INFO] [output] schema validation passed records=312` |
| Schema validation fail | ERROR | `[ERROR] [output] schema validation failed errors=[...]` |
| Control summary | INFO | `[INFO] [engine] CC1: 2 PASS 1 PARTIAL 2 INSUFFICIENT` (one line per group) |
| Run complete | INFO | `[INFO] run finished run_id=<uuid> duration_ms=45230 pass=8 partial=4 insufficient=17` |

### Summary Table (stderr, after completion)

```
Control Status Summary
======================
CC1  ██░░░  2 PASS  1 PARTIAL  2 INSUFFICIENT
CC2  ░░░    0 PASS  0 PARTIAL  3 INSUFFICIENT
...
```

### Evidence-Hash Comparison (post-run, user-driven)

Users can diff two runs with:
```bash
jq '[.records[] | {evidence_type, evidence_hash}] | sort_by(.evidence_type)' run1/evidence.json > a.json
jq '[.records[] | {evidence_type, evidence_hash}] | sort_by(.evidence_type)' run2/evidence.json > b.json
diff a.json b.json
```
Document this in README — no tooling needed in v1.

---

## 8. Open Technical Questions

**QUESTION:** OQ-1 from brief — which AICPA TSC CC framework version (2017 vs 2022) should the control manifest use? The 2017 framework has 33 sub-criteria; the 2022 revision restructured some. The design above uses 2017 (33 controls). If the answer is 2022, update `control-manifest.json` and `cc-controls.json` — no code changes required. @PM

**QUESTION:** For the GitHub `cloudtrail-events` COMPLIANCE check (CC4.1): should the CLI flag a `non_compliant: true` marker on individual CloudTrail records (e.g., a console login without MFA), or report findings only at the control level in report.md? The current design reports findings at the ControlStatus level (not in raw_data). @PM

**QUESTION:** Should `evidence.json` include a `schema_url` pointer to a hosted JSON Schema for external validation tooling, or keep the schema bundled-only in v1? @PM

---

STATUS: DRAFT
