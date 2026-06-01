/**
 * Unit tests for src/backend/engine/evidence-store.ts
 *
 * AC-11: Evidence record structure and field contracts
 * AC-21: Deterministic hashing across identical inputs
 */

import { createRecord, computeHash, EvidenceStore } from '../../../backend/engine/evidence-store';
import { EvidenceRecord } from '../../../backend/types';

// UUID v4 pattern: 8-4-4-4-12 hex with version digit = 4, variant bits = 8|9|a|b
const UUID_V4_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
// SHA-256 hex: exactly 64 lowercase hex characters
const SHA256_HEX_RE = /^[0-9a-f]{64}$/;
// ISO-8601 UTC
const ISO8601_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?Z$/;

describe('@AC-11 createRecord — required field presence', () => {
  let record: EvidenceRecord;

  beforeAll(() => {
    record = createRecord(
      'terraform',
      'terraform-resource',
      ['CC8.1', 'CC5.1'],
      { resource_type: 'aws_instance', resource_name: 'web' }
    );
  });

  test('record has an id field', () => {
    expect(record).toHaveProperty('id');
  });

  test('record has a source field', () => {
    expect(record).toHaveProperty('source');
  });

  test('record has a timestamp field', () => {
    expect(record).toHaveProperty('timestamp');
  });

  test('record has a collected_at field', () => {
    expect(record).toHaveProperty('collected_at');
  });

  test('record has a control_ids field', () => {
    expect(record).toHaveProperty('control_ids');
  });

  test('record has an evidence_type field', () => {
    expect(record).toHaveProperty('evidence_type');
  });

  test('record has an evidence_hash field', () => {
    expect(record).toHaveProperty('evidence_hash');
  });

  test('record has a raw_data field', () => {
    expect(record).toHaveProperty('raw_data');
  });

  test('record has exactly the eight required fields and no extras', () => {
    const keys = Object.keys(record).sort();
    expect(keys).toEqual([
      'collected_at',
      'control_ids',
      'evidence_hash',
      'evidence_type',
      'id',
      'raw_data',
      'source',
      'timestamp',
    ]);
  });

  test('source matches the value passed in', () => {
    expect(record.source).toBe('terraform');
  });

  test('evidence_type matches the value passed in', () => {
    expect(record.evidence_type).toBe('terraform-resource');
  });

  test('control_ids matches the array passed in', () => {
    expect(record.control_ids).toEqual(['CC8.1', 'CC5.1']);
  });

  test('raw_data matches the object passed in', () => {
    expect(record.raw_data).toEqual({ resource_type: 'aws_instance', resource_name: 'web' });
  });
});

describe('@AC-11 createRecord — id is a valid UUID v4', () => {
  test('id matches UUID v4 format', () => {
    const record = createRecord('github', 'branch-protection', ['CC8.1'], { repo: 'acme/web' });
    expect(record.id).toMatch(UUID_V4_RE);
  });

  test('consecutive calls produce different UUIDs', () => {
    const r1 = createRecord('github', 'branch-protection', ['CC8.1'], { repo: 'a' });
    const r2 = createRecord('github', 'branch-protection', ['CC8.1'], { repo: 'a' });
    expect(r1.id).not.toBe(r2.id);
  });
});

describe('@AC-11 createRecord — evidence_hash is a 64-char lowercase hex string', () => {
  test('evidence_hash is exactly 64 characters', () => {
    const record = createRecord('aws-iam', 'iam-user-list', ['CC6.1'], { user: 'alice' });
    expect(record.evidence_hash).toHaveLength(64);
  });

  test('evidence_hash contains only lowercase hex characters', () => {
    const record = createRecord('aws-iam', 'iam-user-list', ['CC6.1'], { user: 'alice' });
    expect(record.evidence_hash).toMatch(SHA256_HEX_RE);
  });
});

describe('@AC-11 createRecord — collected_at is a valid ISO-8601 UTC string', () => {
  test('collected_at matches ISO-8601 UTC format', () => {
    const record = createRecord('aws-s3', 's3-public-access-block', ['CC6.5'], { bucket: 'my-bucket' });
    expect(record.collected_at).toMatch(ISO8601_RE);
  });

  test('timestamp defaults to a valid ISO-8601 UTC string when not provided', () => {
    const record = createRecord('aws-config', 'aws-config-compliance', ['CC4.1'], {});
    expect(record.timestamp).toMatch(ISO8601_RE);
  });

  test('timestamp uses the provided value when given', () => {
    const ts = '2026-01-15T10:30:00.000Z';
    const record = createRecord('aws-cloudtrail', 'cloudtrail-events', ['CC6.2'], {}, ts);
    expect(record.timestamp).toBe(ts);
  });
});

describe('@AC-21 createRecord — deterministic hashing', () => {
  const rawData = { user: 'alice', mfa_enabled: true, policy: 'AdministratorAccess' };

  test('identical raw_data produces the same evidence_hash', () => {
    const r1 = createRecord('aws-iam', 'iam-mfa-status', ['CC6.1'], rawData);
    const r2 = createRecord('aws-iam', 'iam-mfa-status', ['CC6.1'], rawData);
    expect(r1.evidence_hash).toBe(r2.evidence_hash);
  });

  test('changing one field in raw_data changes the evidence_hash', () => {
    const r1 = createRecord('aws-iam', 'iam-mfa-status', ['CC6.1'], { ...rawData });
    const r2 = createRecord('aws-iam', 'iam-mfa-status', ['CC6.1'], { ...rawData, mfa_enabled: false });
    expect(r1.evidence_hash).not.toBe(r2.evidence_hash);
  });

  test('key insertion order in raw_data does not affect the evidence_hash', () => {
    // Same keys, different insertion order
    const data1 = { b: 2, a: 1, c: 3 };
    const data2 = { c: 3, b: 2, a: 1 };
    const r1 = createRecord('aws-iam', 'iam-user-list', ['CC6.1'], data1);
    const r2 = createRecord('aws-iam', 'iam-user-list', ['CC6.1'], data2);
    expect(r1.evidence_hash).toBe(r2.evidence_hash);
  });

  test('nested object key order does not affect the evidence_hash', () => {
    const data1 = { outer: { z: 26, a: 1 } };
    const data2 = { outer: { a: 1, z: 26 } };
    expect(computeHash(data1)).toBe(computeHash(data2));
  });

  test('array element order DOES affect the evidence_hash (arrays are order-sensitive)', () => {
    const data1 = { items: [1, 2, 3] };
    const data2 = { items: [3, 2, 1] };
    expect(computeHash(data1)).not.toBe(computeHash(data2));
  });
});

describe('EvidenceStore', () => {
  test('starts empty', () => {
    const store = new EvidenceStore();
    expect(store.getAll()).toHaveLength(0);
  });

  test('add() inserts a record retrievable by getAll()', () => {
    const store = new EvidenceStore();
    const record = createRecord('github', 'branch-protection', ['CC8.1'], { repo: 'acme/web' });
    store.add(record);
    expect(store.getAll()).toHaveLength(1);
    expect(store.getAll()[0]).toBe(record);
  });

  test('add() preserves insertion order', () => {
    const store = new EvidenceStore();
    const r1 = createRecord('github', 'branch-protection', ['CC8.1'], { repo: 'a' });
    const r2 = createRecord('aws-iam', 'iam-user-list', ['CC6.1'], { user: 'bob' });
    store.add(r1);
    store.add(r2);
    const all = store.getAll();
    expect(all[0]).toBe(r1);
    expect(all[1]).toBe(r2);
  });

  test('getAll() returns an array (not mutating the internal store)', () => {
    const store = new EvidenceStore();
    const record = createRecord('terraform', 'terraform-resource', ['CC8.1'], {});
    store.add(record);
    // Mutating the returned array must not affect the store
    const result = store.getAll();
    result.push(createRecord('github', 'github-org-members', ['CC6.1'], {}));
    expect(store.getAll()).toHaveLength(1);
  });
});
