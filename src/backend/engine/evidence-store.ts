import { createHash } from 'crypto';
import { v4 as uuidv4 } from 'uuid';
import type { EvidenceRecord, SourceType } from '../types';

function sortKeys(obj: unknown): unknown {
  if (Array.isArray(obj)) return obj.map(sortKeys);
  if (obj !== null && typeof obj === 'object') {
    return Object.keys(obj as object)
      .sort()
      .reduce((acc, key) => {
        (acc as Record<string, unknown>)[key] = sortKeys((obj as Record<string, unknown>)[key]);
        return acc;
      }, {} as Record<string, unknown>);
  }
  return obj;
}

/**
 * Compute a deterministic SHA-256 hex hash of raw_data.
 * Object keys are recursively sorted; array order is preserved.
 * Per design-spec §3.1 hashing contract and AC-21.
 */
export function computeHash(rawData: Record<string, unknown>): string {
  const sorted = sortKeys(rawData);
  return createHash('sha256').update(JSON.stringify(sorted)).digest('hex');
}

/**
 * Create a single EvidenceRecord with a fresh UUID and computed hash.
 */
export function createRecord(
  source: SourceType,
  evidenceType: string,
  controlIds: string[],
  rawData: Record<string, unknown>,
  timestamp?: string
): EvidenceRecord {
  const now = new Date().toISOString();
  return {
    id: uuidv4(),
    source,
    timestamp: timestamp ?? now,
    collected_at: now,
    control_ids: controlIds,
    evidence_type: evidenceType,
    evidence_hash: computeHash(rawData),
    raw_data: rawData,
  };
}

/**
 * In-memory append-only store for EvidenceRecord objects.
 * A new instance is constructed per CLI run (stateless).
 */
export class EvidenceStore {
  private records: EvidenceRecord[] = [];

  add(record: EvidenceRecord): void {
    this.records.push(record);
  }

  getAll(): EvidenceRecord[] {
    return [...this.records];
  }

  count(): number {
    return this.records.length;
  }
}
