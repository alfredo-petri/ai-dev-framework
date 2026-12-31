# Launch kit · AI Dev Framework v1.10.0

Use the original [vector mark](../mark.svg), the light and dark PNG exports, and [editable social card](handoff.svg). The icon shows two work paths meeting beneath an A. Alt text for the card: “AI Dev Framework checks a CSV export. Selection and encoding feed one verification step. Unescaped quotes block review. Corrected output is ready for a person to review.”

## LinkedIn post

An AI assistant can tell you the work is complete. What would you need to check before integrating it?

I built AI Dev Framework around a small example: export three columns, keep only ready records, and preserve embedded quotes. The first plan misses the filter. The second gets the filter right but breaks the CSV. A passing result only means the change is ready for a person to review.

I compared seven open-source projects and kept three ideas: find guidance before loading it, make dependencies explicit, and tie reports to a plan revision. A local MCP server lets a client do all three without granting the server write access to the project.

The example uses synthetic records and simulated decisions. The CSV comparison and protocol exchanges run locally. The client still owns permissions, execution and evidence verification.

[AI Dev Framework v1.10.0](https://github.com/alfredo-petri/ai-dev-framework/releases/tag/v1.10.0) · [Run the example](https://github.com/alfredo-petri/ai-dev-framework/tree/v1.10.0#try-a-change-that-fails-review).

## Short version

One missing filter. One broken CSV row. Two reasons to stop an AI-assisted change before review. AI Dev Framework exposes a local MCP catalog and checks dependency and handoff data. The demo shows what the checks catch and what still needs a human.

## 45-second demo

1. **0–10 s:** Show the [request and expected bytes](../research/adf-3/reproduction.md). Highlight the held record and embedded quotes.
2. **10–20 s:** Run `npm run demo` in the verified checkout. Show the risk matrix and report template, then the `select` and `encode` wave.
3. **20–35 s:** Highlight `rejected`, the failed `verify` report and the corrected CSV. Explain that [the fixture](../../examples/csv.js) supplies decisions, while the program checks output.
4. **35–45 s:** Show `ready-for-human-review` and `revoked`. Explain why [the client](../workflows.md) must verify the actual permission.

Before sharing, verify the [benchmark](../comparison.md), [tests](../../test/mcp.test.js) and [npm package](https://www.npmjs.com/package/@alfredo-petri/ai-dev-framework/v/1.10.0) against the linked release. No social posting is part of the demo.
