import {
  IAMClient,
  ListUsersCommand,
  ListMFADevicesCommand,
  ListAccessKeysCommand,
  GetAccessKeyLastUsedCommand,
  GetAccountPasswordPolicyCommand,
  ListRolesCommand,
  ListAttachedRolePoliciesCommand,
} from '@aws-sdk/client-iam';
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
 * IAM collector — users (with MFA devices and access keys), password policy,
 * roles with attached policies, and derived mfa-status and access-key-age records.
 */
export class IAMCollector implements Collector {
  readonly source = 'aws-iam' as const;
  readonly produces = [
    'iam-user-list',
    'iam-mfa-status',
    'iam-access-key-age',
    'iam-password-policy',
    'iam-role-policies',
  ];

  async collect(config: CollectorConfig): Promise<CollectorResult> {
    const region = config.aws?.region ?? 'us-east-1';
    const controlMap = loadControlMap();
    const client = new IAMClient({ region });

    const startTime = Date.now();
    process.stderr.write(`[INFO] [aws-iam] starting collection region=${region}\n`);

    const records: ReturnType<typeof createRecord>[] = [];
    const errors: CollectorResult['errors'] = [];
    const now = new Date();

    // 1. Users + MFA devices + access keys
    try {
      const users = await paginateIAM(
        (marker) =>
          client.send(new ListUsersCommand({ Marker: marker, MaxItems: 100 })),
        (r) => r.Users ?? [],
        (r) => r.Marker
      );

      for (const user of users) {
        const userName = user.UserName ?? '';

        // MFA devices
        let mfaDevices: Array<Record<string, unknown>> = [];
        try {
          const mfaResult = await paginateIAM(
            (marker) =>
              client.send(
                new ListMFADevicesCommand({ UserName: userName, Marker: marker })
              ),
            (r) => r.MFADevices ?? [],
            (r) => r.Marker
          );
          mfaDevices = mfaResult.map((d) => ({
            SerialNumber: d.SerialNumber ?? '',
            EnableDate: d.EnableDate?.toISOString() ?? '',
          }));
        } catch (err) {
          process.stderr.write(
            `[WARN] [aws-iam] failed to list MFA devices for ${userName}: ${String(err)}\n`
          );
        }

        // Access keys + last used date
        let accessKeys: Array<Record<string, unknown>> = [];
        try {
          const keysResult = await paginateIAM(
            (marker) =>
              client.send(
                new ListAccessKeysCommand({ UserName: userName, Marker: marker })
              ),
            (r) => r.AccessKeyMetadata ?? [],
            (r) => r.Marker
          );

          for (const key of keysResult) {
            let lastUsedDate: string | null = null;
            try {
              const lu = await client.send(
                new GetAccessKeyLastUsedCommand({ AccessKeyId: key.AccessKeyId ?? '' })
              );
              lastUsedDate = lu.AccessKeyLastUsed?.LastUsedDate?.toISOString() ?? null;
            } catch {
              // last used info unavailable — not fatal
            }

            const createDate = key.CreateDate ?? new Date(0);
            const ageInDays = Math.floor(
              (now.getTime() - createDate.getTime()) / 86400000
            );

            const keyRecord: Record<string, unknown> = {
              AccessKeyId: key.AccessKeyId ?? '',
              Status: key.Status ?? '',
              CreateDate: createDate.toISOString(),
              LastUsedDate: lastUsedDate,
              AgeInDays: ageInDays,
              UserName: userName,
            };
            accessKeys.push(keyRecord);

            // Derived iam-access-key-age record
            records.push(
              createRecord(
                'aws-iam',
                'iam-access-key-age',
                controlMap['iam-access-key-age'] ?? [],
                keyRecord
              )
            );
          }
        } catch (err) {
          process.stderr.write(
            `[WARN] [aws-iam] failed to list access keys for ${userName}: ${String(err)}\n`
          );
        }

        // iam-user-list record (includes MFA and access key arrays)
        const userRaw: Record<string, unknown> = {
          UserName: userName,
          UserId: user.UserId ?? '',
          Arn: user.Arn ?? '',
          CreateDate: user.CreateDate?.toISOString() ?? '',
          PasswordLastUsed: user.PasswordLastUsed?.toISOString() ?? null,
          MFADevices: mfaDevices,
          AccessKeys: accessKeys,
        };

        records.push(
          createRecord(
            'aws-iam',
            'iam-user-list',
            controlMap['iam-user-list'] ?? [],
            userRaw
          )
        );

        // Derived iam-mfa-status record
        records.push(
          createRecord(
            'aws-iam',
            'iam-mfa-status',
            controlMap['iam-mfa-status'] ?? [],
            {
              UserName: userName,
              MFAEnabled: mfaDevices.length > 0,
              MFADeviceCount: mfaDevices.length,
            }
          )
        );
      }

      process.stderr.write(`[INFO] [aws-iam] ${users.length} users\n`);
    } catch (err) {
      errors.push({
        source: 'aws-iam',
        code: classifyError(err),
        message: `ListUsers failed: ${String(err)}`,
        affected_evidence_types: ['iam-user-list', 'iam-mfa-status', 'iam-access-key-age'],
      });
    }

    // 2. Account password policy
    try {
      const { PasswordPolicy: pp } = await client.send(
        new GetAccountPasswordPolicyCommand({})
      );
      records.push(
        createRecord(
          'aws-iam',
          'iam-password-policy',
          controlMap['iam-password-policy'] ?? [],
          {
            MinimumPasswordLength: pp?.MinimumPasswordLength ?? null,
            RequireSymbols: pp?.RequireSymbols ?? false,
            RequireNumbers: pp?.RequireNumbers ?? false,
            RequireUppercaseCharacters: pp?.RequireUppercaseCharacters ?? false,
            RequireLowercaseCharacters: pp?.RequireLowercaseCharacters ?? false,
            AllowUsersToChangePassword: pp?.AllowUsersToChangePassword ?? false,
            ExpirePasswords: pp?.ExpirePasswords ?? false,
            MaxPasswordAge: pp?.MaxPasswordAge ?? null,
            PasswordReusePrevention: pp?.PasswordReusePrevention ?? null,
            HardExpiry: pp?.HardExpiry ?? false,
          }
        )
      );
    } catch (err: unknown) {
      // NoSuchEntity means no password policy set — record that fact
      if (isNoSuchEntityError(err)) {
        records.push(
          createRecord(
            'aws-iam',
            'iam-password-policy',
            controlMap['iam-password-policy'] ?? [],
            { PasswordPolicyConfigured: false }
          )
        );
      } else {
        errors.push({
          source: 'aws-iam',
          code: classifyError(err),
          message: `GetAccountPasswordPolicy failed: ${String(err)}`,
          affected_evidence_types: ['iam-password-policy'],
        });
      }
    }

    // 3. Roles + attached policies
    try {
      const roles = await paginateIAM(
        (marker) =>
          client.send(new ListRolesCommand({ Marker: marker, MaxItems: 100 })),
        (r) => r.Roles ?? [],
        (r) => r.Marker
      );

      for (const role of roles) {
        const roleName = role.RoleName ?? '';

        let attachedPolicies: Array<Record<string, unknown>> = [];
        try {
          const policies = await paginateIAM(
            (marker) =>
              client.send(
                new ListAttachedRolePoliciesCommand({
                  RoleName: roleName,
                  Marker: marker,
                })
              ),
            (r) => r.AttachedPolicies ?? [],
            (r) => r.Marker
          );
          attachedPolicies = policies.map((p) => ({
            PolicyName: p.PolicyName ?? '',
            PolicyArn: p.PolicyArn ?? '',
          }));
        } catch (err) {
          process.stderr.write(
            `[WARN] [aws-iam] failed to list policies for role ${roleName}: ${String(err)}\n`
          );
        }

        records.push(
          createRecord(
            'aws-iam',
            'iam-role-policies',
            controlMap['iam-role-policies'] ?? [],
            {
              RoleName: roleName,
              RoleId: role.RoleId ?? '',
              Arn: role.Arn ?? '',
              CreateDate: role.CreateDate?.toISOString() ?? '',
              AttachedPolicies: attachedPolicies,
            }
          )
        );
      }

      process.stderr.write(`[INFO] [aws-iam] ${roles.length} roles\n`);
    } catch (err) {
      errors.push({
        source: 'aws-iam',
        code: classifyError(err),
        message: `ListRoles failed: ${String(err)}`,
        affected_evidence_types: ['iam-role-policies'],
      });
    }

    const durationMs = Date.now() - startTime;
    process.stderr.write(
      `[INFO] [aws-iam] collected records=${records.length} duration_ms=${durationMs}\n`
    );

    return { records, errors };
  }
}

/**
 * Generic IAM paginator for commands that use Marker-based pagination.
 */
async function paginateIAM<TResponse, TItem>(
  fetchPage: (marker?: string) => Promise<TResponse>,
  extractItems: (response: TResponse) => TItem[],
  extractMarker: (response: TResponse) => string | undefined
): Promise<TItem[]> {
  const all: TItem[] = [];
  let marker: string | undefined;

  do {
    const response = await fetchPage(marker);
    all.push(...extractItems(response));
    marker = extractMarker(response);
  } while (marker);

  return all;
}

function isNoSuchEntityError(err: unknown): boolean {
  return (
    typeof err === 'object' &&
    err !== null &&
    ((err as { name?: string }).name === 'NoSuchEntityException' ||
      (err as { Code?: string }).Code === 'NoSuchEntity')
  );
}

function classifyError(err: unknown): string {
  if (typeof err === 'object' && err !== null) {
    const name = (err as { name?: string }).name ?? '';
    if (name.includes('AccessDenied') || name.includes('Unauthorized')) return 'AUTH_FAILURE';
    if (name.includes('Network') || name.includes('timeout')) return 'NETWORK_ERROR';
  }
  return 'UNKNOWN_ERROR';
}
