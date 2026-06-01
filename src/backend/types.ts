export type SourceType =
  | 'github'
  | 'aws-cloudtrail'
  | 'aws-iam'
  | 'aws-config'
  | 'aws-s3'
  | 'terraform'
  | 'collection-error'
  | 'manual-required';

export interface EvidenceRecord {
  id: string;
  source: SourceType;
  timestamp: string;
  collected_at: string;
  control_ids: string[];
  evidence_type: string;
  evidence_hash: string;
  raw_data: Record<string, unknown>;
}

export interface RunMeta {
  run_id: string;
  started_at: string;
  finished_at: string;
  cli_version: string;
  schema_version: string;
  controls_evaluated: number;
  controls_pass: number;
  controls_partial: number;
  controls_insufficient: number;
  sources_attempted: SourceType[];
  sources_failed: SourceType[];
}

export interface EvidenceFile {
  meta: RunMeta;
  records: EvidenceRecord[];
}

export interface Finding {
  record_id: string;
  description: string;
}

export interface ControlStatus {
  control_id: string;
  status: 'PASS' | 'PARTIAL' | 'INSUFFICIENT';
  evidence_count: number;
  findings: Finding[];
  missing_evidence_types: string[];
}

export interface CollectorConfig {
  github?: { token: string; org: string; lookback_days: number };
  aws?: { region: string; lookback_days: number };
  terraform?: { state_paths: string[] };
  controls_filter?: string[];
}

export interface CollectorError {
  source: SourceType;
  code: string;
  message: string;
  affected_evidence_types: string[];
}

export interface CollectorResult {
  records: EvidenceRecord[];
  errors: CollectorError[];
}

export interface Collector {
  readonly source: SourceType;
  readonly produces: string[];
  collect(config: CollectorConfig): Promise<CollectorResult>;
}

export interface ControlManifestEntry {
  required: string[];
  manual_only: boolean;
  description: string;
}

export type ControlManifest = Record<string, ControlManifestEntry>;
export type ControlMap = Record<string, string[]>;

export interface CCControl {
  id: string;
  group: string;
  description: string;
}
