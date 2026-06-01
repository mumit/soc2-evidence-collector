import * as fc from 'fast-check';
import { computeHash, createRecord } from '../../backend/engine/evidence-store';

// Arbitrary for JSON-serializable plain objects (no undefined, no circular refs)
const jsonValue = (): fc.Arbitrary<unknown> =>
  fc.oneof(
    fc.string(),
    fc.integer(),
    fc.double({ noNaN: true, noDefaultInfinity: true }),
    fc.boolean(),
    fc.constant(null)
  );

const jsonObject = fc.dictionary(fc.string({ minLength: 1 }), jsonValue());

describe('@AC-21 property: computeHash determinism', () => {
  it('same input always produces same hash', () => {
    fc.assert(
      fc.property(jsonObject, (data) => {
        const h1 = computeHash(data);
        const h2 = computeHash(data);
        expect(h1).toBe(h2);
      }),
      { numRuns: 200 }
    );
  });

  it('key insertion order does not affect hash (key-order invariance)', () => {
    fc.assert(
      fc.property(
        fc.array(fc.tuple(fc.string({ minLength: 1 }), jsonValue()), { minLength: 2, maxLength: 8 }),
        (pairs) => {
          const obj1 = Object.fromEntries(pairs);
          const reversed = [...pairs].reverse();
          const obj2 = Object.fromEntries(reversed);
          // Only valid when all keys are unique
          const keys1 = Object.keys(obj1);
          const uniqueKeys = new Set(keys1);
          if (uniqueKeys.size < keys1.length) return; // skip duplicate-key cases
          expect(computeHash(obj1)).toBe(computeHash(obj2));
        }
      ),
      { numRuns: 200 }
    );
  });

  it('mutating a value changes the hash (sensitivity)', () => {
    fc.assert(
      fc.property(
        fc.string({ minLength: 1 }),
        fc.string({ minLength: 1 }),
        fc.string({ minLength: 1 }),
        (key, val1, val2) => {
          fc.pre(val1 !== val2);
          const h1 = computeHash({ [key]: val1 });
          const h2 = computeHash({ [key]: val2 });
          expect(h1).not.toBe(h2);
        }
      ),
      { numRuns: 200 }
    );
  });

  it('array element order is significant (not commutative)', () => {
    fc.assert(
      fc.property(
        fc.string({ minLength: 1 }),
        fc.string({ minLength: 1 }),
        (a, b) => {
          fc.pre(a !== b);
          const h1 = computeHash({ arr: [a, b] });
          const h2 = computeHash({ arr: [b, a] });
          expect(h1).not.toBe(h2);
        }
      ),
      { numRuns: 100 }
    );
  });

  it('hash output is always a 64-char lowercase hex string', () => {
    fc.assert(
      fc.property(jsonObject, (data) => {
        const h = computeHash(data);
        expect(h).toMatch(/^[0-9a-f]{64}$/);
      }),
      { numRuns: 200 }
    );
  });
});

describe('@AC-11 property: createRecord field invariants', () => {
  const controlIdsArb = fc.array(
    fc.stringMatching(/^CC[1-9]\.[0-9]+$/),
    { minLength: 1, maxLength: 5 }
  );

  it('evidence_hash is always 64-char hex', () => {
    fc.assert(
      fc.property(jsonObject, controlIdsArb, (rawData, controlIds) => {
        const record = createRecord('github', 'branch-protection', controlIds, rawData);
        expect(record.evidence_hash).toMatch(/^[0-9a-f]{64}$/);
      }),
      { numRuns: 100 }
    );
  });

  it('id is always a valid UUID v4', () => {
    fc.assert(
      fc.property(jsonObject, (rawData) => {
        const record = createRecord('terraform', 'terraform-resource', ['CC8.1'], rawData);
        expect(record.id).toMatch(
          /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/
        );
      }),
      { numRuns: 100 }
    );
  });

  it('collected_at is always a valid ISO-8601 UTC string', () => {
    fc.assert(
      fc.property(jsonObject, (rawData) => {
        const record = createRecord('aws-iam', 'iam-user-list', ['CC6.1'], rawData);
        expect(() => new Date(record.collected_at)).not.toThrow();
        expect(record.collected_at).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/);
      }),
      { numRuns: 100 }
    );
  });

  it('evidence_hash changes when raw_data changes', () => {
    fc.assert(
      fc.property(
        fc.string({ minLength: 1 }),
        fc.string({ minLength: 1 }),
        fc.string({ minLength: 1 }),
        (key, val1, val2) => {
          fc.pre(val1 !== val2);
          const r1 = createRecord('github', 'branch-protection', ['CC6.6'], { [key]: val1 });
          const r2 = createRecord('github', 'branch-protection', ['CC6.6'], { [key]: val2 });
          expect(r1.evidence_hash).not.toBe(r2.evidence_hash);
        }
      ),
      { numRuns: 100 }
    );
  });
});
