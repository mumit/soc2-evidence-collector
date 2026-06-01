#!/usr/bin/env node
import { Command } from 'commander';
import { readFileSync, mkdirSync, writeFileSync } from 'fs';
import { join } from 'path';
import { v4 as uuidv4 } from 'uuid';

import { loadConfig } from './config';
import { EvidenceStore, createRecord } from './engine/evidence-store';
import { StatusEngine } from './engine/status-engine';
import { EvidenceWriter } from './output/evidence-writer';
import { generate as generateReport } from './output/report-writer';
import {
  GitHubCollector,
  CloudTrailCollector,
  IAMCollector,
  ConfigCollector,
  S3Collector,
  TerraformCollector,
} from './collectors/index';
import type {
  Collector,
  CollectorConfig,
  EvidenceFile,
  RunMeta,
  SourceType,
} from './types';

// ---------------------------------------------------------------------------
// Structured logger — all output to stderr per AC-19
// ---------------------------------------------------------------------------
function sanitize(s: string): string {
  return s.replace(/[\r\n\x1b]/g, '?');
}

function log(
  level: 'INFO' | 'WARN' | 'ERROR',
  source: string,
  message: string,
  extras?: Record<string, string | number>
): void {
  const extraStr = extras
    ? ' ' + Object.entries(extras).map(([k, v]) => `${k}=${sanitize(String(v))}`).join(' ')
    : '';
  process.stderr.write(`[${level}] [${sanitize(source)}] ${sanitize(message)}${extraStr}\n`);
}

// ---------------------------------------------------------------------------
// CLI definition
// ---------------------------------------------------------------------------
const program = new Command();

// Read version from package.json — may be undefined if compiled without it
let cliVersion = '0.0.0';
try {
  const pkgPath = join(__dirname, '..', '..', 'package.json');
  const pkg = JSON.parse(readFileSync(pkgPath, 'utf-8')) as { version?: string };
  cliVersion = pkg.version ?? '0.0.0';
} catch {
  // package.json not found during tests or dev — use default
}

program
  .name('soc2-collect')
  .description('Collect SOC 2 Type II evidence from GitHub, AWS, and Terraform')
  .version(cliVersion)
  .option('--config <path>', 'YAML or JSON config file')
  .option('--output <dir>', 'Output directory root (default: ./soc2-output/<date>)')
  .option('--controls <ids>', 'Comma-separated CC control IDs to collect (e.g. CC6.1,CC8.1)')
  .option('--dry-run', 'Validate credentials without writing output files')
  .option('--lookback-days <n>', 'Override lookback days for CloudTrail and GitHub', '90')
  .option('--no-github', 'Skip GitHub collection')
  .option('--no-aws', 'Skip all AWS collection')
  .option('--no-terraform', 'Skip Terraform collection')
  .option('--verbose', 'Enable debug-level stderr logging');

program.action(async (opts: {
  config?: string;
  output?: string;
  controls?: string;
  dryRun?: boolean;
  lookbackDays?: string;
  github?: boolean;
  aws?: boolean;
  terraform?: boolean;
  verbose?: boolean;
}) => {
  const startedAt = new Date().toISOString();
  const runId = uuidv4();

  // ---------------------------------------------------------------------------
  // 1. Load config
  // ---------------------------------------------------------------------------
  let config;
  try {
    config = loadConfig(opts.config);
  } catch (err) {
    log('ERROR', 'cli', `Failed to load config: ${String(err)}`);
    process.exit(2);
  }

  // Apply CLI overrides
  const lookbackDays = parseInt(opts.lookbackDays ?? '90', 10);

  if (config.github) {
    config.github.lookback_days = lookbackDays;
  }
  if (config.aws) {
    config.aws.lookback_days = lookbackDays;
  }

  const dateDir = startedAt.split('T')[0];
  const outputDir = opts.output ?? `./soc2-output/${dateDir}`;

  let controlsFilter: string[] | undefined;
  if (opts.controls) {
    const requested = opts.controls.split(',').map((s) => s.trim()).filter(Boolean);
    const validationEngine = new StatusEngine();
    const knownIds = new Set([...validationEngine.evaluate([]).keys()]);
    const unknown = requested.filter((id) => !knownIds.has(id));
    if (unknown.length > 0) {
      for (const id of unknown) {
        log('WARN', 'cli', `unknown control ID "${id}" — ignored`);
      }
    }
    const valid = requested.filter((id) => knownIds.has(id));
    if (valid.length === 0 && requested.length > 0) {
      log('ERROR', 'cli', 'No valid control IDs specified in --controls. Check spelling against CC1.1–CC9.2.');
      process.exit(2);
    }
    controlsFilter = valid.length > 0 ? valid : undefined;
  }

  // ---------------------------------------------------------------------------
  // 2. Build collector list based on flags and config
  // ---------------------------------------------------------------------------
  const collectors: Collector[] = [];

  if (opts.github !== false && config.github) {
    collectors.push(new GitHubCollector());
  }

  if (opts.aws !== false) {
    collectors.push(new CloudTrailCollector());
    collectors.push(new IAMCollector());
    collectors.push(new ConfigCollector());
    collectors.push(new S3Collector());
  }

  if (opts.terraform !== false && config.terraform) {
    collectors.push(new TerraformCollector());
  }

  const sourcesAttempted: SourceType[] = collectors.map((c) => c.source);
  const sourcesFailed: SourceType[] = [];

  const collectorConfig: CollectorConfig = {
    github: config.github,
    aws: config.aws,
    terraform: config.terraform,
    controls_filter: controlsFilter,
  };

  log('INFO', 'cli', 'starting run', { run_id: runId, collectors: collectors.length });

  // ---------------------------------------------------------------------------
  // 3. Run all collectors concurrently (Promise.allSettled = fail-open)
  // ---------------------------------------------------------------------------
  const store = new EvidenceStore();

  const settled = await Promise.allSettled(
    collectors.map((c) => c.collect(collectorConfig))
  );

  for (let i = 0; i < settled.length; i++) {
    const result = settled[i];
    const collector = collectors[i];

    if (result.status === 'rejected') {
      // Collector threw an exception — synthesise a collection-error record
      const errMsg = String(result.reason);
      log('WARN', collector.source, `collection failed code=EXCEPTION message=${errMsg}`);

      sourcesFailed.push(collector.source);
      store.add(
        createRecord('collection-error', 'collection-error', [], {
          source: collector.source,
          code: 'EXCEPTION',
          message: errMsg,
          affected_evidence_types: collector.produces,
        })
      );
    } else {
      const { records, errors } = result.value;

      // Add successful records
      for (const record of records) {
        store.add(record);
      }

      // Errors returned inside CollectorResult (non-fatal, per ADR-0005)
      for (const err of errors) {
        log('WARN', err.source, `collection failed code=${err.code} message=${err.message}`);

        // Only mark source as failed if there were also no records
        if (records.length === 0) {
          if (!sourcesFailed.includes(err.source)) {
            sourcesFailed.push(err.source);
          }
        }

        store.add(
          createRecord('collection-error', 'collection-error', [], {
            source: err.source,
            code: err.code,
            message: err.message,
            affected_evidence_types: err.affected_evidence_types,
          })
        );
      }
    }
  }

  // ---------------------------------------------------------------------------
  // 4. Apply controls_filter (post-collection filter on records)
  // ---------------------------------------------------------------------------
  let allRecords = store.getAll();
  if (controlsFilter && controlsFilter.length > 0) {
    allRecords = allRecords.filter(
      (r) =>
        r.evidence_type === 'collection-error' ||
        r.control_ids.some((id) => controlsFilter.includes(id))
    );
  }

  // ---------------------------------------------------------------------------
  // 5. Evaluate control statuses
  // ---------------------------------------------------------------------------
  const engine = new StatusEngine();
  let controlStatuses;
  try {
    controlStatuses = engine.evaluate(allRecords);
  } catch (err) {
    log('ERROR', 'engine', `StatusEngine failed: ${String(err)}`);
    process.exit(2);
  }

  // Compute summary counts
  let passCount = 0;
  let partialCount = 0;
  let insufficientCount = 0;

  for (const status of controlStatuses.values()) {
    if (status.status === 'PASS') passCount++;
    else if (status.status === 'PARTIAL') partialCount++;
    else insufficientCount++;
  }

  const controlsEvaluated = controlStatuses.size;

  // Log per-group summary
  const groups = ['CC1', 'CC2', 'CC3', 'CC4', 'CC5', 'CC6', 'CC7', 'CC8', 'CC9'];
  for (const group of groups) {
    const groupStatuses = [...controlStatuses.values()].filter((s) =>
      s.control_id.startsWith(group + '.')
    );
    const gPass = groupStatuses.filter((s) => s.status === 'PASS').length;
    const gPartial = groupStatuses.filter((s) => s.status === 'PARTIAL').length;
    const gInsuff = groupStatuses.filter((s) => s.status === 'INSUFFICIENT').length;
    if (groupStatuses.length > 0) {
      log('INFO', 'engine', `${group}: ${gPass} PASS ${gPartial} PARTIAL ${gInsuff} INSUFFICIENT`);
    }
  }

  // ---------------------------------------------------------------------------
  // 6. Build meta
  // ---------------------------------------------------------------------------
  const finishedAt = new Date().toISOString();

  const meta: RunMeta = {
    run_id: runId,
    started_at: startedAt,
    finished_at: finishedAt,
    cli_version: cliVersion,
    schema_version: '1.0.0',
    controls_evaluated: controlsEvaluated,
    controls_pass: passCount,
    controls_partial: partialCount,
    controls_insufficient: insufficientCount,
    sources_attempted: sourcesAttempted,
    sources_failed: sourcesFailed,
  };

  log('INFO', 'run', 'finished', {
    run_id: runId,
    pass: passCount,
    partial: partialCount,
    insufficient: insufficientCount,
  });

  // ---------------------------------------------------------------------------
  // 7. Dry-run: print summary and exit without writing files
  // ---------------------------------------------------------------------------
  if (opts.dryRun) {
    log('INFO', 'cli', `dry-run complete — ${allRecords.length} records would be written`);
    log('INFO', 'cli', `controls: PASS=${passCount} PARTIAL=${partialCount} INSUFFICIENT=${insufficientCount}`);
    if (partialCount > 0 || insufficientCount > 0) {
      process.exit(1);
    }
    process.exit(0);
  }

  // ---------------------------------------------------------------------------
  // 8. Write outputs
  // ---------------------------------------------------------------------------
  const evidenceFile: EvidenceFile = {
    meta,
    records: allRecords,
  };

  const writer = new EvidenceWriter();
  try {
    writer.write(evidenceFile, outputDir);
  } catch (err) {
    log('ERROR', 'output', `Failed to write evidence.json: ${String(err)}`);
    process.exit(2);
  }

  const reportMarkdown = generateReport(controlStatuses, meta, sourcesFailed);
  try {
    mkdirSync(outputDir, { recursive: true, mode: 0o700 });
    const reportPath = join(outputDir, 'report.md');
    writeFileSync(reportPath, reportMarkdown, 'utf-8');
    log('INFO', 'output', `report.md written to ${reportPath}`);
  } catch (err) {
    log('ERROR', 'output', `Failed to write report.md: ${String(err)}`);
    process.exit(2);
  }

  // ---------------------------------------------------------------------------
  // 9. Exit code per AC-20
  // ---------------------------------------------------------------------------
  if (partialCount > 0 || insufficientCount > 0) {
    process.exit(1);
  }
  process.exit(0);
});

program.parseAsync(process.argv).catch((err: unknown) => {
  process.stderr.write(`[ERROR] [cli] fatal: ${String(err)}\n`);
  process.exit(2);
});
