# Review by platform

## Review of platform

Reviewing: `package.json`, `tsconfig.json`, `jest.config.ts`, `.gitignore`,
`soc2-collect.config.example.yaml` against `pipeline/pr-platform.md`,
`pipeline/brief.md`, and `pipeline/design-spec.md`.

---

### Checklist findings

**1. `bin` entry points to `./dist/backend/cli.js` — PASS**

`package.json` line 5: `"bin": { "soc2-collect": "./dist/backend/cli.js" }`.
With `rootDir: ./src` and `outDir: ./dist` in `tsconfig.json`, the source file
`src/backend/cli.ts` compiles to `dist/backend/cli.js`. Path is correct.

**2. All runtime dependencies present in `dependencies` — PASS**

`@aws-sdk/client-cloudtrail`, `@aws-sdk/client-config-service`,
`@aws-sdk/client-iam`, `@aws-sdk/client-s3`, `@octokit/rest`, `ajv`,
`ajv-formats`, `commander`, `js-yaml`, `uuid` are all in `dependencies` (not
`devDependencies`). Covers the full list from the design-spec and the backend
CONCERN raised in `pipeline/context.md §CONCERN (backend → platform)`.

**3. `ajv-formats` present — PASS**

`"ajv-formats": "^2.1.1"` is present in `dependencies`. The backend workstream
raised a CONCERN in `pipeline/context.md` that it was missing; the platform
workstream correctly addressed it.

**4. `tsconfig.json` has `strict: true` — PASS**

`tsconfig.json` line 8: `"strict": true`. No issue.

**5. `files` field includes mapping JSON files and schema.json — PARTIAL PASS, WARNING**

`package.json` line 7: `"files": ["dist/", "src/backend/mapping/", "src/backend/engine/schema.json"]`

The `files` field includes `dist/` (compiled JS), `src/backend/mapping/` (the
three JSON control-map data files), and `src/backend/engine/schema.json`. At
runtime, the backend code loads these JSON files from disk. Whether this is
correct depends on how the runtime path resolution is implemented:

- If the compiled code resolves JSON paths relative to `__dirname` in
  `dist/backend/`, then `dist/backend/mapping/` and `dist/backend/engine/` are
  the correct paths — which are covered by `dist/` already.
- If the source JSON files (`src/backend/mapping/*.json`) are the paths
  referenced at runtime (possible with `resolveJsonModule: true` compiled in),
  then the `src/backend/mapping/` entries ensure those files ship with the
  package.

WARNING: Including both `dist/` and `src/backend/mapping/` is redundant if
`resolveJsonModule` copies JSON into `dist/` (which it does for `import`
statements), but it is safe — extra shipping is not harmful. However, relying
on `src/` paths at runtime is fragile; the convention should be to ship
only `dist/`. The backend implementation should use `__dirname`-relative paths
pointing into `dist/`, not `src/`. This is a source-boundary question.

SUGGESTION: Confirm that all `require`/`import` of JSON mapping files in
compiled code reference paths that resolve within `dist/` and remove the
`src/backend/mapping/` and `src/backend/engine/schema.json` entries from
`files` if so. Shipping `src/` paths alongside `dist/` in a published package
is inconsistent and may confuse consumers.

**6. `.gitignore` excludes `*.tfstate` — PASS**

`.gitignore` line 8: `*.tfstate`. Terraform state files containing credentials
and secrets will not be committed.

`soc2-output/` (line 5) and `*.soc2-output/` (line 4) are both excluded —
audit evidence directories that may contain IAM ARNs and CloudTrail actor data
will not be committed. The design-spec §6 (Security) notes output files must be
treated as sensitive; the gitignore correctly enforces this at the repo level.

**7. Example YAML documents the 90-day CloudTrail API limit — PASS**

`soc2-collect.config.example.yaml` line 15:
`lookback_days: 90  # Days of CloudTrail and workflow history to collect (max 90 for CloudTrail API)`

The comment explicitly documents the maximum. Meets the review requirement.

---

### Coding principles rubric

**§1 Think Before Coding — no unstated assumptions**

The platform assumptions are documented in `pipeline/context.md §Assumptions
(platform workstream)`. Seven assumptions are listed and traceable. No hidden
choices observed.

**§2 Simplicity First — no overcomplication**

The five files are minimal scaffolding. No extra scripts, flags, or config
surfaces beyond what the spec and brief require. `scripts` block includes only:
`build`, `build:watch`, `start`, `dev`, `test`, `test:unit`, `test:integration`,
`lint`, `clean`. All are called for by the design or brief.

Minor note: `"main": "./dist/backend/cli.js"` duplicates the `bin` path; this
is conventional for CLI packages and not overcomplication.

**§3 Surgical Changes — no drive-by edits**

Platform's boundary is `package.json`, `tsconfig.json`, `jest.config.ts`, and
root dotfiles (per design-spec §5 Component Ownership). All five files are
within scope. No cross-boundary edits detected.

**§4 Goal-Driven Execution — plan and verify steps**

`pipeline/pr-platform.md` contains a Plan with seven numbered steps, each with
a `verify:` check. Steps 1–5 cover the five files; step 6 covers the
Assumptions block; step 7 covers the stage gate. All verify checks are
concrete and observable. PASS.

---

### Additional findings

SUGGESTION: `tsconfig.json` line 17 excludes `src/tests/**/*.test.ts` from
compilation but the jest config expects test files under `src/tests/`. With
`ts-jest`, test files are compiled by ts-jest directly, so the exclusion from
the main `tsc` compilation is correct. However, the `tsconfig.json` exclude
path uses `src/tests/` while the design-spec project layout places tests under
`tests/` at the `src/` root level (i.e., `src/tests/`). These match — no issue.
Calling it out for the next reviewer's awareness.

SUGGESTION: `jest.config.ts` does not set a `moduleNameMapper` or
`transform.globals`. For large test suites with many imports of JSON files
(which ts-jest handles via `resolveJsonModule`), this is fine in v1. No action
required.

PATTERN: Documenting the cross-workstream CONCERN in `pipeline/context.md`
(backend flagging `ajv-formats` to platform) and then resolving it in the same
file is clean and visible. The resolution is confirmed in the final
`package.json`. This traceability pattern should be the default for all
cross-boundary dependency additions.

---

REVIEW: APPROVED
