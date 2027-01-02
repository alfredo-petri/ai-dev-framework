<img src="docs/mark.svg" alt="Two branches meet beneath the A of AI Dev Framework" width="76" height="76">

# AI Dev Framework

Find the right engineering skill for a change, divide work across clear file boundaries, and check the evidence before a human integrates it.

The local [Model Context Protocol](https://modelcontextprotocol.io/) server exposes 27 prompts, 23 reference documents and six read-only tools by default. An [opt-in execution runtime](docs/runtime.md) adds signed checks, recoverable workflows, named OpenCode adapters and framework updates — 20 tools when it is enabled. Without it, the server does not launch workers, modify your repository or contact a model provider.

**Upgrading from 1.x?** Version 2 requires Node.js 22.12+ and an MCP client. If the legacy updater failed during native refresh, the package may already be installed. See the [optional read-only check and manual rollback](docs/migration.md) before retrying.

## Try a change that fails review

From this checkout, with **Node.js 22.12+** and npm:

```sh
npm ci --ignore-scripts
npm run demo
```

The [CSV example](examples/csv.js) starts a real stdio client and server. A proposed export misses a filter and is rejected. The revised plan splits selection and encoding into independent tasks. A failing quote check blocks the handoff. After correction, the result is `ready-for-human-review`. Revoking the decision blocks it again. Decisions and worker reports are fixtures, not credentials or evidence of a real review.

## Connect an MCP client

### Check the connection before editing settings

From this checkout with Node.js 22.12+ and `npm ci --ignore-scripts`, pick **one** command. The [connection example](examples/connect.js) is a temporary MCP client. It prints a configuration only after it connects, finds `ai-df-skill-write-tests`, loads the document and disconnects.

| Goal | Command |
| --- | --- |
| OpenCode 2, local package | `node examples/connect.js opencode` |
| Client with `mcpServers`, local package | `node examples/connect.js mcpServers` |
| Check a published package instead | `node examples/connect.js opencode --pin 2.4.0` |
| Check a [supervised policy](docs/runtime.md) | `node examples/connect.js mcpServers --runtime /absolute/path/to/policy.json` |

Either client accepts both options. The default check is offline and read-only: no Git, SQLite, project files or client settings are needed. `--pin` checks the exact 2.x.y release on the public npm registry and runs it with `npx` in a temporary directory with a fresh cache. The generated `npx` command will use your client's environment when you connect later.

Only `--runtime` opens local SQLite state and checks the policy's file count, without reading file contents, requesting a signature or running a workflow. Use a POSIX host, Git on `PATH` and Node 22.13+ with SQLite. On 22.12 the example adds `--experimental-sqlite` for local packages only.

1. Read the report on stderr: server version, scope, tool count, advertised capabilities and elapsed time to the first skill. `setup/connect: 1/1` means this SDK check succeeded. It does not test your editor or a model.
2. Copy **only the `adf` entry** from the JSON on stdout into the matching section below. Keep other integrations. If the name already exists, compare the commands before replacing it or choose another name. Keep the checkout in place for local commands.
3. Restart the connection in your client. If prompts are hidden, call `search_skills` with `{"query":"write-tests"}`, then `load_skill` with `{"name":"ai-df-skill-write-tests"}`. To disconnect, stop the server and remove only the entry you added.

On `setup/connect: 0/1`, no configuration is printed. Check the release number or omit `--pin` for offline use. For a failed handshake, check the executable paths and dependencies. For supervised mode, verify the external policy, reviewer public key and runtime state permissions. Correct the problem and repeat the same check. The example never edits a client profile.

### Configure manually

Use the [npm package](https://www.npmjs.com/package/@alfredo-petri/ai-dev-framework) over stdio. Pin a published version in the client. Example for clients using `mcpServers`:

```json
{
  "mcpServers": {
    "ai-dev-framework": {
      "command": "npx",
      "args": ["-y", "@alfredo-petri/ai-dev-framework@2.4.0", "mcp"]
    }
  }
}
```

The first run downloads the package into npm's cache. For a checkout or an offline installation, run `npm ci --ignore-scripts` in the checkout or `npm install --save-exact @alfredo-petri/ai-dev-framework@2.4.0` in a separate directory while online. Configure the client to run `node` with the absolute path to the package's `bin/cli.js` followed by `mcp`. To disconnect, stop the server and remove the client entry.

For [OpenCode 2](https://opencode.ai/docs/mcp-servers), put the following in the project's `opencode.json`, merging it with existing settings:

```json
{
  "mcp": {
    "servers": {
      "adf": {
        "type": "local",
        "command": ["npx", "-y", "@alfredo-petri/ai-dev-framework@2.4.0", "mcp"]
      }
    }
  }
}
```

### Choose a procedure

The server sends discovery instructions at initialization. Each of the 17 skills, five agents and five subagents has an MCP prompt with its [catalog ID](bin/catalog.js). Select `ai-df-skill-write-tests` to load its full guidance. Shortcut visibility and spelling depend on the client: OpenCode uses `/adf:ai-df-skill-write-tests` for the server above. A prompt supplies text; it grants no permissions.

If the client only exposes tools, ask it to find a procedure and read the matching document:

- **`search_skills`** — Send `{"query":"risk matrix"}` or `{}` to discover matching names, families and descriptions.
- **`recommend_skills`** (2.2.0+) — Send `{"request":"Corrija o erro no cálculo do frete"}` in English or Portuguese. Add `context` and `technologies` if they help. The result ranks up to three entries with reasons, or asks a question when the request is ambiguous. It uses only the text you send and [fixed local rules](docs/workflows.md#recommend-a-skill-from-a-request).
- **`load_skill`** — Request `{"name":"ai-df-skill-build-risk-matrix"}` to read one document by ID.
- **`get_skill_details`** (1.12.0+) — Send `{"name":"build-risk-matrix"}` to receive the complete skill, metadata, section index, related catalog entries and the full report template together.
- **`plan_change`** — Send the change type, revision, contract flag and tasks to get ordered waves, roles and review checkpoints.
- **`review_handoff`** — Supply a plan, decision, revision and reports to identify missing work, blockers or readiness for review.

See [workflow contracts](docs/workflows.md) for exact inputs and failure cases. `load_skill` also returns links to referenced support documents. Read them on demand with `resources/read`. Skill bodies preserve their original language. Metadata and tool descriptions are in English.

## Run a supervised workflow

For a guided review without manual OpenSSL commands, use the [offline reviewer](docs/runtime.md#guided-review-without-openssl) on a separate trusted device. The reviewer inspects one exported decision, confirms the action and returns a detached signature. Never give the assistant a private key.

On a POSIX host with Node 22.13+ and Git, [configure a policy and an independent signer](docs/runtime.md) before starting `npx -y @alfredo-petri/ai-dev-framework@2.4.0 mcp --runtime /absolute/path/to/policy.json`. No execution tools are registered without this option.

| Goal | Additional MCP tools |
|---|---|
| Inspect permitted text and prepare reports | `inspect_files`, `search_codebase`, `emit_structured_output` |
| Persist a plan and recover its progress | `create_workflow`, `get_workflow_status`, `resume_workflow`, `cancel_workflow` |
| Authorize and verify an action | `request_approval`, `run_command`, `dispatch_subagent`, `validate_handoff` |
| Verify an adapter before deciding | `check_adapter` |
| Keep the framework current | `search_update`, `update_framework` |

The runtime returns proposed changes for human integration. Update tools compare the running version, the package at the operator's prefix and npm. They do not rewrite a client's pinned command. The OpenCode delegation adapter is tested with the real OpenCode 2.4.2 process and a fake local provider, [not yet with a live model](https://github.com/alfredo-petri/ai-dev-framework/blob/master/docs/research/adf-25/report.md). Try it with `node examples/delegate.js`.

**The Codex adapter is not supported for real use.** It ships contract-only: delegation is refused with guidance, and nothing re-routes the task to another adapter. See [the decision record](docs/research/adf-26/decisions.md) and configure a Codex adapter only after a verified smoke test.

**Delegating with 2.2.0 or earlier?** Upgrade first. OpenCode sends the assignment a second time to create a title, possibly to another model.

**Before delegating with 2.1.0 or later**, review the [task's input scope](docs/runtime.md#choose-what-leaves-the-project). For example, `files: ["csv.js"]` allows a proposal for that file. To supply a read-only dependency, add `readFiles: ["schema.txt"]` and allow both paths in the operator's `opencode.files`. Check the outgoing bytes, model and verifier scope before signing. **The 2.0.0 adapter sends all policy files**; reconnect to 2.1.0 or later before relying on task-level limits.

### Server and operator commands

| Command | Purpose |
| --- | --- |
| `mcp` | Start the local stdio server |
| `mcp --runtime FILE` | Enable the [policy-bound runtime](docs/runtime.md) |
| `review FILE ID [approve\|reject\|revoke] [SIGNATURE]` | Export a decision or verify and import its detached signature |
| `review FILE metrics` | Print local daily aggregates |

## Evidence

- [2.0.0 launch kit: demo script, artwork and sources](https://github.com/alfredo-petri/ai-dev-framework/tree/master/docs/launch)
- [Architecture and distribution decisions](docs/workflows.md) · [Comparison and measurements](docs/comparison.md)
- [Seven-project benchmark](docs/research/adf-3/benchmark.md) · [CSV walkthrough](docs/research/adf-3/reproduction.md) · [Design alternatives](docs/research/adf-3/decisions.md)
- [MCP integration tests](https://github.com/alfredo-petri/ai-dev-framework/blob/master/test/mcp.test.js) · [Package CI](https://github.com/alfredo-petri/ai-dev-framework/actions/workflows/quality.yml)
- [Compare work with and without the framework](docs/evaluation.md): local protocol, form and report. No field results yet.
- `npm test` runs isolated tests. `npm run benchmark` measures local client/server exchanges without a model.

## CI and releases

PR checks cover the catalog, prompts, SDK, runtime, packaged connection check and demo on Node 22.12 and 24. The [release workflow](https://github.com/alfredo-petri/ai-dev-framework/actions/workflows/npm-publish.yml) runs only on `master` for a matching `chore(release): vX.Y.Z` commit. It uses [npm trusted publishing](https://docs.npmjs.com/trusted-publishers/) with GitHub Actions OIDC and verifies the changelog, then waits up to 15 minutes for npm to serve the package and checks its source commit before completing a tag and GitHub Release. On a partial failure, inspect the registry and rerun the original job. Stop on conflicting provenance. Never repoint a tag or reuse a version; pin the previous good package while preparing a correction.

## License

[MIT](LICENSE). Third-party projects referenced in the analysis retain their own licenses.
