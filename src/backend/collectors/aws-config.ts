import {
  ConfigServiceClient,
  DescribeComplianceByConfigRuleCommand,
  type ComplianceByConfigRule,
} from '@aws-sdk/client-config-service';
import { readFileSync } from 'fs';
import { join } from 'path';
import { createRecord } from '../engine/evidence-store';
import type { Collector, CollectorConfig, CollectorResult, ControlMap } from '../types';

const MAPPING_DIR = join(__dirname, '..', 'mapping');

function loadControlIds(): string[] {
  const controlMap = JSON.parse(
    readFileSync(join(MAPPING_DIR, 'control-map.json'), 'utf-8')
  ) as ControlMap;
  return controlMap['aws-config-compliance'] ?? [];
}

/**
 * AWS Config collector — retrieves compliance status for all Config rules.
 * Handles ResourceNotFoundException (Config not enabled) as an empty result,
 * not an error (assumption §4 in context.md).
 */
export class ConfigCollector implements Collector {
  readonly source = 'aws-config' as const;
  readonly produces = ['aws-config-compliance'];

  async collect(config: CollectorConfig): Promise<CollectorResult> {
    const region = config.aws?.region ?? 'us-east-1';
    const controlIds = loadControlIds();
    const client = new ConfigServiceClient({ region });

    const startTime = Date.now();
    process.stderr.write(
      `[INFO] [aws-config] starting collection region=${region}\n`
    );

    const records: ReturnType<typeof createRecord>[] = [];

    let nextToken: string | undefined;
    try {
      do {
        const command = new DescribeComplianceByConfigRuleCommand({
          NextToken: nextToken,
        });
        const response = await client.send(command);

        for (const rule of response.ComplianceByConfigRules ?? []) {
          records.push(buildRecord(rule, controlIds));
        }

        nextToken = response.NextToken;
      } while (nextToken);
    } catch (err: unknown) {
      // Config not enabled in this account — surface as a named failure so the
      // report clearly says "AWS Config not enabled" rather than "no evidence".
      if (isConfigNotEnabled(err)) {
        process.stderr.write(
          `[WARN] [aws-config] AWS Config is not enabled in region=${region}.\n` +
          `[WARN] [aws-config] Controls CC4.1, CC4.2, CC5.2, CC6.8, CC7.1, CC7.3 will be INSUFFICIENT.\n` +
          `[WARN] [aws-config] To fix: enable AWS Config at https://console.aws.amazon.com/config/\n`
        );
        return {
          records: [],
          errors: [{
            source: 'aws-config',
            code: 'CONFIG_NOT_ENABLED',
            message: 'AWS Config is not enabled in this region. Enable Config to collect compliance evidence for CC4.x, CC5.2, CC6.8, CC7.x controls.',
            affected_evidence_types: ['aws-config-compliance'],
          }],
        };
      }

      const durationMs = Date.now() - startTime;
      process.stderr.write(
        `[WARN] [aws-config] collection failed duration_ms=${durationMs} err=${String(err)}\n`
      );

      return {
        records: [],
        errors: [
          {
            source: 'aws-config',
            code: classifyError(err),
            message: `DescribeComplianceByConfigRule failed: ${String(err)}`,
            affected_evidence_types: ['aws-config-compliance'],
          },
        ],
      };
    }

    const durationMs = Date.now() - startTime;
    process.stderr.write(
      `[INFO] [aws-config] collected records=${records.length} duration_ms=${durationMs}\n`
    );

    return { records, errors: [] };
  }
}

function buildRecord(
  rule: ComplianceByConfigRule,
  controlIds: string[]
): ReturnType<typeof createRecord> {
  const complianceType =
    rule.Compliance?.ComplianceType ?? 'NOT_APPLICABLE';

  return createRecord(
    'aws-config',
    'aws-config-compliance',
    controlIds,
    {
      ConfigRuleName: rule.ConfigRuleName ?? '',
      ComplianceType: complianceType,
    }
  );
}

function isConfigNotEnabled(err: unknown): boolean {
  if (typeof err === 'object' && err !== null) {
    const name = (err as { name?: string }).name ?? '';
    // ResourceNotFoundException is thrown when Config is not enabled
    return name === 'ResourceNotFoundException' || name === 'NoSuchConfigRuleException';
  }
  return false;
}

function classifyError(err: unknown): string {
  if (typeof err === 'object' && err !== null) {
    const name = (err as { name?: string }).name ?? '';
    if (name.includes('AccessDenied') || name.includes('Unauthorized')) return 'AUTH_FAILURE';
    if (name.includes('Network') || name.includes('timeout')) return 'NETWORK_ERROR';
  }
  return 'UNKNOWN_ERROR';
}
