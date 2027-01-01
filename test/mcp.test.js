const test = require('node:test');
const assert = require('node:assert/strict');
const { withClient } = require('../examples/client');
const { plan, demo, review, encode, rows } = require('../examples/csv');
const { SKILL_WRAPPERS } = require('../bin/catalog');
const { spawnSync } = require('node:child_process');

test('an incompatible client receives a supported counterproposal and disconnects without running tools', () => {
  const request = {
    jsonrpc: '2.0', id: 1, method: 'initialize',
    params: { protocolVersion: '1900-01-01', capabilities: {}, clientInfo: { name: 'legacy', version: '1' } },
  };
  const child = spawnSync(process.execPath, [require.resolve('../bin/cli'), 'mcp'], {
    input: `${JSON.stringify(request)}\n`, encoding: 'utf8', timeout: 5000,
  });
  assert.equal(child.status, 0, child.stderr);
  const { result } = JSON.parse(child.stdout);
  assert.equal(result.protocolVersion, '2025-11-25');
  assert.notEqual(result.protocolVersion, request.params.protocolVersion);
});

test('real stdio client discovers only read-only tools and loads every packaged entry', () =>
  withClient(async (call, client) => {
    const { tools } = await client.listTools();
    assert.deepEqual(tools.map(t => t.name).sort(),
      ['get_skill_details', 'load_skill', 'plan_change', 'recommend_skills', 'review_handoff', 'search_skills']);
    assert(tools.every(t => t.annotations.readOnlyHint));
    assert.match(client.getInstructions(), /search_skills.*load_skill.*get_skill_details/);
    const { prompts } = await client.listPrompts();
    const { matches } = await call('search_skills', {});
    assert.equal(matches.length, 27);
    assert.deepEqual(matches.map(m => m.name), SKILL_WRAPPERS.map(e => e.name));
    assert.deepEqual(prompts.map(p => [p.name, p.description]), matches.map(m => [m.name, m.description]));
    for (const item of matches) {
      assert.equal(item.markdown, undefined);
      const { markdown } = await call('load_skill', { name: item.name });
      const { messages } = await client.getPrompt({ name: item.name });
      assert(markdown.trim());
      assert.deepEqual(messages, [{ role: 'user', content: { type: 'text', text: markdown } }]);
    }
    await assert.rejects(client.getPrompt({ name: '../package.json' }));
    assert.deepEqual(await call('search_skills', { query: 'unmatchedxyz' }), { matches: [] });
    await assert.rejects(call('load_skill', { name: '../package.json' }));
    await assert.rejects(call('load_skill', { name: 'ai-df-missing' }), /Unknown catalog/);
    await assert.rejects(call('search_skills', { query: 'audit', execute: true }));
  }));

test('CSV contract: reject, fail, recover, revoke, reconnect', async () => {
  for (let i = 0; i < 2; i++) {
    const result = await withClient(demo);
    assert.deepEqual(result.waves, [['select', 'encode'], ['verify']]);
  }
});

test('stop cyclic, ambiguous or conflicting plans before any work', () =>
  withClient(async call => {
    const [a, b, c] = plan.tasks;
    for (const tasks of [[a, a], [a, c], [{ ...a, after: ['verify'] }, b, c],
      [a, { ...b, files: ['SELECT.js'] }], [{ ...a, files: ['../x'] }],
      [a, b, { ...c, files: ['select.js'], after: ['encode'] }]]) {
      await assert.rejects(call('plan_change', { ...plan, tasks }));
    }
    const ordered = await call('plan_change', { ...plan, tasks: [a, { ...b, files: a.files, after: [a.id] }] });
    assert.deepEqual(ordered.waves, [['select'], ['encode']]);
  }));

test('no approval by stale decision, partial, cancelled, forged-owner or duplicated report', () =>
  withClient(async call => {
    const input = review('approved', encode(rows));
    for (const patch of [{ owner: 'other' }, { outcome: 'cancelled' }, { revision: 'old' }]) {
      const reports = input.reports.map((r, i) => i ? r : { ...r, ...patch });
      const result = await call('review_handoff', { ...input, reports });
      assert.equal(result.status, 'blocked');
      assert(!result.passed.includes('verify'));
    }
    const incomplete = await call('review_handoff', { ...input, reports: input.reports.slice(0, 2) });
    assert.deepEqual(incomplete.ready, ['verify']);
    assert.equal(incomplete.status, 'incomplete');
    await assert.rejects(call('review_handoff', { ...input, reports: [...input.reports, input.reports[0]] }));
    const stale = await call('review_handoff', { ...input, decisionRevision: 'csv-v1' });
    assert.equal(stale.reason, 'stale-decision');
    assert.deepEqual(await call('review_handoff', input), await call('review_handoff', input));
  }));
