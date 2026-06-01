import { Octokit } from '@octokit/rest';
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

function controlIds(evidenceType: string, controlMap: ControlMap): string[] {
  return controlMap[evidenceType] ?? [];
}

/**
 * GitHub collector — collects branch protection, PR review requirements,
 * workflow runs, org members, and outside collaborators via @octokit/rest.
 * Authentication: PAT only (v1).
 */
export class GitHubCollector implements Collector {
  readonly source = 'github' as const;
  readonly produces = [
    'branch-protection',
    'pr-review-requirements',
    'github-workflow-runs',
    'github-org-members',
  ];

  async collect(config: CollectorConfig): Promise<CollectorResult> {
    if (!config.github) {
      return {
        records: [],
        errors: [
          {
            source: 'github',
            code: 'MISSING_CONFIG',
            message: 'GitHub configuration (token, org) is required.',
            affected_evidence_types: this.produces,
          },
        ],
      };
    }

    const { token, org, lookback_days } = config.github;
    const controlMap = loadControlMap();

    const octokit = new Octokit({ auth: token });

    // Check rate limit before starting
    const { data: rateLimit } = await octokit.rateLimit.get();
    const remaining = rateLimit.rate.remaining;
    if (remaining < 100) {
      const resetsAt = new Date(rateLimit.rate.reset * 1000).toISOString();
      process.stderr.write(
        `[WARN] [github] rate limit low remaining=${remaining} resets_at=${resetsAt}\n`
      );
    }

    const startTime = Date.now();
    process.stderr.write(
      `[INFO] [github] starting collection org=${org} lookback=${lookback_days}d\n`
    );

    const records: ReturnType<typeof createRecord>[] = [];
    const errors: CollectorResult['errors'] = [];

    // 1. List all repositories in the org (paginated)
    const repos = await octokit.paginate(octokit.repos.listForOrg, {
      org,
      per_page: 100,
    });

    const lookbackDate = new Date();
    lookbackDate.setDate(lookbackDate.getDate() - lookback_days);

    // 2. Per-repo: branch protection + PR review requirements + workflow runs
    for (const repo of repos) {
      const defaultBranch = repo.default_branch ?? 'main';

      // Branch protection
      try {
        const { data: bp } = await octokit.repos.getBranchProtection({
          owner: org,
          repo: repo.name,
          branch: defaultBranch,
        });

        const rawBp: Record<string, unknown> = {
          repo: repo.name,
          branch: defaultBranch,
          required_status_checks: bp.required_status_checks ?? null,
          required_pull_request_reviews: bp.required_pull_request_reviews ?? null,
          enforce_admins: bp.enforce_admins?.enabled ?? false,
          restrictions: bp.restrictions ? { enabled: true } : null,
          allow_force_pushes: bp.allow_force_pushes?.enabled ?? false,
          allow_deletions: bp.allow_deletions?.enabled ?? false,
        };

        records.push(
          createRecord(
            'github',
            'branch-protection',
            controlIds('branch-protection', controlMap),
            rawBp,
            repo.pushed_at ?? undefined
          )
        );

        // PR review requirements (derived from branch protection)
        const prReviews = bp.required_pull_request_reviews;
        const rawPr: Record<string, unknown> = {
          repo: repo.name,
          branch: defaultBranch,
          required_approving_review_count:
            prReviews?.required_approving_review_count ?? 0,
          require_code_owner_reviews: prReviews?.require_code_owner_reviews ?? false,
          dismiss_stale_reviews: prReviews?.dismiss_stale_reviews ?? false,
          dismissal_restrictions: prReviews?.dismissal_restrictions ?? null,
          allow_force_pushes_blocked: !(bp.allow_force_pushes?.enabled ?? false),
        };

        records.push(
          createRecord(
            'github',
            'pr-review-requirements',
            controlIds('pr-review-requirements', controlMap),
            rawPr,
            repo.pushed_at ?? undefined
          )
        );
      } catch (err: unknown) {
        // 404 = branch protection not configured; not an error — skip
        if (isHttpError(err, 404)) {
          process.stderr.write(
            `[INFO] [github] no branch protection on repo=${repo.name} branch=${defaultBranch}\n`
          );
        } else {
          errors.push({
            source: 'github',
            code: 'BRANCH_PROTECTION_ERROR',
            message: `Failed to get branch protection for ${repo.name}: ${String(err)}`,
            affected_evidence_types: ['branch-protection', 'pr-review-requirements'],
          });
        }
      }

      // Workflow runs for the past N days
      try {
        const runs = await octokit.paginate(octokit.actions.listWorkflowRunsForRepo, {
          owner: org,
          repo: repo.name,
          created: `>=${lookbackDate.toISOString().split('T')[0]}`,
          per_page: 100,
        });

        for (const run of runs) {
          const rawRun: Record<string, unknown> = {
            repo: repo.name,
            workflow_id: run.workflow_id,
            workflow_name: run.name ?? '',
            run_id: run.id,
            status: run.status,
            conclusion: run.conclusion,
            event: run.event,
            actor: run.actor?.login ?? '',
            run_started_at: run.run_started_at ?? run.created_at,
            head_branch: run.head_branch,
            head_sha: run.head_sha,
          };

          records.push(
            createRecord(
              'github',
              'github-workflow-runs',
              controlIds('github-workflow-runs', controlMap),
              rawRun,
              run.run_started_at ?? run.created_at
            )
          );
        }
      } catch (err: unknown) {
        errors.push({
          source: 'github',
          code: 'WORKFLOW_RUNS_ERROR',
          message: `Failed to get workflow runs for ${repo.name}: ${String(err)}`,
          affected_evidence_types: ['github-workflow-runs'],
        });
      }
    }

    // 3. Org members
    try {
      const members = await octokit.paginate(octokit.orgs.listMembers, {
        org,
        role: 'all',
        per_page: 100,
      });

      for (const member of members) {
        let orgRole: string = 'unknown';
        try {
          const { data: membership } = await octokit.orgs.getMembershipForUser({
            org,
            username: member.login,
          });
          orgRole = membership.role;
        } catch {
          // 404 or permission error — default to unknown
        }

        const rawMember: Record<string, unknown> = {
          login: member.login,
          id: member.id,
          type: member.type,
          site_admin: member.site_admin,
          role: orgRole,
          org,
        };

        records.push(
          createRecord(
            'github',
            'github-org-members',
            controlIds('github-org-members', controlMap),
            rawMember
          )
        );
      }
    } catch (err: unknown) {
      errors.push({
        source: 'github',
        code: 'ORG_MEMBERS_ERROR',
        message: `Failed to list org members: ${String(err)}`,
        affected_evidence_types: ['github-org-members'],
      });
    }

    // 4. Outside collaborators (per repo)
    for (const repo of repos) {
      try {
        const collaborators = await octokit.paginate(
          octokit.repos.listCollaborators,
          {
            owner: org,
            repo: repo.name,
            affiliation: 'outside',
            per_page: 100,
          }
        );

        for (const collab of collaborators) {
          const rawCollab: Record<string, unknown> = {
            login: collab.login,
            id: collab.id,
            type: 'outside_collaborator',
            repo: repo.name,
            org,
            permissions: collab.permissions ?? null,
          };

          records.push(
            createRecord(
              'github',
              'github-org-members',
              controlIds('github-org-members', controlMap),
              rawCollab
            )
          );
        }
      } catch (err: unknown) {
        // 403 means token doesn't have collaborator visibility — skip silently
        if (!isHttpError(err, 403)) {
          errors.push({
            source: 'github',
            code: 'COLLABORATORS_ERROR',
            message: `Failed to list collaborators for ${repo.name}: ${String(err)}`,
            affected_evidence_types: ['github-org-members'],
          });
        }
      }
    }

    const durationMs = Date.now() - startTime;
    process.stderr.write(
      `[INFO] [github] collected records=${records.length} repos=${repos.length} duration_ms=${durationMs}\n`
    );

    return { records, errors };
  }
}

function isHttpError(err: unknown, status: number): boolean {
  return (
    typeof err === 'object' &&
    err !== null &&
    'status' in err &&
    (err as { status: number }).status === status
  );
}
