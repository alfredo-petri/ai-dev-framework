<img src="docs/mark.svg" alt="Two branches meet beneath the A of AI Dev Framework" width="76" height="76">

# AI Dev Framework

Find the right engineering skill for a change, divide work across clear file boundaries, and check the evidence before a human integrates it.

The local [Model Context Protocol](https://modelcontextprotocol.io/) server exposes 27 catalog entries and five read-only tools by default. An [opt-in execution runtime](docs/runtime.md) adds signed checks, recoverable workflows, OpenCode delegation and framework updates. Without it, the server does not launch workers, modify your repository or contact a model provider.

## Try a change that fails review

From this checkout, with **Node.js 22.12+** and npm (native CLI only: Node.js 18+):

```sh
npm ci --ignore-scripts --include=optional
npm run demo
```

The [CSV example](examples/csv.js) starts a real stdio client and server. A proposed export misses a filter and is rejected. The revised plan splits selection and encoding into independent tasks. A failing quote check blocks the handoff. After correction, the result is `ready-for-human-review`. Revoking the decision blocks it again. Decisions and worker reports are fixtures, not credentials or evidence of a real review.

## Connect an MCP client

With Node.js 22.12+ and npm, use the [versioned npm package](https://www.npmjs.com/package/@alfredo-petri/ai-dev-framework/v/1.12.1) directly. Example for stdio clients using `mcpServers`:

```json
{
  "mcpServers": {
    "ai-dev-framework": {
      "command": "npx",
      "args": ["-y", "@alfredo-petri/ai-dev-framework@1.12.1", "mcp"]
    }
  }
}
```

The first run downloads the package. No `install` or `link` command is required for MCP. For offline use, run `npm install --save-exact --include=optional @alfredo-petri/ai-dev-framework@1.12.1` first, then configure the client to run `node` with the absolute path to `node_modules/@alfredo-petri/ai-dev-framework/bin/cli.js` followed by `mcp`. To disconnect, stop the server and remove the client entry.

- **`search_skills`** — Send `{"query":"risk matrix"}` or `{}` to discover matching names, families and descriptions.
- **`load_skill`** — Request `{"name":"ai-df-skill-build-risk-matrix"}` to read one document by ID.
- **`get_skill_details`** (1.12.0+) — Send `{"name":"build-risk-matrix"}` to receive the complete skill, metadata, section index, related catalog entries and the full report template together.
- **`plan_change`** — Send the change type, revision, contract flag and tasks to get ordered waves, roles and review checkpoints.
- **`review_handoff`** — Supply a plan, decision, revision and reports to identify missing work, blockers or readiness for review.

See [workflow contracts](docs/workflows.md) for exact inputs and failure cases. `load_skill` also returns links to referenced support documents. Read them on demand with `resources/read`. Skill bodies preserve their original language. Metadata and tool descriptions are in English.

## Run a supervised workflow

On a POSIX host with Node 22.13+ and Git, [configure a policy and an independent signer](docs/runtime.md) before starting `npx -y @alfredo-petri/ai-dev-framework@1.12.1 mcp --runtime /absolute/path/to/policy.json`. No execution tools are registered without this option.

| Goal | Additional MCP tools |
|---|---|
| Inspect permitted text and prepare reports | `inspect_files`, `search_codebase`, `emit_structured_output` |
| Persist a plan and recover its progress | `create_workflow`, `get_workflow_status`, `resume_workflow`, `cancel_workflow` |
| Authorize and verify an action | `request_approval`, `run_command`, `dispatch_subagent`, `validate_handoff` |
| Keep the framework current | `search_update`, `update_framework` |

The runtime returns proposed changes for human integration. The update tools distinguish the running process, installed package and managed catalog. They do not rewrite a client's pinned command. The OpenCode adapter is tested against a protocol fixture, not yet against a live model.

## Native CLI integrations

The CLI can still write local instructions for Claude Code, Codex, Copilot, Gemini, OpenCode and Antigravity. Use only the integrations you want. For a clean, disposable home:

```sh
node bin/cli.js install
node bin/cli.js link codex
node bin/cli.js status
```

### Available commands · Comandos disponíveis

| Command | Purpose |
| --- | --- |
| `mcp` | Start the local stdio server |
| `mcp --runtime FILE` | Enable the [policy-bound runtime](docs/runtime.md) |
| `review FILE ID [approve\|reject\|revoke] [SIGNATURE]` | Export a decision or verify and import its detached signature |
| `review FILE metrics` | Print local daily aggregates |
| `install` / `install --backup-legacy` | Install the catalog or preserve an unmanaged 1.9.1 home before migration |
| `link <agent>` / `inject <ide>` | Write native skills or project instructions |
| `status` / `check-update` | Inspect local state or check npm |
| `update` / `update --offline` | Update globally or reapply installed files |
| `update --offline --linked-only` | Refresh the catalog and previously linked global integrations |
| `uninstall` | Remove unmodified managed global files |

Read [migration and rollback](docs/migration.md) before upgrading a previous install. See the [complete CLI and slash-command reference in Portuguese](docs/cli.pt-BR.md).

## Evidence

- [Architecture and distribution decisions](docs/workflows.md) · [Comparison and measurements](docs/comparison.md)
- [Seven-project benchmark](docs/research/adf-3/benchmark.md) · [CSV walkthrough](docs/research/adf-3/reproduction.md) · [Design alternatives](docs/research/adf-3/decisions.md)
- [MCP integration tests](test/mcp.test.js) · [CLI isolation tests](test/cli.test.js) · [Package CI](.github/workflows/quality.yml)
- `npm test` runs isolated tests. `npm run benchmark` measures local client/server exchanges without a model.

## CI and releases

PR checks cover the native CLI on Node 18 and the full catalog, SDK and packaged demo on Node 22.12 and 24. The [release workflow](.github/workflows/npm-publish.yml) runs only on `master` for a matching `chore(release): vX.Y.Z` commit. It uses [npm trusted publishing](https://docs.npmjs.com/trusted-publishers/) with GitHub Actions OIDC and verifies the changelog, then waits up to 15 minutes for npm to serve the package and checks its source commit before completing a tag and GitHub Release. On a partial failure, inspect the registry and rerun the original job. Stop on conflicting provenance. Never repoint a tag or reuse a version; pin the previous good package while preparing a correction.

## License

[MIT](LICENSE). Third-party projects referenced in the analysis retain their own licenses.
