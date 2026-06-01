import {
  S3Client,
  ListBucketsCommand,
  GetBucketPolicyStatusCommand,
  GetPublicAccessBlockCommand,
} from '@aws-sdk/client-s3';
import { readFileSync } from 'fs';
import { join } from 'path';
import { createRecord } from '../engine/evidence-store';
import type { Collector, CollectorConfig, CollectorResult, ControlMap } from '../types';

const MAPPING_DIR = join(__dirname, '..', 'mapping');

function loadControlMap(): ControlMap {
  return JSON.parse(
    readFileSync(join(MAPPING_DIR, 'control-map.json'), 'utf-8')
  ) as ControlMap;
}

/**
 * S3 collector — per-bucket policy status and public access block settings.
 * NoSuchBucketPolicy is treated as evidence of "no policy configured" (not an error).
 */
export class S3Collector implements Collector {
  readonly source = 'aws-s3' as const;
  readonly produces = ['s3-bucket-policy', 's3-public-access-block'];

  async collect(config: CollectorConfig): Promise<CollectorResult> {
    const region = config.aws?.region ?? 'us-east-1';
    const controlMap = loadControlMap();
    const client = new S3Client({ region });

    const startTime = Date.now();
    process.stderr.write(`[INFO] [aws-s3] starting collection region=${region}\n`);

    const records: ReturnType<typeof createRecord>[] = [];
    const errors: CollectorResult['errors'] = [];

    // List all buckets
    let buckets: Array<{ Name?: string }> = [];
    try {
      const { Buckets } = await client.send(new ListBucketsCommand({}));
      buckets = Buckets ?? [];
    } catch (err) {
      return {
        records: [],
        errors: [
          {
            source: 'aws-s3',
            code: classifyError(err),
            message: `ListBuckets failed: ${String(err)}`,
            affected_evidence_types: this.produces,
          },
        ],
      };
    }

    for (const bucket of buckets) {
      const bucketName = bucket.Name ?? '';

      // Bucket policy status
      try {
        const { PolicyStatus } = await client.send(
          new GetBucketPolicyStatusCommand({ Bucket: bucketName })
        );

        records.push(
          createRecord(
            'aws-s3',
            's3-bucket-policy',
            controlMap['s3-bucket-policy'] ?? [],
            {
              BucketName: bucketName,
              IsPublic: PolicyStatus?.IsPublic ?? false,
              policy: 'present',
            }
          )
        );
      } catch (err: unknown) {
        if (isNoSuchBucketPolicy(err)) {
          // No policy configured — record this as evidence (not an error)
          records.push(
            createRecord(
              'aws-s3',
              's3-bucket-policy',
              controlMap['s3-bucket-policy'] ?? [],
              {
                BucketName: bucketName,
                IsPublic: false,
                policy: null,
              }
            )
          );
        } else if (!isNoSuchBucket(err)) {
          errors.push({
            source: 'aws-s3',
            code: classifyError(err),
            message: `GetBucketPolicyStatus failed for ${bucketName}: ${String(err)}`,
            affected_evidence_types: ['s3-bucket-policy'],
          });
        }
      }

      // Public access block
      try {
        const { PublicAccessBlockConfiguration: pab } = await client.send(
          new GetPublicAccessBlockCommand({ Bucket: bucketName })
        );

        records.push(
          createRecord(
            'aws-s3',
            's3-public-access-block',
            controlMap['s3-public-access-block'] ?? [],
            {
              BucketName: bucketName,
              BlockPublicAcls: pab?.BlockPublicAcls ?? false,
              BlockPublicPolicy: pab?.BlockPublicPolicy ?? false,
              IgnorePublicAcls: pab?.IgnorePublicAcls ?? false,
              RestrictPublicBuckets: pab?.RestrictPublicBuckets ?? false,
            }
          )
        );
      } catch (err: unknown) {
        if (isNoSuchPublicAccessBlock(err) || isNoSuchBucket(err)) {
          // No public access block configured — all settings default to false (permissive)
          records.push(
            createRecord(
              'aws-s3',
              's3-public-access-block',
              controlMap['s3-public-access-block'] ?? [],
              {
                BucketName: bucketName,
                BlockPublicAcls: false,
                BlockPublicPolicy: false,
                IgnorePublicAcls: false,
                RestrictPublicBuckets: false,
              }
            )
          );
        } else {
          errors.push({
            source: 'aws-s3',
            code: classifyError(err),
            message: `GetPublicAccessBlock failed for ${bucketName}: ${String(err)}`,
            affected_evidence_types: ['s3-public-access-block'],
          });
        }
      }
    }

    const durationMs = Date.now() - startTime;
    process.stderr.write(
      `[INFO] [aws-s3] collected records=${records.length} buckets=${buckets.length} duration_ms=${durationMs}\n`
    );

    return { records, errors };
  }
}

function isNoSuchBucketPolicy(err: unknown): boolean {
  const name = errorName(err);
  return name === 'NoSuchBucketPolicy';
}

function isNoSuchPublicAccessBlock(err: unknown): boolean {
  const name = errorName(err);
  return name === 'NoSuchPublicAccessBlockConfiguration';
}

function isNoSuchBucket(err: unknown): boolean {
  const name = errorName(err);
  return name === 'NoSuchBucket';
}

function errorName(err: unknown): string {
  if (typeof err === 'object' && err !== null) {
    return (err as { name?: string }).name ?? '';
  }
  return '';
}

function classifyError(err: unknown): string {
  const name = errorName(err);
  if (name.includes('AccessDenied') || name.includes('Unauthorized')) return 'AUTH_FAILURE';
  if (name.includes('Network') || name.includes('timeout')) return 'NETWORK_ERROR';
  return 'UNKNOWN_ERROR';
}
