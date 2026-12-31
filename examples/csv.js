const { withClient } = require('./client');
const assert = require('node:assert/strict');

const plan = {
  revision: 'csv-v2', change: 'feature', publicContract: true,
  tasks: [
    { id: 'select', owner: 'analyst', files: ['select.js'], acceptance: 'Filter ready records and order by numeric ID' },
    { id: 'encode', owner: 'developer', files: ['csv.js'], acceptance: 'Escape commas and embedded quotes' },
    { id: 'verify', owner: 'reviewer', files: [], after: ['select', 'encode'], acceptance: 'Compare output against fixture' },
  ],
};
const rows = [
  { id: 20, description: 'Gift, "blue"', total: '12.50', status: 'ready' },
  { id: 30, description: 'Held item', total: '9.99', status: 'held' },
  { id: 10, description: 'Plain item', total: '4.00', status: 'ready' },
];
const expected = 'id,description,total\n10,Plain item,4.00\n20,"Gift, ""blue""",12.50\n';
function encode(records, escape = true) {
  const selected = records.filter(r => r.status === 'ready').sort((a, b) => a.id - b.id);
  return ['id,description,total', ...selected.map(({ id, description, total }) => {
    const text = escape && /[",\r\n]/.test(description) ? `"${description.replaceAll('"', '""')}"` : description;
    return [id, text, total].join(',');
  })].join('\n') + '\n';
}
function review(decision, output) {
  return {
    ...plan, decision, decisionRevision: plan.revision,
    reports: plan.tasks.map(({ id, owner }) => ({
      id, owner, revision: plan.revision,
      outcome: id === 'verify' && output !== expected ? 'failed' : 'passed',
      evidence: id === 'verify' ? `Fixture comparison: ${output === expected}` :
        id === 'select' ? 'Fixture: IDs 10 and 20; held row excluded' : 'Serializer supplied for integration',
    })),
  };
}
async function demo(call, client) {
  const { matches } = await call('search_skills', { query: 'risk matrix' });
  const skill = await call('load_skill', { name: 'ai-df-skill-build-risk-matrix' });
  assert(matches.some(m => m.name === skill.name));
  const resource = skill.resources.find(uri => uri.endsWith('/report-template.md'));
  assert(resource);
  const { contents } = await client.readResource({ uri: resource });
  assert(contents[0].text.trim());
  const { waves } = await call('plan_change', plan);
  const rejected = await call('review_handoff', { ...plan, revision: 'csv-v1', decision: 'rejected', reports: [],
    tasks: plan.tasks.map(t => t.id === 'select' ? { ...t, acceptance: 'Order all records by numeric ID' } : t) });
  const failed = await call('review_handoff', review('approved', encode(rows, false)));
  const corrected = await call('review_handoff', review('approved', encode(rows)));
  const revoked = await call('review_handoff', review('revoked', encode(rows)));
  assert.equal(rejected.status, 'blocked');
  assert.deepEqual(failed.blockers, [{ id: 'verify', reason: 'failed' }]);
  assert.equal(corrected.status, 'ready-for-human-review');
  assert.equal(revoked.status, 'blocked');
  return { skill: skill.name, resource, waves, rejected, failed, corrected, output: encode(rows), revoked };
}
if (require.main === module) withClient(demo).then(r => console.log(JSON.stringify(r, null, 2)));
module.exports = { demo, plan, review, encode, rows };
