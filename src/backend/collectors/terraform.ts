import { readFileSync, readdirSync, statSync } from 'fs';
import { join } from 'path';
import { createRecord } from '../engine/evidence-store';
import type { Collector, CollectorConfig, CollectorResult } from '../types';

const CONTROL_IDS = ['CC8.1', 'CC5.1', 'CC6.6'];

// Attribute keys known to carry secrets in common Terraform resource types.
// Values for these keys are redacted before being stored in raw_data so that
// evidence.json does not inadvertently capture plaintext secrets from tfstate.
const REDACTED_ATTRIBUTE_KEYS = new Set([
  'password', 'secret', 'secret_string', 'secret_binary',
  'private_key', 'token', 'access_key', 'secret_key',
  'client_secret', 'connection_string', 'master_password',
  'db_password', 'master_db_password', 'auth_token',
  'bearer_token', 'oauth_token', 'api_token', 'client_password',
  'service_account_key',
]);

function redactAttributes(
  attrs: Record<string, unknown>
): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(attrs)) {
    out[k] = REDACTED_ATTRIBUTE_KEYS.has(k) ? '[REDACTED]' : v;
  }
  return out;
}

interface TfStateInstance {
  attributes?: Record<string, unknown>;
}

interface TfStateResource {
  mode?: string;
  type: string;
  name: string;
  instances?: TfStateInstance[];
}

interface TfState {
  resources?: TfStateResource[];
  // outputs key is intentionally not declared — it is skipped per design-spec §6 (Security)
}

/**
 * Parse a single .tfstate file and return evidence records.
 * One record per resource instance. The 'outputs' block is never read.
 */
function parseTfState(filePath: string): ReturnType<typeof createRecord>[] {
  const raw = readFileSync(filePath, 'utf-8');
  const state = JSON.parse(raw) as TfState;
  const records: ReturnType<typeof createRecord>[] = [];
  const now = new Date().toISOString();

  for (const resource of state.resources ?? []) {
    for (const instance of resource.instances ?? []) {
      const rawData: Record<string, unknown> = {
        resource_type: resource.type,
        resource_name: resource.name,
        mode: resource.mode ?? 'managed',
        attributes: redactAttributes(instance.attributes ?? {}),
        state_file: filePath,
      };
      records.push(
        createRecord('terraform', 'terraform-resource', CONTROL_IDS, rawData, now)
      );
    }
  }

  return records;
}

/**
 * Recursively find all *.tfstate files under a directory path.
 */
function findTfStateFiles(dirPath: string): string[] {
  const results: string[] = [];
  for (const entry of readdirSync(dirPath, { withFileTypes: true })) {
    const full = join(dirPath, entry.name);
    if (entry.isDirectory()) {
      results.push(...findTfStateFiles(full));
    } else if (entry.isFile() && entry.name.endsWith('.tfstate')) {
      results.push(full);
    }
  }
  return results;
}

/**
 * Pure file-based Terraform state collector. No network calls.
 * Processes each path in terraform.state_paths — files are parsed directly;
 * directories are recursively scanned for *.tfstate files.
 * Non-existent paths are logged as warnings and skipped (fail-open, ADR-0005).
 */
export class TerraformCollector implements Collector {
  readonly source = 'terraform' as const;
  readonly produces = ['terraform-resource'];

  async collect(config: CollectorConfig): Promise<CollectorResult> {
    const statePaths = config.terraform?.state_paths ?? [];
    const records: ReturnType<typeof createRecord>[] = [];
    let fileCount = 0;

    for (const statePath of statePaths) {
      let stat;
      try {
        stat = statSync(statePath);
      } catch {
        process.stderr.write(
          `[WARN] [terraform] path not found, skipping path=${statePath}\n`
        );
        continue;
      }

      let files: string[];
      if (stat.isDirectory()) {
        files = findTfStateFiles(statePath);
      } else {
        files = [statePath];
      }

      for (const file of files) {
        try {
          const parsed = parseTfState(file);
          records.push(...parsed);
          fileCount++;
        } catch (err) {
          process.stderr.write(
            `[WARN] [terraform] failed to parse file=${file} err=${String(err)}\n`
          );
        }
      }
    }

    process.stderr.write(
      `[INFO] [terraform] collected records=${records.length} files=${fileCount}\n`
    );

    return { records, errors: [] };
  }
}
