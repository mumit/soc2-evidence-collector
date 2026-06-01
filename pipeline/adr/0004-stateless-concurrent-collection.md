# 0004 — Stateless Design and Concurrent Collection

**Status**: Accepted  
**Date**: 2026-05-30

## Context

The brief explicitly requires stateless, re-runnable execution with no persistent database. A design decision is needed on how collectors execute relative to each other (sequential vs. concurrent) and how the CLI handles state between runs.

## Decision

1. **No persistent state.** No caching, no database, no lock files. Every run fetches fresh data from all sources.

2. **Collectors run concurrently** using `Promise.allSettled`. The GitHub collector, AWS collectors (CloudTrail, IAM, Config, S3 running concurrently within the AWS group), and Terraform parser all run in parallel. The orchestrator waits for all collectors before passing records to the engine.

3. **`Promise.allSettled` (not `Promise.all`)** — a rejected promise from one collector does not cancel others. Each settled result is inspected: fulfilled results contribute records; rejected results produce a `collection-error` synthetic record.

4. **Output directory:** `--output <dir>/<YYYY-MM-DD>/`. If the directory already exists, files are overwritten without prompting. There is no merge with a prior run.

## Rationale

Statelessness is a hard brief requirement. Concurrent collection reduces wall-clock time significantly: GitHub API calls (paginated repo list, branch protection per repo) and AWS CloudTrail pagination can each take 10–30 seconds; running them sequentially would compound this. `Promise.allSettled` avoids the partial-failure problem of `Promise.all`.

Alternative rejected: sequential collection with a local SQLite cache. Caching would improve re-run speed but introduces schema migration concerns, file-locking complexity, and stale-cache risk — all of which contradict the brief's "no persistent database" requirement.

## Consequences

- Each run re-fetches all data, which re-counts against API rate limits (GitHub, AWS). Acceptable for the expected run frequency (weekly or monthly).
- Concurrent AWS calls may trigger CloudTrail throttling for accounts with strict service control policies. The AWS collectors must implement exponential backoff with jitter (AWS SDK v3 handles this via the `@aws-sdk/middleware-retry` package, which is included by default).
- The output directory date-stamps runs but does not prevent overwriting same-day runs. If a user runs twice on the same day, the second run overwrites the first. Documented as expected behaviour.
