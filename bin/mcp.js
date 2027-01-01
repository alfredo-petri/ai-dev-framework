const { McpServer } = require('@modelcontextprotocol/sdk/server/mcp.js');
const { StdioServerTransport } = require('@modelcontextprotocol/sdk/server/stdio.js');
const { z } = require('zod');
const { version } = require('../package.json');
const { SKILL_WRAPPERS: entries } = require('./catalog');
const { planChange, planInput, reviewHandoff, reviewInput } = require('./workflow');
const { createDetailsLookup } = require('./skill-details');
const { recommendInput, createRecommender } = require('./recommend');
const fs = require('node:fs');
const path = require('node:path');

const support = [
  'constitution.md', 'agents.md', 'components-registry.md', 'agents/agent-base.md',
  ...['agents', 'sub-agents', 'skills', 'tools'].map(dir => `${dir}/README.md`),
  ...['agents', 'aicontext-index', 'clarify', 'components-registry', 'constitution',
    'contracts', 'implement', 'plan', 'report', 'spec', 'tasks'].map(id => `templates/${id}-template.md`),
  ...['emit-structured-output', 'inspect-files', 'run-command', 'search-codebase'].map(id => `tools/${id}.md`),
];
const uriFor = file => `adf://catalog/${file}`;

function loadEntry(entry, root = path.resolve(__dirname, '..')) {
  const file = path.join(root, entry.file);
  try {
    if (!/^[a-zA-Z0-9-]+(?:\/[a-zA-Z0-9-]+)?\.md$/.test(entry.file)) throw new Error();
    if (fs.realpathSync(file) !== fs.realpathSync(root) + path.sep + entry.file.split('/').join(path.sep)) {
      throw new Error();
    }
    const markdown = fs.readFileSync(file, 'utf8');
    if (!markdown.trim()) throw new Error();
    return markdown;
  } catch {
    throw new Error(`Unavailable catalog entry: ${entry.name}. Reinstall the pinned package and retry.`);
  }
}

async function start(policy) {
  const server = new McpServer({ name: 'ai-dev-framework', version }, {
    instructions: 'For engineering changes, reviews or testing, use search_skills with English keywords ' +
      'or recommend_skills with the request as written. ' +
      'Before applying a matching procedure, call load_skill with its exact ID or get_skill_details for related guidance. ' +
      'Catalog prompts provide the same instructions. They do not authorize execution.',
  });
  const catalog = new Map(entries.map(e => [e.name, e]));
  if (catalog.size !== entries.length) throw new Error('Duplicate catalog ID');
  for (const entry of entries) {
    server.registerPrompt(entry.name, { description: entry.description }, () => ({
      messages: [{ role: 'user', content: { type: 'text', text: loadEntry(entry) } }],
    }));
  }
  for (const file of support) {
    const uri = uriFor(file);
    server.registerResource(file, uri, { mimeType: 'text/markdown' }, () => ({
      contents: [{ uri, mimeType: 'text/markdown', text: loadEntry({ name: file, file }) }],
    }));
  }
  function tool(name, description, inputSchema, handle, { writes = false, external = false } = {}) {
    server.registerTool(name, {
      description, inputSchema,
      annotations: { readOnlyHint: !writes, destructiveHint: writes, idempotentHint: !writes, openWorldHint: external },
    }, async (args, context) => {
      if (context.signal.aborted) throw new Error('Request cancelled');
      const result = await handle(args, context.signal);
      return { content: [{ type: 'text', text: JSON.stringify(result) }], structuredContent: result };
    });
  }
  tool('search_skills', 'Find bundled guidance by English keywords. Empty query lists metadata only.',
    z.strictObject({ query: z.string().trim().max(160).default('') }),
    ({ query }) => {
      const words = query.toLowerCase().split(/\s+/);
      const matches = entries.filter(e => words.every(w => `${e.name} ${e.description}`.toLowerCase().includes(w)));
      return { matches: matches.map(({ name, description, file }) => ({ name, description, family: file.split('/')[0] })) };
    });
  tool('recommend_skills', 'Rank catalog entries for a request in English or Portuguese, with reasons. Uses only the supplied text; reads no project files. Ask the user when the result is ambiguous.',
    recommendInput, createRecommender(entries));
  tool('load_skill', 'Read one bundled Markdown document by exact catalog ID. Does not run its instructions.',
    z.strictObject({ name: z.string().regex(/^ai-df-[a-z0-9-]{1,58}$/) }),
    ({ name }) => {
      const entry = catalog.get(name);
      if (!entry) throw new Error('Unknown catalog ID. Use search_skills.');
      const markdown = loadEntry(entry);
      const resources = support.filter(file => markdown.includes(file)).map(uriFor);
      return { name, markdown, resources };
    });
  tool('get_skill_details', 'Get full instructions, metadata, sections, related entries and support text by exact ID or short name (e.g. write-tests). Read only.',
    z.strictObject({ name: z.string().trim().max(65).regex(/^\/?[a-z][a-z0-9-]*$/) }),
    createDetailsLookup(entries, support, loadEntry, uriFor));
  tool('plan_change', 'Check a proposed dependency graph and file scopes. Returns ordered waves, not execution.',
    planInput, planChange);
  tool('review_handoff', 'Check supplied decision and evidence against a plan revision. Does not authenticate or approve.',
    reviewInput, reviewHandoff);
  if (policy) {
    const roles = entries.filter(e => e.file.startsWith('sub-agents/')).map(e => [e.name, loadEntry(e)]);
    require('./runtime').register(tool, policy, new Map(roles));
  }
  await server.connect(new StdioServerTransport());
}

module.exports = { start, loadEntry, support };
