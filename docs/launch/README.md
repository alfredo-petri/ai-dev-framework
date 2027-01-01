# Launch kit · AI Dev Framework v2.0.0

**Draft for the maintainer.** Choose one text, attach the square card and add the matching alt text. Review the message and links before sharing. This kit describes [release 2.0.0](https://github.com/alfredo-petri/ai-dev-framework/releases/tag/v2.0.0), not later work on `master`.

## LinkedIn draft

I asked for three CSV columns. One comma gave me four.

The description was `Gift, "blue"`. The export included the right records, but the code split that description across two fields. In the AI Dev Framework demo, the failed check blocks the handoff even though both implementation tasks report success.

That’s the question I wanted to explore when I compared seven open-source projects: what evidence should an AI assistant bring back before I review a change?

I built AI Dev Framework v2.0.0 around a local Model Context Protocol (MCP) server. The catalog now lives behind MCP. I can find a procedure, split a change into tasks and check their reports against the same revision without installing skills into each assistant.

The server starts read-only. If I enable supervised execution, a reviewer signs each execution request outside the assistant. Fixing the CSV gets the proposal to human review. I still decide whether to integrate it.

The demo runs real MCP exchanges and a local CSV comparison using synthetic data and simulated decisions. You can reproduce it without a model account.

What check would you add before accepting an AI-assisted change?

https://github.com/alfredo-petri/ai-dev-framework/tree/v2.0.0#try-a-change-that-fails-review

## Short version

One comma turned three CSV columns into four. Both tasks reported success, but a failed check blocked the handoff. Try the AI Dev Framework v2.0.0 demo: a local MCP server, synthetic records and a decision that stays with the reviewer.

https://github.com/alfredo-petri/ai-dev-framework/releases/tag/v2.0.0

## First connection

With Node.js 22.12+ and npm, configure a local stdio server in your MCP client. Use the [client examples](https://github.com/alfredo-petri/ai-dev-framework/tree/v2.0.0#connect-an-mcp-client) to merge this command into the existing settings:

```sh
npx -y @alfredo-petri/ai-dev-framework@2.0.0 mcp
```

Expect **27 prompts, 23 resources and 5 read-only tools**. If the client hides prompts, call `search_skills` with `{"query":"risk matrix"}`, then `load_skill` with `{"name":"ai-df-skill-build-risk-matrix"}`. Upgrading from 1.x? Back up your settings, reconnect and [check the migration guide](https://github.com/alfredo-petri/ai-dev-framework/blob/v2.0.0/docs/migration.md) before removing old files. Version 2 does not clean them up automatically.

The optional `mcp --runtime POLICY` mode exposes **18 tools in total**. It needs a separate policy and an independent reviewer. Execution requires a signed decision for the specific action. The 2.0.0 delegation adapter can send all policy files; keep the demo in read-only mode.

## 45-second demo

Prepare a clean checkout of `v2.0.0` with `npm ci --ignore-scripts`. Show only the synthetic example and its output. Crop out personal paths, account information and terminal history.

1. **0–10 s:** Show the card. “We need three columns and only ready records. That comma belongs inside the description.”
2. **10–20 s:** Run `npm run demo`. Point at `skill`, `resource` and `waves`. “The first plan missed the filter. We reject it. The next plan splits selection and encoding, then checks both together.”
3. **20–35 s:** Zoom in on `failed.blockers`, then `output`. “Both tasks reported success. The local byte comparison caught the broken row. Quoting the field and doubling the inner quotes fixes it.”
4. **35–45 s:** Show `corrected.status` and `revoked.status`. “The proposal is ready for human review. Revoking the simulated decision blocks it again. This demo never executes an agent.”

## Artwork and alt text

![AI Dev Framework v2.0.0. Filtering ready rows and escaping quotes lead to one CSV check. The unescaped row is blocked; the corrected row is ready for human review.](handoff.png)

| Use | PNG export | Editable source | Alt text |
| --- | --- | --- | --- |
| Social card | [1200 × 1200](handoff.png) | [SVG](handoff.svg) | AI Dev Framework v2.0.0. Filtering ready rows and escaping quotes lead to one CSV check. The unescaped row is blocked; the corrected row is ready for human review. |
| Light background | [512 × 512](mark-light.png) | [SVG](../mark.svg) | AI Dev Framework: two green paths meet beneath a white A on navy. |
| Dark background | [512 × 512](mark-dark.png) | [SVG](mark-dark.svg) | AI Dev Framework: two teal paths meet beneath a navy A on ice blue. |

Export the card at its original size using FreeSans and FreeMono. Keep the full square. Check the PNG at 1200 and 360 pixels wide, especially the quotes in the second row. If the host compresses them beyond recognition, include the example as text.

## Evidence for the maintainer

- [GitHub release](https://github.com/alfredo-petri/ai-dev-framework/releases/tag/v2.0.0) and [npm package metadata](https://registry.npmjs.org/@alfredo-petri%2Fai-dev-framework/2.0.0): compare the tag with `npm view @alfredo-petri/ai-dev-framework@2.0.0 gitHead` (`36ca19f`).
- [Server](https://github.com/alfredo-petri/ai-dev-framework/blob/v2.0.0/bin/mcp.js) and [MCP tests](https://github.com/alfredo-petri/ai-dev-framework/blob/v2.0.0/test/mcp.test.js): compare `prompts/list`, `resources/list` and `tools/list` with the counts above. Client menus vary.
- [CSV source](https://github.com/alfredo-petri/ai-dev-framework/blob/v2.0.0/examples/csv.js): the example compares bytes locally. `review_handoff` checks the supplied reports and decision; it does not inspect the CSV or authenticate the reviewer.
- [Supervised runtime](https://github.com/alfredo-petri/ai-dev-framework/blob/v2.0.0/docs/runtime.md) and [runtime tests](https://github.com/alfredo-petri/ai-dev-framework/blob/v2.0.0/test/runtime.test.js): the tests exercise local signatures, SQLite, Git and checks. The OpenCode adapter uses a simulated model. Do not present it as a live provider run.
- [Seven-project benchmark](https://github.com/alfredo-petri/ai-dev-framework/blob/v2.0.0/docs/research/adf-3/benchmark.md): design comparisons, including R14 orchestration. Neither this comparison nor the demo establishes productivity gains.

If the target release changes, recheck every versioned link, server count and outcome, then update the card and draft together.
