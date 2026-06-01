/**
 * Unit tests for src/backend/engine/status-engine.ts
 *
 * AC-13: Control status computation (PASS / PARTIAL / INSUFFICIENT)
 * AC-14: All 33 CC controls appear in output even with no evidence
 *
 * The StatusEngine class loads control-manifest.json and cc-controls.json
 * from disk at construction time; no mocking is used here.
 */

import { StatusEngine } from '../../../backend/engine/status-engine';
import { createRecord } from '../../../backend/engine/evidence-store';
import { EvidenceRecord } from '../../../backend/types';

// Helper — build a minimal evidence record without needing real API responses
function makeRecord(
  evidenceType: string,
  controlIds: string[],
  overrides: Record<string, unknown> = {}
): EvidenceRecord {
  return createRecord('aws-iam', evidenceType, controlIds, { stub: true, ...overrides });
}

// ─── @AC-14 All 33 CC controls appear even with zero records ─────────────────

describe('@AC-14 All 33 CC controls appear in output with no records', () => {
  let engine: StatusEngine;
  let result: Map<string, import('../../../backend/types').ControlStatus>;

  beforeAll(() => {
    engine = new StatusEngine();
    result = engine.evaluate([]);
  });

  test('output contains exactly 33 entries', () => {
    expect(result.size).toBe(33);
  });

  const allControls = [
    'CC1.1', 'CC1.2', 'CC1.3', 'CC1.4', 'CC1.5',
    'CC2.1', 'CC2.2', 'CC2.3',
    'CC3.1', 'CC3.2', 'CC3.3', 'CC3.4',
    'CC4.1', 'CC4.2',
    'CC5.1', 'CC5.2', 'CC5.3',
    'CC6.1', 'CC6.2', 'CC6.3', 'CC6.4', 'CC6.5', 'CC6.6', 'CC6.7', 'CC6.8',
    'CC7.1', 'CC7.2', 'CC7.3', 'CC7.4', 'CC7.5',
    'CC8.1',
    'CC9.1', 'CC9.2',
  ];

  test.each(allControls)('%s is present in the output map', (controlId) => {
    expect(result.has(controlId)).toBe(true);
  });

  test('every entry has a valid status field', () => {
    for (const [, cs] of result) {
      expect(['PASS', 'PARTIAL', 'INSUFFICIENT']).toContain(cs.status);
    }
  });

  test('every entry has a control_id that matches its map key', () => {
    for (const [key, cs] of result) {
      expect(cs.control_id).toBe(key);
    }
  });
});

// ─── @AC-13 PASS — all required types present, no findings ───────────────────

describe('@AC-13 PASS — all required evidence types present and no non-compliant records', () => {
  let engine: StatusEngine;

  beforeAll(() => { engine = new StatusEngine(); });

  test('CC6.1 is PASS when iam-user-list, iam-mfa-status, iam-password-policy are all present', () => {
    // CC6.1 required: iam-user-list, iam-mfa-status, iam-password-policy
    const records: EvidenceRecord[] = [
      // Use real field shapes so detectFindings() does not flag them
      createRecord('aws-iam', 'iam-user-list', ['CC6.1'],
        { UserName: 'alice', MFADevices: [{ SerialNumber: 'arn:mfa/alice' }] }),
      createRecord('aws-iam', 'iam-mfa-status', ['CC6.1'],
        { UserName: 'alice', mfa_active: true }),
      createRecord('aws-iam', 'iam-password-policy', ['CC6.1'],
        { MinimumPasswordLength: 14, RequireMFA: true }),
    ];
    const result = engine.evaluate(records);
    expect(result.get('CC6.1')?.status).toBe('PASS');
  });

  test('CC6.1 has zero findings when all records are compliant', () => {
    const records: EvidenceRecord[] = [
      createRecord('aws-iam', 'iam-user-list', ['CC6.1'],
        { UserName: 'bob', MFADevices: [{ SerialNumber: 'arn:mfa/bob' }] }),
      createRecord('aws-iam', 'iam-mfa-status', ['CC6.1'], { mfa_active: true }),
      createRecord('aws-iam', 'iam-password-policy', ['CC6.1'],
        { MinimumPasswordLength: 12, RequireMFA: true }),
    ];
    const result = engine.evaluate(records);
    expect(result.get('CC6.1')?.findings).toHaveLength(0);
  });

  test('CC6.1 missing_evidence_types is empty when all types are present', () => {
    const records: EvidenceRecord[] = [
      createRecord('aws-iam', 'iam-user-list', ['CC6.1'],
        { UserName: 'carol', MFADevices: [{ SerialNumber: 'arn:mfa/carol' }] }),
      createRecord('aws-iam', 'iam-mfa-status', ['CC6.1'], { mfa_active: true }),
      createRecord('aws-iam', 'iam-password-policy', ['CC6.1'],
        { MinimumPasswordLength: 12, RequireMFA: true }),
    ];
    const result = engine.evaluate(records);
    expect(result.get('CC6.1')?.missing_evidence_types).toHaveLength(0);
  });

  test('CC6.1 evidence_count equals the number of matching records', () => {
    const records: EvidenceRecord[] = [
      createRecord('aws-iam', 'iam-user-list', ['CC6.1'],
        { UserName: 'dave', MFADevices: [{ SerialNumber: 'arn:mfa/dave' }] }),
      createRecord('aws-iam', 'iam-mfa-status', ['CC6.1'], { mfa_active: true }),
      createRecord('aws-iam', 'iam-password-policy', ['CC6.1'],
        { MinimumPasswordLength: 12, RequireMFA: true }),
    ];
    const result = engine.evaluate(records);
    expect(result.get('CC6.1')?.evidence_count).toBe(3);
  });
});

// ─── @AC-13 PARTIAL — one required type missing ───────────────────────────────

describe('@AC-13 PARTIAL — at least one required evidence type is missing', () => {
  let engine: StatusEngine;

  beforeAll(() => { engine = new StatusEngine(); });

  test('CC6.1 is PARTIAL when iam-password-policy is absent', () => {
    // Provide only iam-user-list and iam-mfa-status; iam-password-policy is missing
    const records: EvidenceRecord[] = [
      createRecord('aws-iam', 'iam-user-list', ['CC6.1'],
        { UserName: 'eve', MFADevices: [{ SerialNumber: 'arn:mfa/eve' }] }),
      createRecord('aws-iam', 'iam-mfa-status', ['CC6.1'], { mfa_active: true }),
    ];
    const result = engine.evaluate(records);
    expect(result.get('CC6.1')?.status).toBe('PARTIAL');
  });

  test('missing_evidence_types lists iam-password-policy', () => {
    const records: EvidenceRecord[] = [
      createRecord('aws-iam', 'iam-user-list', ['CC6.1'],
        { UserName: 'frank', MFADevices: [{ SerialNumber: 'arn:mfa/frank' }] }),
      createRecord('aws-iam', 'iam-mfa-status', ['CC6.1'], { mfa_active: true }),
    ];
    const result = engine.evaluate(records);
    expect(result.get('CC6.1')?.missing_evidence_types).toContain('iam-password-policy');
  });
});

// ─── @AC-13 INSUFFICIENT — no records at all ─────────────────────────────────

describe('@AC-13 INSUFFICIENT — zero evidence records mapped to the control', () => {
  let engine: StatusEngine;

  beforeAll(() => { engine = new StatusEngine(); });

  test('CC6.5 is INSUFFICIENT when it has zero mapped records', () => {
    // Provide records only for CC6.1; CC6.5 gets nothing
    const records: EvidenceRecord[] = [
      createRecord('aws-iam', 'iam-user-list', ['CC6.1'],
        { UserName: 'grace', MFADevices: [{ SerialNumber: 'arn:mfa/grace' }] }),
      createRecord('aws-iam', 'iam-mfa-status', ['CC6.1'], { mfa_active: true }),
      createRecord('aws-iam', 'iam-password-policy', ['CC6.1'],
        { MinimumPasswordLength: 12, RequireMFA: true }),
    ];
    const result = engine.evaluate(records);
    expect(result.get('CC6.5')?.status).toBe('INSUFFICIENT');
  });

  test('CC6.5 evidence_count is 0 when no records are mapped to it', () => {
    const result = engine.evaluate([]);
    expect(result.get('CC6.5')?.evidence_count).toBe(0);
  });
});

// ─── @AC-13 PARTIAL — non-compliant finding from detectFindings() ─────────────

describe('@AC-13 PARTIAL — non-compliant finding detected in a record', () => {
  let engine: StatusEngine;

  beforeAll(() => { engine = new StatusEngine(); });

  test('CC6.1 is PARTIAL when an IAM user has no MFA devices enrolled', () => {
    // detectFindings() flags iam-user-list records where MFADevices is an empty array
    const records: EvidenceRecord[] = [
      createRecord('aws-iam', 'iam-user-list', ['CC6.1'],
        { UserName: 'hank', MFADevices: [] }), // no MFA — non-compliant
      createRecord('aws-iam', 'iam-mfa-status', ['CC6.1'], { mfa_active: false }),
      createRecord('aws-iam', 'iam-password-policy', ['CC6.1'],
        { MinimumPasswordLength: 12, RequireMFA: true }),
    ];
    const result = engine.evaluate(records);
    expect(result.get('CC6.1')?.status).toBe('PARTIAL');
  });

  test('the finding describes the non-compliant IAM user', () => {
    const records: EvidenceRecord[] = [
      createRecord('aws-iam', 'iam-user-list', ['CC6.1'],
        { UserName: 'ivan', MFADevices: [] }),
      createRecord('aws-iam', 'iam-mfa-status', ['CC6.1'], { mfa_active: false }),
      createRecord('aws-iam', 'iam-password-policy', ['CC6.1'],
        { MinimumPasswordLength: 12, RequireMFA: true }),
    ];
    const result = engine.evaluate(records);
    const finding = result.get('CC6.1')?.findings[0];
    expect(finding?.description).toContain('ivan');
  });

  test('missing_evidence_types is empty when all required types are present despite a finding', () => {
    const records: EvidenceRecord[] = [
      createRecord('aws-iam', 'iam-user-list', ['CC6.1'],
        { UserName: 'jane', MFADevices: [] }),
      createRecord('aws-iam', 'iam-mfa-status', ['CC6.1'], { mfa_active: false }),
      createRecord('aws-iam', 'iam-password-policy', ['CC6.1'],
        { MinimumPasswordLength: 12, RequireMFA: true }),
    ];
    const result = engine.evaluate(records);
    expect(result.get('CC6.1')?.missing_evidence_types).toHaveLength(0);
  });
});

// ─── @AC-13 manual_only controls always INSUFFICIENT ─────────────────────────

describe('@AC-13 manual_only controls always evaluate to INSUFFICIENT', () => {
  let engine: StatusEngine;

  beforeAll(() => { engine = new StatusEngine(); });

  // These controls have manual_only: true in the manifest
  const manualOnlyControls = [
    'CC1.1', 'CC1.2', 'CC1.4',
    'CC2.1', 'CC2.2', 'CC2.3',
    'CC3.1', 'CC3.2', 'CC3.3', 'CC3.4',
    'CC5.3',
    'CC9.1', 'CC9.2',
  ];

  // Attempt to inject records for these controls — should still be INSUFFICIENT
  const records: EvidenceRecord[] = [
    makeRecord('manual-required', ['CC1.1', 'CC2.1', 'CC9.1']),
  ];

  test.each(manualOnlyControls)(
    '%s is always INSUFFICIENT regardless of any records provided',
    (controlId) => {
      const result = engine.evaluate(records);
      expect(result.get(controlId)?.status).toBe('INSUFFICIENT');
    }
  );
});
