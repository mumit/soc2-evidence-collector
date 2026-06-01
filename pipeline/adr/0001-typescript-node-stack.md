# 0001 — TypeScript + Node.js Stack

**Status**: Accepted  
**Date**: 2026-05-30

## Context

The brief specifies Node.js CLI. A language choice (TypeScript vs plain JS) and dependency choices (CLI framework, AWS SDK version, GitHub API client) must be made before implementation begins.

## Decision

- **Language:** TypeScript (strict mode). Compiled to CommonJS for Node.js execution.
- **CLI framework:** Commander.js v12+. Stable, no runtime footprint, well-understood.
- **GitHub client:** `@octokit/rest` v20+. Official GitHub SDK; supports PAT and GitHub App auth without interface changes.
- **AWS SDK:** AWS SDK for JavaScript v3 (`@aws-sdk/client-*`). Modular — import only CloudTrail, IAM, Config, S3 clients. Tree-shakeable; smaller install footprint than SDK v2.
- **JSON Schema validation:** `ajv` v8+. Industry standard; supports JSON Schema draft-07.
- **YAML parsing:** `js-yaml` v4+. Minimal dependency for config file parsing.
- **UUID generation:** `uuid` v9+. For `run_id` and record `id` fields.
- **Test runner:** Jest + `ts-jest`. Standard for TypeScript projects.

## Rationale

TypeScript's type system enforces the EvidenceRecord schema at compile time — a critical correctness property for an audit tool. The `@aws-sdk/client-*` v3 modules use a modular design that avoids pulling in unused AWS services. Commander.js is the lowest-complexity CLI framework for this use case (no server, no middleware stack needed).

Alternatives rejected:
- **Plain JavaScript:** No compile-time schema enforcement; higher risk of runtime shape errors in the evidence record.
- **AWS SDK v2:** Monolithic; no tree-shaking; AWS has deprecated it.
- **Yargs:** Equally capable but Commander.js has a simpler chained API for this command shape.
- **Zod for schema validation:** Better DX than AJV but does not produce a standalone JSON Schema that can be bundled for external tooling. AJV validates against the same JSON Schema file that ships with the CLI.

## Consequences

- TypeScript build step required (`tsc` or `ts-node` in development).
- Contributors need TypeScript familiarity.
- `package.json` `bin` field points to compiled `dist/cli.js`, not `src/cli.ts`.
- `npm pack` / `npm publish` must include compiled `dist/` and bundled `src/mapping/*.json` and `src/engine/schema.json`.
