# Architecture decisions proposed for maintainer review

**Status:** D01–D07 are proposals. Approval is requested before catalog or MCP implementation. Evidence IDs refer to the [benchmark](benchmark.md#evidence-index); the [CSV walkthrough](reproduction.md) supplies the acceptance example. These are recommendations for ADF's own implementation, without incorporating third-party code.

## D01 — Skill format and activation

**Adapt:** use a canonical Markdown skill with minimal `SKILL.md` metadata and a stable ID. Keep catalog discovery metadata separate from the full instructions. Retain legacy wrapper names as compatibility entry points while validating the new catalog in E03.

**Alternatives and cost:** keep v1.9.1 wrappers only (lowest migration cost; no shared discover/load contract), or introduce a richer renderer/manifest immediately (more customization, but resolution rules and generated-artifact lifecycle would become part of the contract). The recommended path costs schema validation, authoring documentation, and adapter/alias coverage.

**Risk and evidence:** duplicate identities or stale wrappers could cause inconsistent activation. `B-C/B-O` show the current wrapper layout; `2-C/2-T` support separate discovery and loading; `5-C/5-T` show why layering and generation rules deserve explicit validation rather than being required by default. Acceptance: one ID resolves to the same instructions through both the catalog and supported legacy entry points.

## D02 — Client and transport

**Adapt:** propose local stdio for the first MCP transport, with one explicitly versioned OpenCode client as the first interoperability candidate. Keep the current local wrapper flow for existing clients; adding an adapter or generating config does not itself establish support.

**Alternatives and cost:** native wrappers alone avoid an MCP process but cannot demonstrate the target discover/load interface; starting with remote HTTP adds deployment, identity, authorization and remote-resource concerns. Stdio requires client setup, process lifecycle handling and protocol smoke checks on a pinned client.

**Risk and evidence:** process startup, environment and workspace paths differ by host; background compatibility claims must be earned with an execution record. `1-T` shows useful stdio test boundaries, `2-C/2-T` show why local and remote are distinct contracts, and `B-O/4-T` distinguish generated artifacts from real-client behavior. The exact client version and supported matrix remain for approval and verification.

## D03 — MCP tool scope and engineering contracts

**Adapt:** start with read-only search and load by stable ID. For a later engineering-tool slice, define explicit artifact inputs, review status and structured evidence outputs before exposing state changes. Keep specs and contracts as auditable workspace artifacts.

**Alternatives and cost:** expose only filesystem wrappers (little server work but no query surface); or expose generic command execution or autonomous orchestration (large runtime and review surface, with hard-to-bound side effects). A narrow API costs schema/version design and dedicated, action-specific adapters.

**Risk and evidence:** a consumer might treat loaded instructions as executable authority, or treat catalog validation as CSV acceptance. `2-C` motivates the narrow catalog interface; `1-C` supplies a review/status precedent; `6-D/6-T` separate feature acceptance from catalog contracts. For new integrations, require approved interfaces before adapters, per the [ADF constitution](https://github.com/alfredo-petri/ai-dev-framework/blob/b8a108d153a7067eac866430ded77545b03d2e36/constitution.md#L34-L48).

## D04 — Permissions and human control

**Adapt:** scope reads to the selected catalog/workspace and make catalog operations read-only by default. For later mutating actions, define what may change, who authorizes it, and how the server checks authorization against the exact action and artifact revision before performing it. The client presents review and preserves the operator's choice; the maintainer grants approval. Refusal blocks that revision, and a failed test blocks review completion until fresh evidence exists.

**Alternatives and cost:** rely on prompt instructions alone (lowest implementation cost, with no independent gate), or permit broad client/workspace access (more integration flexibility, higher policy and audit cost). Narrow scopes and revision-bound decisions require policy checks, denial/stale-approval cases, and evidence retention.

**Risk and evidence:** generated frontmatter is not proof of runtime isolation and an approval status cannot govern actions outside its enforcement path. `B-D`, `1-C`, `4-D/4-T`, and `14-D/14-C` distinguish instructions, guard logic and runtime assumptions. Verify deny-by-default and rejection of missing, refused or stale approval before claiming enforcement; C2–C5 of the fixture define observable outcomes.

## D05 — Compatibility and migration

**Keep** the existing entry points while introducing the catalog; **adapt** descriptor-style capability mapping only where an actual client difference requires it. Inventory owned files, aliases, symlinks, marker blocks and personalized or unknown files. Treat a pre-existing managed-path collision as a migration case requiring review, preservation or an explicit diagnostic, not as permission to overwrite personal changes.

**Alternatives and cost:** clean cutover is simpler to maintain but would break existing names and installed paths; indefinitely maintaining all old and new artifacts duplicates support work. A bounded compatibility layer costs a migration manifest, install/repair tests with prior layouts, platform coverage and an eventual deprecation decision.

**Risk and evidence:** `B-O` observed overwrite of a fixture note in the exact Cursor rule path and incomplete project cleanup; `3-C/3-T` support testing canonical and copy layouts, stale links and path conflicts; `4-D/4-T` show the value and limits of parity fixtures. Promote a client/platform pair to supported only after configuration generation **and** observed activation; keep unverified pairs explicitly labeled.

## D06 — Orchestration ownership

**Keep** single-agent execution as the default for simple changes, with the human review gates. **Adapt** explicit assignments and evidence handoffs for independent work. **Discard** bundling a tmux/worktree launcher into the initial MCP server and using process state as an approval or completion signal.

| Owner | Proposed responsibility |
|---|---|
| Client | Choose single-agent, sequential or parallel work according to contract stability and dependencies; present review; invoke only approved adapters and attach artifacts to their revisions. Local worker isolation remains a client implementation choice. |
| MCP server | Return bounded, typed evidence and status for supported actions. For any later stateful action, enforce the server-side gate described in D04. Do not infer a passing check from a launch or pane state. |
| Maintainer | Approve the contract/plan and any privileged scope; review the final evidence and decide whether to integrate. |

**Alternatives and cost:** remain single-agent always (simple and cheap, but no separate ownership when fronts genuinely diverge); implement a server-managed executor (durable process state and a unified interface, at the cost of worker lifecycle, cleanup and containment). Explicit handoffs without a server executor cost a small status/evidence contract and duplicate-work prevention.

**Risk and evidence:** unsafe or stale synthesis can undo work even if both workers ran. `14-D/14-C/14-T` support role/launcher separation and partial setup cleanup, not automatic test recovery or merge. `CSV-O` shows how an integration check can identify the serialization front without invalidating the selection evidence. Resume only affected work and revalidate the whole current output.

## D07 — Distribution, update and recovery (E08 input)

**Adapt:** evaluate versioned local artifacts and a reproducible install manifest with named ownership. Keep npm and the current CLI as the comparison point; distinguish update checking from applying artifacts. Evaluate preserving the previous known-good generation, detecting local edits before replace, and a bounded reinstall or restore procedure. E08 owns the channel and final update contract.

**Alternatives and cost:** keep the npm latest plus offline reapply model unchanged (low cost, weak rollback story); package independently by client (more native delivery, more version skew); or use versioned artifacts plus ownership and recovery metadata (more storage and migration design, better reproducibility). Test install, reapply, interrupted update and restoration separately before asserting recovery.

**Risk and evidence:** updates can leave a mix of old wrappers and new content, overwrite local changes or appear healthy while an artifact is missing. `B-U/B-O` show the split between lookup, apply and sampled offline repair; `3-U/3-T` show layout-preserving refresh and scoped relink cases; `5-C/5-T` support considering verifiable generated output; `6-T` motivates catalog schema compatibility checks. No source establishes end-to-end rollback for ADF.

## Integration and versioning

The maintainer should confirm D01–D07, especially initial clients and transports, permitted tools and actions, and the compatibility commitment, before E03/E08 translate these recommendations into contracts or implementation. Review open evidence gaps as part of that decision.

[CLAUDE.md](https://github.com/alfredo-petri/ai-dev-framework/blob/b8a108d153a7067eac866430ded77545b03d2e36/CLAUDE.md#L47-L56) calls for a patch bump, a matching changelog entry and a README update for documentation changes in a release. ADF-3 contains research Markdown only; [`package.json`'s package file list](https://github.com/alfredo-petri/ai-dev-framework/blob/b8a108d153a7067eac866430ded77545b03d2e36/package.json#L8-L22) has no `docs/` entry. This stage leaves the release files unchanged and creates no release, tag or merge. Before integrating, the maintainer must decide whether to accept the research without a release or bundle it with a later coordinated release. The [publish workflow](https://github.com/alfredo-petri/ai-dev-framework/blob/b8a108d153a7067eac866430ded77545b03d2e36/.github/workflows/npm-publish.yml#L3-L65) runs on pushes to `master`; it can publish and tag an unpublished version when the changelog/README gates pass. Review the version and workflow conditions before any integration into `master`.
