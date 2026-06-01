# Deploy Log — soc2-collect v1.0.0-beta.1

**Date:** 2026-05-30T23:45:00Z  
**Operator:** platform (claude-sonnet-4-6)  
**Stage:** stage-08 (simulated deploy — dry-run only, no credentials present)  
**Runbook:** pipeline/runbook.md §Publish Step, §Rollback, §Health Signals

---

## Pre-Deploy Checklist

| Item | Result | Detail |
|------|--------|--------|
| PM sign-off | PASS | stage-07.json `"status": "PASS"` confirmed |
| Runbook present | PASS | pipeline/runbook.md contains `## Rollback` and `## Health Signals` |
| `npm test` exits 0 | PASS | 170 tests passed, 0 failures, 4 suites |
| `npm run build` exits 0 | PASS | `tsc` completed with no errors or type failures |
| `package.json` version | PASS | `"version": "1.0.0-beta.1"` confirmed |
| `bin` points to built file | WARN | `"soc2-collect": "./dist/backend/cli.js"` — file exists and `node dist/backend/cli.js --version` returns `1.0.0-beta.1`; however npm dry-run emitted a bin-validation warning (see below) |
| Working tree clean | NOT CHECKED | Simulated deploy; git tag/push not in scope for dry-run |
| NPM_TOKEN present | NOT CHECKED | No credentials in this environment (expected for simulation) |

---

## Build Verification

```
$ npm run build
> soc2-collect@1.0.0-beta.1 build
> tsc
```

Exit code: 0. No type errors.

```
$ node dist/backend/cli.js --version
1.0.0-beta.1
```

`dist/backend/cli.js` is present (12.5 kB).

---

## Test Verification

```
$ npm test
> soc2-collect@1.0.0-beta.1 test
> jest

PASS src/tests/unit/engine/status-engine.test.ts
PASS src/tests/unit/output/report-writer.test.ts
PASS src/tests/unit/collectors/terraform.test.ts
PASS src/tests/unit/engine/evidence-store.test.ts

Test Suites: 4 passed, 4 total
Tests:       170 passed, 170 total
Snapshots:   0 total
Time:        1.907 s
```

---

## Publish Dry-Run

Command executed:

```
npm publish --dry-run --tag beta
```

Full output:

```
npm warn publish npm auto-corrected some errors in your package.json when publishing.
npm warn publish errors corrected:
npm warn publish "bin[soc2-collect]" script name dist/backend/cli.js was invalid and removed

npm notice 📦  soc2-collect@1.0.0-beta.1
npm notice Tarball Contents
npm notice 64B     dist/backend/cli.d.ts
npm notice 12.5kB  dist/backend/cli.js
npm notice 10.3kB  dist/backend/cli.js.map
...
npm notice 61 files total

npm notice Tarball Details
npm notice name:          soc2-collect
npm notice version:       1.0.0-beta.1
npm notice filename:      soc2-collect-1.0.0-beta.1.tgz
npm notice package size:  33.4 kB
npm notice unpacked size: 152.3 kB
npm notice shasum:        0d2962b4c8801e2cbe993a5c60e64c4de35de1ff
npm notice integrity:     sha512-DTv5eWCneT9m6[...]3Ifj849nRxC7A==
npm notice total files:   61

npm warn This command requires you to be logged in to https://registry.npmjs.org/ (dry-run)
npm notice Publishing to https://registry.npmjs.org/ with tag beta and default access (dry-run)
+ soc2-collect@1.0.0-beta.1
```

Dry-run exit code: 0. Final line confirms `+ soc2-collect@1.0.0-beta.1`.

---

## Warnings

### bin field validation warning

npm auto-corrected the `bin` entry during dry-run:

> `"bin[soc2-collect]" script name dist/backend/cli.js was invalid and removed`

npm requires bin scripts to begin with a shebang line (`#!/usr/bin/env node`).
The compiled `dist/backend/cli.js` does not have one. This means that on a real
publish, the `soc2-collect` binary would not be registered as an executable CLI
command when installed globally via `npm install -g`.

**Impact:** The package would publish successfully but `soc2-collect` would not
be available on the user's `$PATH` after `npm install -g soc2-collect@beta`.
Users would need to invoke it as `node $(npm root -g)/soc2-collect/dist/backend/cli.js`.

**Recommended fix before live publish:** Add a shebang to `src/backend/cli.ts`:

```typescript
#!/usr/bin/env node
```

This line must be the first line of the file. After `npm run build` it will
appear in `dist/backend/cli.js`, and npm will register the binary correctly.

This is a WARN, not a hard blocker on the dry-run, but it is a BLOCKER for the
live publish — the CLI would not function as a globally-installed tool without it.

---

## Outcome

- Dry-run: PASS (package manifest produced, `+ soc2-collect@1.0.0-beta.1` confirmed)
- Actual publish: NOT EXECUTED (simulated deploy; no npm credentials)
- Smoke tests: PASS (170/170 unit tests, `--version` returns correctly)
- Rollback: NOT REQUIRED

**Runbook reference for on-call:** pipeline/runbook.md §Rollback

---

## Next Steps (before live publish)

1. Add `#!/usr/bin/env node` shebang to `src/backend/cli.ts` (line 1) and rebuild.
2. Confirm `npm publish --dry-run --tag beta` emits no `bin` warnings.
3. Set `NPM_TOKEN` in CI environment.
4. Run `git tag v1.0.0-beta.1 && git push origin v1.0.0-beta.1`.
5. Execute live `npm publish --tag beta --access public`.
6. Run post-deploy verification per runbook §Post-Deploy Verification.
