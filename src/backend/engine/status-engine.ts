import { readFileSync } from 'fs';
import { join } from 'path';
import type { EvidenceRecord, ControlStatus, ControlManifest, CCControl, Finding } from '../types';

const MAPPING_DIR = join(__dirname, '..', 'mapping');

/**
 * Evaluates collected evidence records against the control manifest and
 * produces a PASS / PARTIAL / INSUFFICIENT verdict for every CC control.
 *
 * Loaded at construction time: control-manifest.json, cc-controls.json.
 * Validates that every control in the manifest exists in cc-controls.json.
 */
export class StatusEngine {
  private manifest: ControlManifest;
  private controls: CCControl[];

  constructor() {
    this.manifest = JSON.parse(
      readFileSync(join(MAPPING_DIR, 'control-manifest.json'), 'utf-8')
    ) as ControlManifest;

    this.controls = JSON.parse(
      readFileSync(join(MAPPING_DIR, 'cc-controls.json'), 'utf-8')
    ) as CCControl[];

    this.validateManifest();
  }

  private validateManifest(): void {
    const validIds = new Set(this.controls.map((c) => c.id));
    for (const id of Object.keys(this.manifest)) {
      if (!validIds.has(id)) {
        throw new Error(
          `control-manifest.json references unknown control "${id}" not found in cc-controls.json`
        );
      }
    }
  }

  evaluate(records: EvidenceRecord[]): Map<string, ControlStatus> {
    const result = new Map<string, ControlStatus>();

    for (const control of this.controls) {
      const manifestEntry = this.manifest[control.id];
      if (!manifestEntry) continue;

      const controlRecords = records.filter((r) =>
        r.control_ids.includes(control.id)
      );

      // manual_only controls are always INSUFFICIENT — this is by design, not a gap
      if (manifestEntry.manual_only) {
        result.set(control.id, {
          control_id: control.id,
          status: 'INSUFFICIENT',
          evidence_count: controlRecords.length,
          findings: [
            {
              record_id: '',
              description: 'Manual evidence required — automation not possible for this control.',
            },
          ],
          missing_evidence_types: [],
        });
        continue;
      }

      if (controlRecords.length === 0) {
        result.set(control.id, {
          control_id: control.id,
          status: 'INSUFFICIENT',
          evidence_count: 0,
          findings: [],
          missing_evidence_types: manifestEntry.required,
        });
        continue;
      }

      const presentTypes = new Set(controlRecords.map((r) => r.evidence_type));
      const missingTypes = manifestEntry.required.filter((t) => !presentTypes.has(t));

      const findings: Finding[] = detectFindings(controlRecords);

      const status: 'PASS' | 'PARTIAL' =
        missingTypes.length === 0 && findings.length === 0 ? 'PASS' : 'PARTIAL';

      result.set(control.id, {
        control_id: control.id,
        status,
        evidence_count: controlRecords.length,
        findings,
        missing_evidence_types: missingTypes,
      });
    }

    return result;
  }
}

/**
 * Inspect evidence records for known non-compliant patterns.
 * Findings are surfaced at the ControlStatus level (not embedded in raw_data).
 */
function detectFindings(records: EvidenceRecord[]): Finding[] {
  const findings: Finding[] = [];

  for (const record of records) {
    // IAM user with no MFA enrolled
    if (record.evidence_type === 'iam-user-list') {
      const raw = record.raw_data as {
        UserName?: string;
        MFADevices?: unknown[];
      };
      if (Array.isArray(raw.MFADevices) && raw.MFADevices.length === 0) {
        findings.push({
          record_id: record.id,
          description: `IAM user "${raw.UserName ?? 'unknown'}" has no MFA device enrolled.`,
        });
      }
    }

    // S3 bucket without all public access blocks enabled
    if (record.evidence_type === 's3-public-access-block') {
      const raw = record.raw_data as {
        BucketName?: string;
        BlockPublicAcls?: boolean;
        BlockPublicPolicy?: boolean;
        IgnorePublicAcls?: boolean;
        RestrictPublicBuckets?: boolean;
      };
      if (
        !raw.BlockPublicAcls ||
        !raw.BlockPublicPolicy ||
        !raw.IgnorePublicAcls ||
        !raw.RestrictPublicBuckets
      ) {
        findings.push({
          record_id: record.id,
          description: `S3 bucket "${raw.BucketName ?? 'unknown'}" does not have all public access blocks enabled.`,
        });
      }
    }

    // AWS Config rule non-compliance
    if (record.evidence_type === 'aws-config-compliance') {
      const raw = record.raw_data as {
        ConfigRuleName?: string;
        ComplianceType?: string;
      };
      if (raw.ComplianceType === 'NON_COMPLIANT') {
        findings.push({
          record_id: record.id,
          description: `AWS Config rule "${raw.ConfigRuleName ?? 'unknown'}" is NON_COMPLIANT.`,
        });
      }
    }
  }

  return findings;
}
