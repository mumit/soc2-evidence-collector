# Deploy Runbook — soc2-collect v1.0.0-beta.1

**Package:** soc2-collect  
**Version:** 1.0.0-beta.1  
**Registry:** https://registry.npmjs.org  
**Dist-tag:** beta  
**Runbook owner:** platform  
**Last updated:** 2026-05-30  

---

## Pre-deploy Checklist

Complete every item before running the build or publish steps. Do not proceed
if any item cannot be confirmed.

- [ ] `npm test` exits 0 — 170/170 unit tests pass (stage-06.json confirms 0 failures).
- [ ] `package.json` `"version"` field reads `1.0.0-beta.1`.
- [ ] `CHANGELOG.md` (or equivalent release notes) contains an entry for `1.0.0-beta.1`.
- [ ] The working tree is clean: `git status` shows no uncommitted changes.
- [ ] The commit to be published is tagged: `git tag v1.0.0-beta.1` has been pushed to the remote.
- [ ] The publisher's npm account has write access to the `soc2-collect` package on the public registry.
- [ ] `npm whoami` returns the expected publisher identity.
- [ ] `NPM_TOKEN` is set in the environment (or `~/.npmrc` contains a valid `authToken` for registry.npmjs.org).

---

## Build Step

Run from the repository root. The TypeScript compiler writes output to `./dist/`.

```
npm run build
```

Verify: `dist/backend/cli.js` exists and is executable. Spot-check with:

```
node dist/backend/cli.js --version
```

Expected output: `1.0.0-beta.1`

If `tsc` reports type errors, halt. Do not publish a build that failed type-checking.

---

## Publish Step

```
npm publish --tag beta --access public
```

- `--tag beta` places this version on the `beta` dist-tag. Users on the default
  `latest` tag are not affected.
- `--access public` is required for scoped or first-time publishes on the public registry.

Expected output contains:

```
+ soc2-collect@1.0.0-beta.1
```

**Idempotency:** If this version was already published, npm returns HTTP 403
(`"cannot publish over the previously published versions"`). This is not a
rollback trigger — it means the version is already live. Confirm with the
post-deploy verification step below.

---

## Post-Deploy Verification

Run these commands from a clean environment (not the build machine, or at
minimum not from the repo directory) to confirm the published package is
installable and functional.

```
npm install -g soc2-collect@beta
soc2-collect --version
```

Expected output: `1.0.0-beta.1`

Also confirm the dist-tag is correct on the registry:

```
npm dist-tag ls soc2-collect
```

Expected output includes: `beta: 1.0.0-beta.1`

If `soc2-collect --version` returns a different version, or if the install
fails, proceed to the Rollback section.

---

## Health Signals

There is no running service to monitor. Health for this deploy is determined
at install and invocation time.

| Signal | Expected value | Check command |
|--------|---------------|---------------|
| Registry version | `1.0.0-beta.1` | `npm view soc2-collect@beta version` |
| Dist-tag | `beta` points to `1.0.0-beta.1` | `npm dist-tag ls soc2-collect` |
| Binary resolves | Exits 0, prints version | `soc2-collect --version` |
| No deprecation notice | npm install produces no deprecation warning | `npm install -g soc2-collect@beta` |

Monitor the npm package page at https://www.npmjs.com/package/soc2-collect for
any automated vulnerability flags raised by npm's advisory system in the 24
hours after publish.

---

## Rollback

The rollback procedure for a stateless npm CLI has two options. Choose based
on the severity and urgency of the issue.

### Option A — Deprecate (preferred for non-critical issues)

Mark the version as deprecated on the registry. Users who already installed it
will see a warning on their next `npm install`; they are not automatically
downgraded.

```
npm deprecate soc2-collect@1.0.0-beta.1 "deprecated: use prior version"
```

Then publish a corrected version (e.g. `1.0.0-beta.2`) and update the `beta`
dist-tag:

```
npm publish --tag beta --access public
```

### Option B — Unpublish (only within 72 hours of publish, for critical issues)

npm allows unpublishing a version within 72 hours of its first publication.
After that window, unpublish is not available.

```
npm unpublish soc2-collect@1.0.0-beta.1
```

Use this only if the package contains a critical security vulnerability,
sensitive data, or is completely non-functional in a way that deprecation
cannot communicate adequately.

### User-side pin to prior version

If a prior stable version exists, direct affected users to pin:

```
npm install -g soc2-collect@<prior-version>
```

Replace `<prior-version>` with the last known-good version tag. There is no
server-side state to roll back — each user installs independently.

---

## Out of Scope — Noticed

- No server, no containers, no infrastructure rollback is required for this deploy.
- 15 of 23 acceptance criteria are integration-only and deferred per stage-06.json.
  These do not block the beta publish but should be tracked for the v1.0.0 stable release.
- The `latest` dist-tag is not touched by this deploy. Users not opting in to
  `@beta` are not affected.
