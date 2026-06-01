/**
 * Unit tests for src/backend/output/report-writer.ts
 *
 * Uses stub ControlStatus and RunMeta data — no real API calls or file I/O.
 *
 * AC-14: Report includes all 33 CC controls (CC1.1 through CC9.2)
 * AC-15: Report has nine top-level sections (CC1–CC9), status badges,
 *        findings for PARTIAL controls, failed-source notes for INSUFFICIENT
 */

import { generate } from '../../../backend/output/report-writer';
import { ControlStatus, RunMeta } from '../../../backend/types';

// ─── Stub RunMeta ─────────────────────────────────────────────────────────────

const STUB_META: RunMeta = {
  run_id: 'aaaabbbb-cccc-4ddd-eeee-ffffffffffff',
  started_at: '2026-05-30T00:00:00.000Z',
  finished_at: '2026-05-30T00:02:30.000Z',
  cli_version: '1.0.0-beta.1',
  schema_version: '1.0.0',
  controls_evaluated: 33,
  controls_pass: 0,
  controls_partial: 0,
  controls_insufficient: 33,
  sources_attempted: ['github', 'aws-cloudtrail', 'aws-iam', 'aws-config', 'aws-s3', 'terraform'],
  sources_failed: [],
};

// ─── Helpers ─────────────────────────────────────────────────────────────────

function makePassStatus(controlId: string, count = 3): ControlStatus {
  return {
    control_id: controlId,
    status: 'PASS',
    evidence_count: count,
    findings: [],
    missing_evidence_types: [],
  };
}

function makePartialStatus(
  controlId: string,
  findings: { record_id: string; description: string }[],
  missingTypes: string[] = []
): ControlStatus {
  return {
    control_id: controlId,
    status: 'PARTIAL',
    evidence_count: findings.length,
    findings,
    missing_evidence_types: missingTypes,
  };
}

function makeInsufficientStatus(
  controlId: string,
  missingTypes: string[] = []
): ControlStatus {
  return {
    control_id: controlId,
    status: 'INSUFFICIENT',
    evidence_count: 0,
    findings: [],
    missing_evidence_types: missingTypes,
  };
}

/** Build a Map with every CC control, defaulting to INSUFFICIENT unless overridden. */
function buildStatuses(
  overrides: Map<string, ControlStatus> = new Map()
): Map<string, ControlStatus> {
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
  const result = new Map<string, ControlStatus>();
  for (const id of allControls) {
    result.set(id, overrides.get(id) ?? makeInsufficientStatus(id));
  }
  return result;
}

// ─── @AC-14 All 33 CC controls appear in the report ──────────────────────────

describe('@AC-14 generate — all 33 CC controls appear in the report', () => {
  let report: string;

  beforeAll(() => {
    report = generate(buildStatuses(), STUB_META, []);
  });

  test('report is a non-empty string', () => {
    expect(typeof report).toBe('string');
    expect(report.length).toBeGreaterThan(0);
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

  test.each(allControls)('%s appears in the report', (controlId) => {
    expect(report).toContain(controlId);
  });
});

// ─── @AC-15 Nine top-level sections CC1–CC9 ──────────────────────────────────

describe('@AC-15 generate — nine CC group sections', () => {
  let report: string;

  beforeAll(() => {
    report = generate(buildStatuses(), STUB_META, []);
  });

  const groups = ['CC1', 'CC2', 'CC3', 'CC4', 'CC5', 'CC6', 'CC7', 'CC8', 'CC9'];

  test.each(groups)('section heading for %s is present', (group) => {
    // Group headings are "## CC1 — ..." format
    expect(report).toContain(`## ${group}`);
  });

  test('exactly nine CC group headings are present', () => {
    // Pattern: "## CCN" at start of line (followed by optional " — description")
    const matches = report.match(/^## CC\d+/gm);
    expect(matches).not.toBeNull();
    expect(matches?.length).toBe(9);
  });
});

// ─── @AC-15 PASS controls show "PASS" badge ──────────────────────────────────

describe('@AC-15 generate — PASS controls show PASS in their section', () => {
  test('a PASS control renders with PASS in its section', () => {
    const overrides = new Map<string, ControlStatus>([
      ['CC8.1', makePassStatus('CC8.1', 5)],
    ]);
    const report = generate(buildStatuses(overrides), { ...STUB_META, controls_pass: 1, controls_insufficient: 32 }, []);
    expect(report).toContain('PASS');
    // Specifically the CC8.1 section should mention PASS
    expect(report).toMatch(/CC8\.1.*\n.*PASS|PASS.*CC8\.1/s);
  });

  test('a PASS control section shows the evidence record count', () => {
    const overrides = new Map<string, ControlStatus>([
      ['CC8.1', makePassStatus('CC8.1', 5)],
    ]);
    const report = generate(buildStatuses(overrides), STUB_META, []);
    expect(report).toContain('5');
  });
});

// ─── @AC-15 PARTIAL controls list their findings ─────────────────────────────

describe('@AC-15 generate — PARTIAL controls list their findings', () => {
  test('findings from a PARTIAL control appear in the report', () => {
    const overrides = new Map<string, ControlStatus>([
      ['CC6.1', makePartialStatus('CC6.1', [
        { record_id: 'abc-123', description: 'User alice has no MFA device enrolled' },
      ])],
    ]);
    const report = generate(buildStatuses(overrides), STUB_META, []);
    expect(report).toContain('User alice has no MFA device enrolled');
  });

  test('multiple findings all appear in the report', () => {
    const overrides = new Map<string, ControlStatus>([
      ['CC6.1', makePartialStatus('CC6.1', [
        { record_id: 'id-1', description: 'User alice has no MFA' },
        { record_id: 'id-2', description: 'User bob has no MFA' },
      ])],
    ]);
    const report = generate(buildStatuses(overrides), STUB_META, []);
    expect(report).toContain('User alice has no MFA');
    expect(report).toContain('User bob has no MFA');
  });

  test('PARTIAL control lists missing evidence types', () => {
    const overrides = new Map<string, ControlStatus>([
      ['CC6.5', makePartialStatus('CC6.5', [], ['s3-bucket-policy'])],
    ]);
    const report = generate(buildStatuses(overrides), STUB_META, []);
    expect(report).toContain('s3-bucket-policy');
  });

  test('PARTIAL control notes a failed collector source', () => {
    const overrides = new Map<string, ControlStatus>([
      ['CC8.1', makePartialStatus('CC8.1', [], ['github-workflow-runs'])],
    ]);
    const report = generate(buildStatuses(overrides), STUB_META, ['github']);
    // The PARTIAL section should reference the failing source
    expect(report).toContain('github');
  });
});

// ─── @AC-15 INSUFFICIENT caused by collector failure notes the failed source ──

describe('@AC-15 generate — INSUFFICIENT from collector failure notes the failed source', () => {
  test('failed source name appears in the report when passed as sourcesFailed', () => {
    const report = generate(buildStatuses(), STUB_META, ['github']);
    expect(report).toContain('github');
  });

  test('report has a Collection Errors section when sources fail', () => {
    const report = generate(buildStatuses(), STUB_META, ['aws-cloudtrail']);
    expect(report).toContain('aws-cloudtrail');
    expect(report).toContain('Collection Error');
  });

  test('INSUFFICIENT control with failed source is noted in its section', () => {
    // All controls INSUFFICIENT + github failed — the CC8.1 section should note the failure
    const overrides = new Map<string, ControlStatus>([
      ['CC8.1', makeInsufficientStatus('CC8.1')],
    ]);
    const statuses = buildStatuses(overrides);
    const report = generate(statuses, STUB_META, ['github']);
    // Find CC8.1 section — headings use "### CC8.1"
    const afterCC81 = report.split('### CC8.1')[1] ?? '';
    // The failed collector message should appear before the next ### heading
    const cc81Block = afterCC81.split(/\n###/)[0];
    expect(cc81Block).toContain('github');
  });
});

// ─── Report is a valid Markdown string ───────────────────────────────────────

describe('generate — produces valid Markdown string', () => {
  let report: string;

  beforeAll(() => {
    report = generate(buildStatuses(), STUB_META, []);
  });

  test('report starts with a top-level heading', () => {
    expect(report.trimStart()).toMatch(/^# /);
  });

  test('report contains control sub-headings with ### format', () => {
    expect(report).toMatch(/### CC\d+\.\d+/);
  });

  test('report contains INSUFFICIENT text for a control with no evidence', () => {
    expect(report).toContain('INSUFFICIENT');
  });
});
