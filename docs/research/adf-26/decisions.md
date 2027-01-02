# ADF-26 — Codex adapter: contract-only decision

This record documents why the Codex CLI adapter ships **contract-only** and how
to unblock it.

## Goal

Delegate the same isolated assignment to a second assistant (Codex CLI, non-interactive)
using the shared proposal/report contract extracted from the OpenCode path, while
keeping the independent verifier, minimal scope and human approval unchanged.

## Verified Codex controls (docs reviewed 2027-01-02, Codex CLI 0.180.0)

- `codex exec` runs non-interactively; the prompt is read from stdin with `-`.
- `--sandbox read-only` (default) plus `--ask-for-approval never` removes approval prompts.
- `-c features.shell_tool=false` disables command-execution tools.
- `-c web_search=disabled` disables the hosted web-search tool.
- `--ephemeral` avoids persisting session rollout files.
- `--skip-git-repo-check` permits a disposable, non-Git working directory.
- An isolated `CODEX_HOME` hides host configuration and cached credentials.
- `CODEX_API_KEY` provides programmatic authentication without a host login.
- On Linux the sandbox relies on `bwrap` (or a bundled helper with unprivileged user namespaces).

## The gap

No documented control prevents the agent from **reading host files** that the
operating-system user can read. The read-only sandbox confines writes and command
network access, but the built-in file inspection and (read-only) command tools can
still reach files outside the disposable home. This is not equivalent to OpenCode's
proposal-only profile, where every tool is denied by configuration.

## Decision

Until a real client smoke test proves otherwise, `codex` remains `contract-only`:

- `create_workflow` refuses any agent task that resolves to a `codex` adapter,
  before a signature exists.
- `dispatch_subagent` keeps a second barrier and refuses too.
- Nothing re-routes a refused task to another adapter, and no policy field,
  environment variable or MCP parameter enables Codex in this version.

The contract itself is exercised by controlled executables in
`test/adapters.test.js` (valid proposal with an independent verifier, invalid
output, out-of-scope edit, timeout, cancellation and retry). No Codex client is
installed and no provider is contacted.

## Evidence matrix

| Tier | Status |
| --- | --- |
| Simulated (controlled executables, CI) | Done — `test/adapters.test.js` |
| Smoke with an installed Codex client | Not done — no client installed, none installed here |
| Real provider | Not done — no credentials, not authorized |

## To unblock

Run a smoke test on a disposable profile with a real Codex client, confirm that the
above controls prevent reading files outside the assignment, record the version and
the result, then flip `FAMILIES.codex.contractOnly` and update this record and the docs.
