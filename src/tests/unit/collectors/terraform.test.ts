/**
 * Unit tests for src/backend/collectors/terraform.ts
 *
 * Uses real fixture .tfstate files — no mocks. The Terraform collector is a
 * pure file parser with no network dependency.
 *
 * AC-9:  Parses a single .tfstate file correctly
 * AC-10: Recursively processes a directory containing multiple .tfstate files
 * AC-11: All returned records have required EvidenceRecord fields
 */

import * as path from 'path';
import { TerraformCollector } from '../../../backend/collectors/terraform';
import { EvidenceRecord } from '../../../backend/types';

const FIXTURES_DIR = path.resolve(__dirname, '../../fixtures/terraform');
const MAIN_TFSTATE = path.join(FIXTURES_DIR, 'main.tfstate');
const VPC_TFSTATE = path.join(FIXTURES_DIR, 'modules', 'vpc.tfstate');

const UUID_V4_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const SHA256_HEX_RE = /^[0-9a-f]{64}$/;
const ISO8601_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?Z$/;

// ─── @AC-9 Single .tfstate file parsing ──────────────────────────────────────

describe('@AC-9 TerraformCollector — single .tfstate file', () => {
  let records: EvidenceRecord[];

  beforeAll(async () => {
    const collector = new TerraformCollector();
    const result = await collector.collect({
      terraform: { state_paths: [MAIN_TFSTATE] },
    });
    records = result.records;
  });

  test('returns at least one record from main.tfstate', () => {
    expect(records.length).toBeGreaterThanOrEqual(1);
  });

  test('evidence_type is "terraform-resource" on all records', () => {
    for (const r of records) {
      expect(r.evidence_type).toBe('terraform-resource');
    }
  });

  test('source is "terraform" on all records', () => {
    for (const r of records) {
      expect(r.source).toBe('terraform');
    }
  });

  test('raw_data includes resource_type', () => {
    for (const r of records) {
      expect(r.raw_data).toHaveProperty('resource_type');
    }
  });

  test('raw_data includes resource_name', () => {
    for (const r of records) {
      expect(r.raw_data).toHaveProperty('resource_name');
    }
  });

  test('raw_data includes attributes', () => {
    for (const r of records) {
      expect(r.raw_data).toHaveProperty('attributes');
    }
  });

  test('raw_data includes state_file pointing to the source file', () => {
    for (const r of records) {
      expect(r.raw_data).toHaveProperty('state_file');
      expect(r.raw_data.state_file).toBe(MAIN_TFSTATE);
    }
  });

  test('raw_data does NOT include an "outputs" key', () => {
    // Per design-spec §6 (Security): outputs blocks are skipped as they may contain secrets
    for (const r of records) {
      expect(r.raw_data).not.toHaveProperty('outputs');
    }
  });

  test('the aws_instance resource from main.tfstate is parsed correctly', () => {
    const instanceRecord = records.find(
      (r) => r.raw_data.resource_type === 'aws_instance'
    );
    expect(instanceRecord).toBeDefined();
    expect(instanceRecord?.raw_data.resource_name).toBe('web');
    const attrs = instanceRecord?.raw_data.attributes as Record<string, unknown>;
    expect(attrs).toHaveProperty('instance_type', 't3.micro');
  });

  test('collect() returns no errors for a valid state file', async () => {
    const collector = new TerraformCollector();
    const result = await collector.collect({ terraform: { state_paths: [MAIN_TFSTATE] } });
    expect(result.errors).toHaveLength(0);
  });
});

// ─── @AC-9 outputs key is absent across all records ──────────────────────────

describe('@AC-9 TerraformCollector — outputs block is always excluded from raw_data', () => {
  test('no record from a file that contains outputs has an outputs key in raw_data', async () => {
    // main.tfstate has an outputs block with instance_ip — confirm it is not included
    const collector = new TerraformCollector();
    const result = await collector.collect({ terraform: { state_paths: [MAIN_TFSTATE] } });
    for (const r of result.records) {
      expect(Object.keys(r.raw_data)).not.toContain('outputs');
    }
  });
});

// ─── @AC-10 Directory with multiple .tfstate files ───────────────────────────

describe('@AC-10 TerraformCollector — directory with nested .tfstate files', () => {
  let records: EvidenceRecord[];

  beforeAll(async () => {
    // Pass the fixture root directory; it contains main.tfstate and modules/vpc.tfstate
    const collector = new TerraformCollector();
    const result = await collector.collect({
      terraform: { state_paths: [FIXTURES_DIR] },
    });
    records = result.records;
  });

  test('returns records from both .tfstate files', () => {
    expect(records.length).toBeGreaterThanOrEqual(2);
  });

  test('contains a record from main.tfstate (aws_instance)', () => {
    const found = records.some(
      (r) =>
        r.raw_data.resource_type === 'aws_instance' &&
        r.raw_data.state_file === MAIN_TFSTATE
    );
    expect(found).toBe(true);
  });

  test('contains a record from modules/vpc.tfstate (aws_vpc)', () => {
    const found = records.some(
      (r) =>
        r.raw_data.resource_type === 'aws_vpc' &&
        r.raw_data.state_file === VPC_TFSTATE
    );
    expect(found).toBe(true);
  });

  test('each record carries a state_file key identifying its source file', () => {
    for (const r of records) {
      expect(r.raw_data).toHaveProperty('state_file');
      expect(typeof r.raw_data.state_file).toBe('string');
    }
  });
});

// ─── @AC-11 All returned records have required EvidenceRecord fields ──────────

describe('@AC-11 TerraformCollector — required EvidenceRecord fields on all records', () => {
  let records: EvidenceRecord[];

  beforeAll(async () => {
    const collector = new TerraformCollector();
    const result = await collector.collect({ terraform: { state_paths: [MAIN_TFSTATE] } });
    records = result.records;
  });

  test('every record has an id field', () => {
    for (const r of records) {
      expect(r).toHaveProperty('id');
    }
  });

  test('every record id is a valid UUID v4', () => {
    for (const r of records) {
      expect(r.id).toMatch(UUID_V4_RE);
    }
  });

  test('every record has a timestamp field', () => {
    for (const r of records) {
      expect(r).toHaveProperty('timestamp');
    }
  });

  test('every record timestamp is ISO-8601 UTC', () => {
    for (const r of records) {
      expect(r.timestamp).toMatch(ISO8601_RE);
    }
  });

  test('every record has a collected_at field that is ISO-8601 UTC', () => {
    for (const r of records) {
      expect(r.collected_at).toMatch(ISO8601_RE);
    }
  });

  test('every record has a non-empty control_ids array', () => {
    for (const r of records) {
      expect(Array.isArray(r.control_ids)).toBe(true);
      expect(r.control_ids.length).toBeGreaterThan(0);
    }
  });

  test('every record evidence_hash is a 64-char lowercase hex string', () => {
    for (const r of records) {
      expect(r.evidence_hash).toMatch(SHA256_HEX_RE);
    }
  });

  test('every record raw_data is a non-null object', () => {
    for (const r of records) {
      expect(typeof r.raw_data).toBe('object');
      expect(r.raw_data).not.toBeNull();
    }
  });
});

// ─── TerraformCollector class metadata ───────────────────────────────────────

describe('TerraformCollector class contract', () => {
  test('source property is "terraform"', () => {
    const collector = new TerraformCollector();
    expect(collector.source).toBe('terraform');
  });

  test('produces property includes "terraform-resource"', () => {
    const collector = new TerraformCollector();
    expect(collector.produces).toContain('terraform-resource');
  });
});
