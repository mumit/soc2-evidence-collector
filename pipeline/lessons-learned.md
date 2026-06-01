# Lessons Learned — soc2-collect CLI

*Promoted from pipeline/retrospective.md — stage-09 retrospective, 2026-05-31*

---

## LL-01: Read every AC against the API docs before build, not just the spec

**What happened:** AC-4 says "the CLI retrieves the list of org members and their roles (owner/member)." The GitHub REST `listMembers` API returns account type (`"User"`, `"Bot"`), not the org membership role. The initial build stored `type` and `site_admin` but no `role` field — directly contradicting the AC text. Peer review caught it; the fix was a 10-line change.

**Why it matters:** The peer review is the last gate before PM sign-off. Blocking findings at that stage extend the pipeline by at least one review cycle.

**How to apply:** Before writing a collector, map each AC requirement phrase to the exact API field that satisfies it. Where the obvious field is missing (e.g., org role from `listMembers`), look up whether a second API call is needed.

---

## LL-02: Dry-run modes must explicitly inherit exit-code semantics

**What happened:** AC-20 specifies exit codes 0 (all PASS), 1 (any PARTIAL/INSUFFICIENT), 2 (fatal error). The `--dry-run` block called `process.exit(0)` unconditionally. A CI pipeline using `--dry-run` to pre-check compliance state would see exit 0 even with widespread gaps.

**Why it matters:** `--dry-run` flags are commonly used in CI health checks. Silent green on gap runs erodes the tool's value.

**How to apply:** When adding a special mode (dry-run, verbose, simulate), check every exit-code path in the AC list against that mode. Assume exit-code semantics transfer unless the AC explicitly exempts the mode.

---

## LL-03: Sequencing build before QA eliminates cross-workstream boundary crossings

**What happened:** QA was invoked before backend source files (`evidence-store.ts`, `status-engine.ts`, etc.) existed. QA had to create backend-owned stubs to make tests compile — a boundary crossing that required a CONCERN disclosure in context.md.

**Why it matters:** Cross-boundary writes complicate ownership, create merge conflicts in parallel workstream runs, and require explicit audit trails.

**How to apply:** In a multi-workstream build, sequence the build workstream to completion (or to stub-level API contracts) before invoking QA. If strict sequencing is infeasible, provide QA with at minimum the TypeScript interface files.

---

## LL-04: Data-driven control mapping beats hard-coded control logic

**What happened:** The brief said "29 controls"; the 2017 AICPA TSC has 33 sub-criteria. When the count was corrected in clarification (OQ-1), the code needed zero changes — only `cc-controls.json` and `control-manifest.json` were updated.

**Why it matters:** Compliance frameworks evolve. Encoding control metadata in JSON files rather than TypeScript constants lets non-engineers correct counts, descriptions, and mappings without touching source code.

**How to apply:** For any feature involving a fixed enumeration of domain objects (controls, rule IDs, policy names), default to a JSON data file with a startup validation step rather than a hard-coded TypeScript array.

---

## LL-05: Fixture files should include the edge-case data they are testing

**What happened:** `main.tfstate` includes an `outputs` block with `instance_ip`. This made the "outputs excluded from raw_data" test (AC-9) non-trivial — the parser must actively skip the block, not just pass because it was never there.

**Why it matters:** A fixture that is "too clean" (no `outputs` block at all) makes the test trivially pass even if the parser starts leaking outputs in a future regression.

**How to apply:** When writing fixture files for parser tests, include the exact edge-case structure the test is asserting against. A fixture without the problematic input does not test the guard.

---

## LL-06: Red-team before peer review is the right order for a security tool

**What happened:** Red-team (stage-04c) found RT-01 (CloudTrail OOM on production accounts) and RT-02 (log injection via resource names) — both would have appeared in the peer review as security concerns if not pre-fixed.

**Why it matters:** Peer reviewers are evaluating correctness and design; asking them to also function as threat modelers for a tool that processes AWS credentials is asking too much. Red-team catches adversarial-use failure modes that correctness review misses.

**How to apply:** For tools that consume external credentials or process untrusted inputs, run red-team before peer review. Pre-fix blocking findings; hand warnings to peer review as known deferred items.
