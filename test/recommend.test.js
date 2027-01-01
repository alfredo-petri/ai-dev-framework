const test = require('node:test');
const assert = require('node:assert/strict');
const { withClient } = require('../examples/client');
const { evaluate, cases } = require('../examples/recommend');
const { SKILL_WRAPPERS } = require('../bin/catalog');
const { createRecommender } = require('../bin/recommend');

test('labeled requests: development cases all hold and the evaluation set does not regress', () =>
  withClient(async call => {
    const development = await evaluate(call, cases.development);
    assert.deepEqual(development.misses, []);
    const result = await evaluate(call, cases.evaluation);
    assert.ok(parseInt(result.recommend.firstChoice, 10) >= 18, JSON.stringify(result.misses));
    assert.equal(parseInt(result.recommend.undueRecommendations, 10), 0);
    const requests = [...cases.development, ...cases.evaluation].map(c => c.request);
    assert.equal(new Set(requests).size, requests.length, 'evaluation cases must stay separate');
  }));

test('a recommendation explains itself and loads the exact document; technologies never decide alone', () =>
  withClient(async call => {
    const input = { request: 'Escreva testes para o serviço', technologies: ['Vitest', 'COBOL'] };
    const result = await call('recommend_skills', input);
    assert.equal(result.status, 'recommended');
    const [first] = result.recommendations;
    assert.deepEqual(first.reasons, ['request: write ("escreva")', 'request: test ("testes")', 'technology: Vitest']);
    assert.deepEqual(first.missing, []);
    assert.deepEqual(result.unusedTechnologies, ['COBOL']);
    assert.match(result.next, /does not authorize/);
    assert.equal((await call('load_skill', { name: first.name })).name, 'ai-df-skill-write-tests');
    assert.deepEqual(await call('recommend_skills', input), result);
    const unrelated = await call('recommend_skills', { request: 'Good morning', technologies: ['React', 'Jest'] });
    assert.equal(unrelated.status, 'no-match');
    assert.deepEqual(unrelated.recommendations, []);
  }));

test('ambiguity lists ordered alternatives with missing signals; a contradicting context asks first', () =>
  withClient(async call => {
    const vague = await call('recommend_skills', { request: 'Delegate this to a subagent' });
    assert.equal(vague.status, 'ambiguous');
    assert.equal(vague.recommendations.length, 3);
    assert.ok(vague.recommendations.every(r => r.family === 'sub-agents' && r.missing.length === 1));
    assert.match(vague.question, /Which outcome/);
    const conflict = await call('recommend_skills', { request: 'Fix the crash', context: 'Do not fix anything yet' });
    assert.equal(conflict.status, 'ambiguous');
    assert.deepEqual(conflict.conflicts, ['fix']);
    assert.match(conflict.next, /Ask the user/);
    const clarified = await call('recommend_skills', { request: 'Fix it', context: 'The import crashes with an error' });
    assert.equal(clarified.recommendations[0].name, 'ai-df-agent-bugfix');
    assert.ok(clarified.recommendations[0].reasons.some(r => r.startsWith('context: bug')));
  }));

test('inputs are bounded and every catalog entry has a rule', () =>
  withClient(async call => {
    for (const input of [{}, { request: ' ' }, { request: 'x'.repeat(1001) }, { request: 'x', context: 'x'.repeat(2001) },
      { request: 'x', technologies: Array(17).fill('x') }, { request: 'x', path: '/' }]) {
      await assert.rejects(call('recommend_skills', input));
    }
    assert.doesNotThrow(() => createRecommender(SKILL_WRAPPERS));
    assert.throws(() => createRecommender([{ name: 'ai-df-skill-new', description: 'x', file: 'skills/new.md' }]), /Missing recommendation rule/);
  }));
