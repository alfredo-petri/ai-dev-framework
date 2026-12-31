<img src="docs/mark.svg" alt="Two branches meet beneath the A of AI Dev Framework" width="76" height="76">

# AI Dev Framework

Find the right engineering skill for a change, divide work across clear file boundaries, and check the evidence before a human integrates it.

The local [Model Context Protocol](https://modelcontextprotocol.io/) server in this checkout exposes 27 catalog entries and five read-only tools. It does not launch workers, modify your repository, contact a model provider or approve changes. Your client controls execution.

## Try a change that fails review

From this checkout, with **Node.js 22.12+** and npm (native CLI only: Node.js 18+):

```sh
npm ci --ignore-scripts --include=optional
npm run demo
```

The [CSV example](examples/csv.js) starts a real stdio client and server. A proposed export misses a filter and is rejected. The revised plan splits selection and encoding into independent tasks. A failing quote check blocks the handoff. After correction, the result is `ready-for-human-review`. Revoking the decision blocks it again. Decisions and worker reports are fixtures, not credentials or evidence of a real review.

## Connect an MCP client

With Node.js 22.12+ and npm, use the [versioned npm package](https://www.npmjs.com/package/@alfredo-petri/ai-dev-framework/v/1.10.0) directly. Example for stdio clients using `mcpServers`:

```json
{
  "mcpServers": {
    "ai-dev-framework": {
      "command": "npx",
      "args": ["-y", "@alfredo-petri/ai-dev-framework@1.10.0", "mcp"]
    }
  }
}
```

The first run downloads the package. No `install` or `link` command is required for MCP. For offline use, run `npm install --save-exact --include=optional @alfredo-petri/ai-dev-framework@1.10.0` first, then configure the client to run `node` with the absolute path to `node_modules/@alfredo-petri/ai-dev-framework/bin/cli.js` followed by `mcp`. To disconnect, stop the server and remove the client entry.

- **`search_skills`** — Send `{"query":"risk matrix"}` or `{}` to discover matching names, families and descriptions.
- **`load_skill`** — Request `{"name":"ai-df-skill-build-risk-matrix"}` to read one document by ID.
- **`get_skill_details`** (1.11.0+) — Send `{"name":"build-risk-matrix"}` to receive the complete skill, metadata, section index, related catalog entries and the full report template together.
- **`plan_change`** — Send the change type, revision, contract flag and tasks to get ordered waves, roles and review checkpoints.
- **`review_handoff`** — Supply a plan, decision, revision and reports to identify missing work, blockers or readiness for review.

The 1.10.0 example above supports the four original tools. To try `get_skill_details` from this checkout after `npm ci`, use `"command": "node"` and `"args": ["/absolute/path/to/ai-dev-framework/bin/cli.js", "mcp"]` in your client.

See [workflow contracts](docs/workflows.md) for exact inputs and failure cases. `load_skill` also returns links to referenced support documents. Read them on demand with `resources/read`. Skill bodies preserve their original language. Metadata and tool descriptions are in English.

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
| `install` / `install --backup-legacy` | Install the catalog or preserve an unmanaged 1.9.1 home before migration |
| `link <agent>` / `inject <ide>` | Write native skills or project instructions |
| `status` / `check-update` | Inspect local state or check npm |
| `update` / `update --offline` | Update globally or reapply installed files |
| `uninstall` | Remove unmodified managed global files |

Read [migration and rollback](docs/migration.md) before upgrading a previous install. See the [complete CLI and slash-command reference in Portuguese](docs/cli.pt-BR.md).

## Evidence

- [Architecture and distribution decisions](docs/workflows.md) · [Comparison and measurements](docs/comparison.md)
- [Seven-project benchmark](docs/research/adf-3/benchmark.md) · [CSV walkthrough](docs/research/adf-3/reproduction.md) · [Design alternatives](docs/research/adf-3/decisions.md)
- [MCP integration tests](test/mcp.test.js) · [CLI isolation tests](test/cli.test.js) · [Package CI](.github/workflows/quality.yml)
- `npm test` runs isolated tests. `npm run benchmark` measures local client/server exchanges without a model.

## CI and releases

PR checks cover the native CLI on Node 18 and the full catalog, SDK and packaged demo on Node 22.12 and 24. The [release workflow](.github/workflows/npm-publish.yml) runs only on `master` for a matching `chore(release): vX.Y.Z` commit. It uses [npm trusted publishing](https://docs.npmjs.com/trusted-publishers/) with GitHub Actions OIDC and verifies the changelog and npm source commit before completing a tag and GitHub Release. On a partial failure, inspect the registry and rerun the original job. Stop on conflicting provenance. Never repoint a tag or reuse a version; pin the previous good package while preparing a correction.

## License

[MIT](LICENSE). Third-party projects referenced in the analysis retain their own licenses.
