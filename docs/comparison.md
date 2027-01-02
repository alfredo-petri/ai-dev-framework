# Engineering benchmark · 31 December 2026

## Adoption, activity and participation

The [pinned inventory](research/adf-3/benchmark.md) identifies the source revisions and licenses. Stars and forks are cumulative snapshots on 31 December; all other counts cover 1–30 December 2026 UTC. Downloads are npm requests, not unique users. A dash means unavailable or not confidently attributable. None of these figures measures correctness.

| ID | Stars / forks | npm downloads | Commits | Merged PRs | Team PRs (authors) | External PRs (authors) | Issues opened |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Base | 1 / 2 | 652 | 0 | 0 | 0 (0) | 0 (0) | 0 |
| R01 | 4,302 / 356 | 5,477 | 240 | 21 | 1 (1) | 0 (0) | 1 |
| R02 | 423 / 33 | — | 0 | 0 | 0 (0) | 0 (0) | 0 |
| R03 | 45,939 / 4,236 | 19,450,442 | 248 | 240 | 38 (2) | 202 (94) | 301 |
| R04 | 12,757 / 960 | 124,317 | 372 | 362 | 297 (1) | 62 (21) | 657 |
| R05 | 57,582 / 6,311 | — | 88 | 76 | 59 (2) | 17 (7) | 57 |
| R06 | 157,750 / 14,135 | — | 125 | 123 | 19 (1) | 56 (43) | 129 |
| R14 | 73 / 14 | — | 0 | 0 | 0 (0) | 0 (0) | 0 |

To repeat: use GitHub's default-branch commit history between the UTC boundaries, and paginate `repo:OWNER/REPO is:pr merged:2026-12-01..2026-12-30` and `is:issue created:2026-12-01..2026-12-30` for the same repository. Group PRs by GitHub `User` author with `OWNER`, `MEMBER` or `COLLABORATOR` association versus other `User` accounts. Count distinct authors per group. Bots and unidentified accounts explain the residual; service accounts can look human. Use `https://api.npmjs.org/downloads/point/2026-12-01:2026-12-30/PACKAGE` with `@alfredo-petri/ai-dev-framework`, `@pimzino/spec-workflow-mcp`, `skills` and `@opengsd/gsd-core`, respectively. Today's branch history or author associations may differ from the snapshot.

R03 shows broad participation across external contributors. R04's larger merge volume depends heavily on one team account. R06 leads in cumulative stars, not recent merges. R14 is useful for its design despite no observed activity in this window. Technical decisions below rely on source and tests rather than these popularity signals.

## What changed locally?

The [historical 1.x comparison and reproduction steps](https://github.com/alfredo-petri/ai-dev-framework/blob/v1.12.1/docs/comparison.md#what-changed-locally) measure client file generation. Version 2 serves the same IDs over stdio. Its contract tests retrieve every prompt and compare it with the corresponding document. See [migration and recovery](migration.md) for existing installations.

## Local MCP cost

`npm run benchmark` runs one SDK client and one local server. Three warm-up calls per tool are excluded, followed by 30 serial calls per tool. Nearest-rank wall-clock percentiles include client and server transport, validation and result parsing. Bytes describe only the JSON structured result. Node v27.0.0-alpha.0.1.1 on Linux x64, one run:

| Tool | p50 ms | p95 ms | Bytes |
| --- | ---: | ---: | ---: |
| `search_skills` | 0.562 | 1.756 | 355 |
| `load_skill` | 0.558 | 1.090 | 2,478 |
| `plan_change` | 0.381 | 0.549 | 629 |
| `review_handoff` | 0.226 | 0.797 | 118 |

These measurements do not cover startup, concurrent sessions, model reasoning, network delays or other projects. They are not throughput estimates or latency guarantees. To compare delivered work, use the [paired evaluation](evaluation.md). The baseline has no corresponding MCP server.

## What informed the design?

Static evidence from pinned source revisions. Upstream tests were inspected, not run. The following is a design comparison, not a speed ranking. No third-party implementation was imported.

| Project and evidence | Useful behavior | Boundary in this candidate |
| --- | --- | --- |
| [R01 · Spec Workflow MCP](https://github.com/Pimzino/spec-workflow-mcp/blob/f7c94ddb33b2ad524cc2ffeba46a3d24fc27a53a/src/__tests__/mcp-stdio.test.ts) | Exercise a real stdio session and protocol lifecycle | Test discovery and reconnection; do not require its dashboard |
| [R02 · SkillPort](https://github.com/gotalab/skillport/blob/21ab194188cf6886447b4f80c0df60d78e9b0ea9/tests/integration/test_mcp_server.py) | Find a skill before reading its contents | Resolve exact catalog IDs rather than arbitrary paths; no hosted index |
| [R03 · Vercel Skills](https://github.com/vercel-labs/skills/blob/d39719a60cc463f507bec94c362b15b2bdd08a4e/tests/installer-symlink.test.ts) | Treat installer collisions as regression cases | Preserve conflicting links rather than guessing ownership or automatically repairing them |
| [R04 · GSD Core](https://github.com/open-gsd/gsd-core/blob/d155fde3b87ea393a0520a289aea984aead407de/tests/agent-descriptor-parity.install.test.cjs) | Compare generated descriptors across hosts | Verify independent installation but leave each host's permission model intact |
| [R05 · BMAD Method](https://github.com/bmad-code-org/BMAD-METHOD/blob/2047f07bc848a1f92fa28790237092cf3d260427/tests/core-tools/bmad/test_render_skill.py) | Reuse stable artifacts; detect corruption | A single published catalog avoids module selection, at the cost of less customization |
| [R06 · GitHub Spec Kit](https://github.com/github/spec-kit/blob/571736d35db0f0611f2faf90bc0703f2eb632670/tests/contract/test_catalog_schema.py) | Discovery need not imply permission to install | Catalog reads cannot trigger installation; no remote extension catalog |
| [R14 · Everything Claude Code](https://github.com/ysyecust/everything-claude-code/blob/a9cbecbc26bda3f05b7facc78495a4c2be1d70fd/scripts/lib/tmux-worktree-orchestrator.js#L175-L251) | Name a worker, scope and handoff for each work item | Plan independent tasks but do not force tmux, launch workers or claim an automatic merge |

### CSV decision trace

```mermaid
flowchart TD
  P[Proposed export] --> Q{Filter specified?}
  Q -->|No| R[Reject and revise contract]
  R --> P
  Q -->|Yes, maintainer approved| A[Select ready rows and order by ID]
  Q -->|Yes, maintainer approved| B[Encode comma and quote fields]
  A --> C[Compare integrated output with fixture]
  B --> C
  C -->|Wrong column count| B
  C -->|Pass| D[Human review]
```

R14's [routing rules](https://github.com/ysyecust/everything-claude-code/blob/a9cbecbc26bda3f05b7facc78495a4c2be1d70fd/skills/plan-orchestrate/SKILL.md#L104-L148) choose specialists by intent and language. Its [approval steps](https://github.com/ysyecust/everything-claude-code/blob/a9cbecbc26bda3f05b7facc78495a4c2be1d70fd/skills/orch-pipeline/SKILL.md#L76-L85) are instructions. [Startup rollback tests](https://github.com/ysyecust/everything-claude-code/blob/a9cbecbc26bda3f05b7facc78495a4c2be1d70fd/tests/lib/tmux-worktree-orchestrator.test.js#L291-L423) cover setup failures, not whether a human approved a merge. No metrics from affaan-m/ECC are attributed to this revision.

In [the runnable example](../examples/csv.js), a fixture supplies decisions and worker reports. A real local function filters, orders, serializes and compares CSV. The demo deliberately omits quoting once. The reviewer reports failure, then checks the corrected output and finally exercises revocation. Worker roles are simulated; no external model or parallel process is required. See [the proposed responsibility split](workflows.md).
