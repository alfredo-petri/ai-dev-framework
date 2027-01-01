# Workflow contracts

This page describes the **default read-only server**. The catalog, dependency planner and handoff checker are separate from the transport. A plain `mcp` session exposes only metadata, packaged documents and deterministic checks. See [the optional runtime](runtime.md) for durable workflows, signed decisions, executable tools and maintenance.

## Client and discovery contract

The [example client](../examples/client.js) and server use the required `@modelcontextprotocol/sdk` 1.32.3 over stdio (preferred wire revision `2025-11-25`). Use Node 22.12+; the SDK's HTTP adapter raises the runtime floor even though this server opens no listener. Reconnect after replacing the package. When version negotiation returns an unsupported version, the client must disconnect.

`initialize` returns `instructions` for choosing a procedure. `prompts/list` advertises the same 27 IDs and descriptions as an empty `search_skills` query. Send `{"name":"ai-df-skill-write-tests"}` to `prompts/get` without arguments. It returns one user text message with exactly the Markdown from `load_skill`. The server performs no action on retrieval. Clients decide how to present prompts and instructions.

`tools/list` advertises each input schema. `search_skills` matches all whitespace-separated English terms without ranking or automatic activation. `load_skill` accepts one exact name and returns Markdown plus matching support URIs. Use `resources/list` for the 23 bundled reference documents and `resources/read` for one exact URI, e.g. `adf://catalog/templates/report-template.md`. Tool guides such as `tools/run-command.md` are text. No tool executes them. Unknown resources are denied. An unavailable entry requires repair of the installed package, not access to the caller's workspace. The demo uses no external client credentials.

## Recommend a skill from a request

`recommend_skills` accepts the request as written in English or Portuguese (up to 1,000 characters), optional `context` (2,000) and up to 16 `technologies`:

```json
{"request":"Escreva testes para o serviço de pagamento","technologies":["Vitest"]}
```

| `status` | Meaning | Next step |
|---|---|---|
| `recommended` | One entry is clearly ahead. | Call `load_skill` with the first `name`. |
| `ambiguous` | Entries are close, a signal is missing, or the context excludes what the request asks for. | Show `question` and the alternatives to the user. |
| `no-match` | No engineering procedure fits. | Continue without the catalog. |

`recommendations` holds up to three entries in order. `reasons` quotes the matching words, `missing` names the signals that would confirm the entry, and `conflicts` lists what the context excludes. Technologies only order equal candidates; unrecognized ones appear in `unusedTechnologies`. A negation such as "do not write tests" or "sem testes" excludes that signal until the end of its clause.

The [rules](../bin/recommend.js) are a fixed word list. No model is called, no project file is read and nothing is stored. A recommendation never authorizes an action. Unusual wording can miss, so `search_skills` remains available for literal English keywords.

### Measured on labeled requests

Run `node examples/recommend.js` to reproduce `catalog/recommend`. The [cases](../examples/recommend-cases.json) are split into development requests, used to write the rules, and evaluation requests, written beforehand and not used for tuning. First evaluation run, 2027-01-01:

| Evaluation set | Correct first choice | Undue recommendation |
|---|---|---|
| `recommend_skills`, request as written | 18/20 | 0/8 |
| `search_skills`, request as written | 0/20 | 0/8 |
| `search_skills`, English keywords chosen by the maintainer | 9/20 | 1/8 |

The two misses were abstentions: one ambiguous, one without a match. `search_skills` does not rank, so only a single hit counts as its first choice. The same maintainers wrote the cases and the rules, so this small synthetic set is optimistic. It detects regressions; it does not estimate accuracy in real use. If evaluation cases are ever used to change the rules, move them to development and write new ones.

## Inspect a skill in one request

Call `get_skill_details` with a short name or exact public ID. A leading slash is optional. For example, these inputs select the same skill:

```json
{"name":"write-tests"}
```

```json
{"name":"/ai-df-skill-write-tests"}
```

The result contains `name`, `shortName`, `description`, `family`, package `version`, package-relative `file`, original `markdown` and a `sections` index with heading levels and one-based line numbers. `resources` includes the URI, relative file and complete Markdown of each directly referenced support document. For `write-tests` this includes `tools/run-command.md`; reading it does not run a command.

`references` lists catalog entries mentioned by this document; `referencedBy` lists entries that mention it. For example, `write-tests` mentions `build-risk-matrix` and is referenced by `test-engineer`. These are explicit references in the bundled text (inline identifiers and package paths outside fenced examples), not inferred prerequisites or a history of actual invocations. Related entries include metadata only, so circular links do not expand recursively. Look up a related ID separately to inspect its body.

The same lookup works for agents and subagents. Use `search_skills` for discovery when a name is unknown or ambiguous. The tool does not accept file paths, arbitrary URIs or execution flags. For a smaller response use `load_skill`.

## Plan

Call `plan_change` with a revision label, `feature`, `fix`, `improvement` or `component`, a `publicContract` boolean and 1–32 tasks. Each task declares a unique ID, one accountable owner, an acceptance condition, a list of relative file names it will write and optional prerequisite IDs. IDs use lowercase ASCII letters, digits and hyphens, starting with a letter (maximum 64 characters).

```json
{
  "revision": "csv-v2",
  "change": "feature",
  "publicContract": true,
  "tasks": [
    {"id":"select","owner":"analyst","files":["select.js"],"acceptance":"Filter and order rows"},
    {"id":"encode","owner":"developer","files":["csv.js"],"acceptance":"Escape embedded quotes"},
    {"id":"verify","owner":"reviewer","files":[],"after":["select","encode"],"acceptance":"Compare exact CSV"}
  ]
}
```

Expected waves: `[[ "select", "encode" ], [ "verify" ]]`. Unordered writers to the same declared file, cycles and missing prerequisites are rejected. File names are compared case-insensitively; no filesystem lookup is made. This cannot identify aliases or undeclared writes. The host must isolate workspaces, enforce permissions, decide parallelism and gather evidence. If there is only one worker, run each wave sequentially.

## Review

For `review_handoff`, send the complete plan plus these fields:

```json
{
  "decision":"approved",
  "decisionRevision":"csv-v2",
  "reports":[
    {"id":"select","owner":"analyst","revision":"csv-v2","outcome":"passed","evidence":"Filter fixture passed"},
    {"id":"encode","owner":"developer","revision":"csv-v2","outcome":"passed","evidence":"Serializer test passed"},
    {"id":"verify","owner":"reviewer","revision":"csv-v2","outcome":"failed","evidence":"Quoted comma split the column"}
  ]
}
```

The result identifies `verify` as failed. Return the defect to the encoder owner, rerun the combined check and replace the failed report. Use a fresh revision and approval when the plan changes. A missing, pending, rejected, stale or revoked decision cannot produce readiness. Cancelled work cannot satisfy a dependent. Duplicate and unknown reports are errors. Calls are stateless: retries with identical inputs return identical results. Disconnecting does not persist a queue or launch a background task.

**Trust boundary:** the decision, revision, owner and evidence are caller assertions. A client can misrepresent them. The server tests internal consistency, not identity, evidence authenticity or the actual repository. Bind decisions to immutable revisions and check live authorization in the system that performs a write. Never use the readiness result alone as permission to merge or publish.

## Distribution decision

| Option | Benefit | Trade-off |
|---|---|---|
| Existing npm package with local stdio | Direct version pinning, no hosted service | Local Node runtime and per-client configuration |
| Registry listing | Discoverable install instructions for clients that use that registry | Listing alone does not run a server or solve authentication |
| Hosted MCP service | Shared upgrades, clients need no local runtime | Requires tenant isolation, authentication, retention policy, monitoring and ongoing operations |

Use the existing npm package with a pinned version and local stdio. Defer a separate MCP registry listing until installation metadata and recovery are verified; revisit hosting only when shared execution justifies the operational cost.

### Delivery checks · 2026-12-31

- **Local:** use the [npm lockfile](https://docs.npmjs.com/cli/v11/configuring-npm/package-lock-json) for checkout builds; consumers should pin the package and retain their own lockfile. Initial installation requires a registry or a complete local cache. The installed stdio server runs offline as the local user. Only the release workflow needs a publishing credential. The maintainer pays for CI and maintenance; users provide compute. Restore the last verified package and client configuration to roll back.
- **Discovery:** the [MCP Registry](https://modelcontextprotocol.io/registry/about) describes packages or endpoints. Maintain ownership verification and version metadata separately; a stale listing must not override a client pin. Check the package before publishing a listing, then verify discovery from a clean client.
- **Remote:** [Streamable HTTP](https://modelcontextprotocol.io/specification/2025-11-25/basic/transports) would require a compatible client, network access, server operations and an [authorization design](https://modelcontextprotocol.io/specification/2025-11-25/basic/authorization). Plans and evidence would leave the device. Roll back the deployed service and its schema together. No hosted endpoint is offered.
- **Clients:** SDK integration tests exercise all six tools, prompts and resource reads. [VS Code](https://code.visualstudio.com/docs/copilot/customization/mcp-servers) uses `servers` in `mcp.json`; [Claude Code](https://code.claude.com/docs/en/mcp) supports local stdio. These are documented setup options, not live certification.

For each release, verify `npm ci --ignore-scripts`, `npm test`, tarball installation, demo, denied reads and [rollback](migration.md). After publication, compare the registry's `gitHead` with the Git tag and run the demo from a fresh npm installation.
