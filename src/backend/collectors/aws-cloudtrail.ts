import {
  CloudTrailClient,
  LookupEventsCommand,
  type Event,
} from '@aws-sdk/client-cloudtrail';
import { readFileSync } from 'fs';
import { join } from 'path';
import { createRecord } from '../engine/evidence-store';
import type { Collector, CollectorConfig, CollectorResult, ControlMap } from '../types';

const MAPPING_DIR = join(__dirname, '..', 'mapping');

const TRACKED_EVENTS = [
  'CreateUser',
  'DeleteUser',
  'AttachUserPolicy',
  'DetachUserPolicy',
  'AttachRolePolicy',
  'DetachRolePolicy',
  'CreateRole',
  'DeleteRole',
  'PutBucketPolicy',
  'ConsoleLogin',
];

function loadControlIds(): string[] {
  const controlMap = JSON.parse(
    readFileSync(join(MAPPING_DIR, 'control-map.json'), 'utf-8')
  ) as ControlMap;
  return controlMap['cloudtrail-events'] ?? [];
}

/**
 * CloudTrail collector using LookupEvents with EventName attribute filters.
 * Paginates fully. One evidence record per CloudTrail event.
 */
export class CloudTrailCollector implements Collector {
  readonly source = 'aws-cloudtrail' as const;
  readonly produces = ['cloudtrail-events'];

  async collect(config: CollectorConfig): Promise<CollectorResult> {
    const region = config.aws?.region ?? 'us-east-1';
    const lookbackDays = config.aws?.lookback_days ?? 90;
    const controlIds = loadControlIds();

    const client = new CloudTrailClient({ region });

    // Per-event-name cap prevents OOM on production accounts with high event volume.
    // Default 10,000; override via aws.max_events_per_type in config.
    const maxEventsPerType = (config.aws as { max_events_per_type?: number })?.max_events_per_type ?? 10_000;

    const startTime = Date.now();
    process.stderr.write(
      `[INFO] [aws-cloudtrail] starting collection region=${region} lookback=${lookbackDays}d max_per_type=${maxEventsPerType}\n`
    );

    const startTimeDate = new Date();
    startTimeDate.setDate(startTimeDate.getDate() - lookbackDays);

    const records: ReturnType<typeof createRecord>[] = [];
    const errors: CollectorResult['errors'] = [];

    for (const eventName of TRACKED_EVENTS) {
      let nextToken: string | undefined;
      let eventCount = 0;

      do {
        try {
          const command = new LookupEventsCommand({
            LookupAttributes: [
              { AttributeKey: 'EventName', AttributeValue: eventName },
            ],
            StartTime: startTimeDate,
            EndTime: new Date(),
            MaxResults: 50,
            NextToken: nextToken,
          });

          const response = await client.send(command);

          for (const event of response.Events ?? []) {
            if (eventCount >= maxEventsPerType) {
              process.stderr.write(
                `[WARN] [aws-cloudtrail] event cap reached event=${eventName} cap=${maxEventsPerType} — oldest events omitted\n`
              );
              nextToken = undefined;
              break;
            }
            const rawData = buildRawData(event);
            records.push(
              createRecord(
                'aws-cloudtrail',
                'cloudtrail-events',
                controlIds,
                rawData,
                event.EventTime?.toISOString()
              )
            );
            eventCount++;
          }

          nextToken = eventCount >= maxEventsPerType ? undefined : response.NextToken;
        } catch (err: unknown) {
          errors.push({
            source: 'aws-cloudtrail',
            code: classifyError(err),
            message: `LookupEvents failed for ${eventName}: ${String(err)}`,
            affected_evidence_types: ['cloudtrail-events'],
          });
          nextToken = undefined; // stop pagination for this event name
        }
      } while (nextToken);
    }

    const durationMs = Date.now() - startTime;
    process.stderr.write(
      `[INFO] [aws-cloudtrail] collected records=${records.length} duration_ms=${durationMs}\n`
    );

    return { records, errors };
  }
}

function buildRawData(event: Event): Record<string, unknown> {
  return {
    EventId: event.EventId ?? '',
    EventName: event.EventName ?? '',
    EventTime: event.EventTime?.toISOString() ?? '',
    EventSource: event.EventSource ?? '',
    Username: event.Username ?? '',
    Resources: (event.Resources ?? []).map((r) => ({
      ResourceName: r.ResourceName ?? '',
      ResourceType: r.ResourceType ?? '',
    })),
    CloudTrailEvent: event.CloudTrailEvent ?? '',
  };
}

function classifyError(err: unknown): string {
  if (typeof err === 'object' && err !== null) {
    const name = (err as { name?: string }).name ?? '';
    if (name.includes('AccessDenied') || name.includes('Unauthorized')) return 'AUTH_FAILURE';
    if (name.includes('Network') || name.includes('timeout')) return 'NETWORK_ERROR';
  }
  return 'UNKNOWN_ERROR';
}
