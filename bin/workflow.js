const { z } = require('zod');

const identifier = z.string().regex(/^[a-z][a-z0-9-]{0,63}$/);
const scope = z.string().max(200).regex(/^[a-zA-Z0-9_.-]+(\/[a-zA-Z0-9_.-]+)*$/)
  .refine(s => !s.split('/').some(part => part === '.' || part === '..'), 'Use a relative file name');
const task = z.strictObject({
  id: identifier,
  owner: identifier,
  acceptance: z.string().trim().min(1).max(400),
  files: z.array(scope).max(50),
  after: z.array(identifier).max(32).default([]),
});
const planInput = z.strictObject({
  revision: identifier,
  change: z.enum(['feature', 'fix', 'improvement', 'component']),
  publicContract: z.boolean(),
  tasks: z.array(task).min(1).max(32),
});
const reviewInput = planInput.extend({
  decision: z.enum(['pending', 'approved', 'rejected', 'revoked']),
  decisionRevision: identifier.optional(),
  reports: z.array(z.strictObject({
    id: identifier, owner: identifier, revision: identifier,
    outcome: z.enum(['passed', 'failed', 'cancelled']),
    evidence: z.string().trim().min(1).max(500),
  })).max(32),
});

// A batch is safe only if no two writers can run unordered, even in different waves.
function planChange({ revision, tasks, publicContract, change }) {
  const ids = new Set(tasks.map(t => t.id));
  if (ids.size !== tasks.length) throw new Error('Duplicate task ID');
  if (tasks.some(t => t.after.some(id => !ids.has(id)))) throw new Error('Unknown prerequisite');
  const ancestors = new Map();
  const waves = [];
  while (ancestors.size < tasks.length) {
    const ready = tasks.filter(t => !ancestors.has(t.id) && t.after.every(id => ancestors.has(id)));
    if (!ready.length) throw new Error('Cyclic dependencies');
    waves.push(ready.map(t => t.id));
    for (const t of ready) {
      ancestors.set(t.id, new Set(t.after.flatMap(id => [id, ...ancestors.get(id)])));
    }
  }
  const writers = new Map();
  for (const t of tasks) {
    for (const file of t.files) {
      const key = file.toLowerCase();
      const others = writers.get(key) || [];
      for (const id of others) {
        if (!ancestors.get(id).has(t.id) && !ancestors.get(t.id).has(id)) {
          throw new Error(`Overlapping write scope: order ${id} and ${t.id} explicitly`);
        }
      }
      writers.set(key, [...others, t.id]);
    }
  }
  const agent = { feature: 'feature-module', fix: 'bugfix', improvement: 'improvement', component: 'component-creation' }[change];
  return {
    revision, waves, tasks,
    guidance: [`ai-df-agent-${agent}`, 'ai-df-subagent-test-engineer', 'ai-df-subagent-quality-guardian'],
    checkpoints: [...(publicContract || change === 'feature' ? ['contract-review'] : []), 'plan-approval', 'evidence-review', 'human-integration'],
  };
}

function reviewHandoff(input) {
  const { revision, tasks, decision, decisionRevision, reports } = input;
  const { waves } = planChange(input);
  const reportsById = new Map(reports.map(report => [report.id, report]));
  const work = new Map(tasks.map(t => [t.id, t]));
  if (reportsById.size !== reports.length || reports.some(r => !work.has(r.id))) {
    throw new Error('Reports must have unique, known task IDs');
  }
  if (decision !== 'approved' || decisionRevision !== revision) {
    return { revision, status: 'blocked', reason: decision === 'approved' ? 'stale-decision' : decision, ready: [] };
  }
  const passed = new Set();
  const ready = [];
  const blockers = [];
  for (const id of waves.flat()) {
    const t = work.get(id);
    const r = reportsById.get(id);
    if (!t.after.every(dep => passed.has(dep))) {
      blockers.push({ id, reason: 'prerequisite' });
    } else if (!r) {
      ready.push(id);
    } else if (r.owner !== t.owner || r.revision !== revision) {
      blockers.push({ id, reason: 'stale-or-wrong-owner' });
    } else if (r.outcome !== 'passed') {
      blockers.push({ id, reason: r.outcome });
    } else {
      passed.add(id);
    }
  }
  const status = blockers.length ? 'blocked' : ready.length ? 'incomplete' : 'ready-for-human-review';
  return { revision, status, ready, blockers, passed: [...passed] };
}

module.exports = { planInput, reviewInput, planChange, reviewHandoff };
