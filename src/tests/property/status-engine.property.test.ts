import * as fc from 'fast-check';
import { StatusEngine } from '../../backend/engine/status-engine';
import { createRecord } from '../../backend/engine/evidence-store';
import type { EvidenceRecord } from '../../backend/types';

const TOTAL_CONTROLS = 33;

const MANUAL_ONLY_IDS = [
  'CC1.1', 'CC1.2', 'CC1.4',
  'CC2.1', 'CC2.2', 'CC2.3',
  'CC3.1', 'CC3.2', 'CC3.3', 'CC3.4',
  'CC5.3',
  'CC9.1', 'CC9.2',
];

const AUTOMATABLE_EVIDENCE_TYPES = [
  'branch-protection', 'pr-review-requirements', 'github-workflow-runs',
  'github-org-members', 'aws-cloudtrail-events', 'iam-user-list',
  'iam-role-policies', 'iam-password-policy', 'aws-config-compliance',
  's3-public-access-block', 's3-bucket-policy', 'terraform-resource',
];

function makeRecord(evidenceType: string, rawData: Record<string, unknown>): EvidenceRecord {
  return createRecord('github', evidenceType, [], rawData);
}

describe('@AC-14 property: StatusEngine always returns exactly 33 controls', () => {
  const engine = new StatusEngine();

  it('evaluate([]) always returns exactly 33 controls', () => {
    const result = engine.evaluate([]);
    expect(result.size).toBe(TOTAL_CONTROLS);
  });

  it('evaluate with arbitrary records always returns exactly 33 controls', () => {
    fc.assert(
      fc.property(
        fc.array(
          fc.constantFrom(...AUTOMATABLE_EVIDENCE_TYPES).chain((evidenceType) =>
            fc.record({ key: fc.string({ minLength: 1 }), val: fc.string() }).map((kv) =>
              makeRecord(evidenceType, { [kv.key]: kv.val })
            )
          ),
          { maxLength: 20 }
        ),
        (records) => {
          const result = engine.evaluate(records);
          expect(result.size).toBe(TOTAL_CONTROLS);
        }
      ),
      { numRuns: 100 }
    );
  });
});

describe('@AC-13 property: manual_only controls are always INSUFFICIENT', () => {
  const engine = new StatusEngine();

  it('manual_only controls are INSUFFICIENT regardless of injected records', () => {
    fc.assert(
      fc.property(
        fc.constantFrom(...MANUAL_ONLY_IDS),
        fc.array(
          fc.constantFrom(...AUTOMATABLE_EVIDENCE_TYPES).chain((evidenceType) =>
            fc.string({ minLength: 1 }).map((v) => makeRecord(evidenceType, { value: v }))
          ),
          { maxLength: 10 }
        ),
        (controlId, extraRecords) => {
          const result = engine.evaluate(extraRecords);
          const status = result.get(controlId);
          expect(status).toBeDefined();
          expect(status?.status).toBe('INSUFFICIENT');
        }
      ),
      { numRuns: 100 }
    );
  });
});

describe('@AC-13 property: zero records never produces PASS', () => {
  const engine = new StatusEngine();

  it('all controls are INSUFFICIENT with empty evidence', () => {
    const result = engine.evaluate([]);
    for (const [, status] of result) {
      expect(status.status).toBe('INSUFFICIENT');
    }
  });

  it('evaluate result status is always one of PASS/PARTIAL/INSUFFICIENT', () => {
    fc.assert(
      fc.property(
        fc.array(
          fc.constantFrom(...AUTOMATABLE_EVIDENCE_TYPES).chain((evidenceType) =>
            fc.string({ minLength: 1 }).map((v) => makeRecord(evidenceType, { value: v }))
          ),
          { maxLength: 15 }
        ),
        (records) => {
          const result = engine.evaluate(records);
          for (const [, status] of result) {
            expect(['PASS', 'PARTIAL', 'INSUFFICIENT']).toContain(status.status);
          }
        }
      ),
      { numRuns: 100 }
    );
  });
});
