# ADR Index — soc2-collect

- [0001 — TypeScript + Node.js Stack](0001-typescript-node-stack.md) — Commander.js CLI, @octokit/rest, AWS SDK v3, AJV, TypeScript strict mode
- [0002 — Evidence Schema and Hashing Contract](0002-evidence-schema.md) — UUID v4 for id; SHA-256 of sorted-key raw_data for evidence_hash; AJV schema validation before write
- [0003 — Data-Driven Control Mapping](0003-data-driven-control-mapping.md) — control-map.json and control-manifest.json as authoritative data files, not TypeScript
- [0004 — Stateless Design and Concurrent Collection](0004-stateless-concurrent-collection.md) — no persistent state; Promise.allSettled concurrent collectors
- [0005 — Fail-Open Error Handling Per Source](0005-fail-open-per-source.md) — collector failures produce collection-error records; run continues; report annotates gaps
