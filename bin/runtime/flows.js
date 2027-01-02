const { randomUUID } = require('node:crypto');
const { z } = require('zod');
const { planInput, planChange } = require('../workflow');
const { digest, filename, id, readFiles } = require('./workspace');
const { assignment, runTask } = require('./runner');
const { resolveAdapter, familyArgs, familyProfile, REFUSE } = require('./adapters');

const input = planInput.extend({
  tasks: z.array(planInput.shape.tasks.element.extend({
    check: id, agent: z.boolean().default(false), role: id.optional(),
    readFiles: z.array(filename).max(100).optional(), adapter: id.optional(),
  })).min(1).max(32),
});
const reference = z.strictObject({ id: z.uuid() });
const selection = reference.extend({ task: id });

// Fixed dispatch outcomes for the adapter/dispatch metric. Only the family and
// this label are recorded, never the adapter name, model or path.
function classifyDispatch(failure, result, signal, cancelled) {
  if (!failure) return result.state === 'passed' ? 'verified' : 'verifier-failed';
  const message = failure.message || '';
  if (cancelled || signal.aborted || /cancel|authorization changed/i.test(message)) return 'cancelled';
  if (/timed out/i.test(message)) return 'timeout';
  if (/credential/i.test(message)) return 'auth';
  if (/cannot start|outside the project/i.test(message)) return 'unavailable';
  if (/handoff|out-of-scope|insufficient context|delegation context/i.test(message)) return 'contract';
  return 'execution';
}

function workflows(store, roles) {
  const { policy, fingerprint } = store;
  const snapshot = () => readFiles(policy.project, policy.files);
  function create(plan) {
    const { waves } = planChange(plan);
    const parents = new Set(plan.tasks.flatMap(t => t.after));
    const sinks = plan.tasks.filter(t => !parents.has(t.id));
    if (sinks.length !== 1 || (plan.tasks.length > 1 && sinks[0].agent)) {
      throw new Error('Join all branches in a single final command check');
    }
    for (const task of plan.tasks) {
      if (!Object.hasOwn(policy.checks, task.check)) throw new Error('Missing operator-approved check');
      if (!task.agent && task.adapter) throw new Error('Adapter applies only to agent tasks');
      const resolved = task.agent ? resolveAdapter(policy, task) : null;
      if (resolved?.contractOnly) throw new Error(REFUSE);
      if (task.role && (!task.agent || !roles.has(task.role))) throw new Error('Unknown subagent role');
      // Adapters may receive only the explicitly assigned write targets.
      const allowed = resolved ? resolved.files ?? task.files : policy.files;
      const files = [...task.files, ...(task.readFiles ?? [])];
      if ((!task.agent && task.readFiles) || new Set(files).size !== files.length ||
          files.some(f => !policy.files.includes(f) || !allowed.includes(f))) {
        throw new Error('Invalid task file scope');
      }
    }
    const body = { fingerprint, plan, waves, source: digest(snapshot()) };
    const id = randomUUID();
    store.run('INSERT INTO flows(id,body) VALUES(?,?)', id, JSON.stringify(body));
    return { id, waves, state: 'pending', source: body.source };
  }

  // Rebuild evidence from the latest attempt for each task, never from a
  // client-supplied outcome. A replacement invalidates only its descendants.
  function inspect(id, selected) {
    const row = store.get('SELECT * FROM flows WHERE id=?', id);
    if (!row) throw new Error('Unknown workflow');
    const { plan, waves, source, fingerprint: original } = JSON.parse(row.body);
    if (original !== fingerprint) throw new Error('Workflow belongs to a different policy or runtime version');
    const files = snapshot();
    const blocked = row.cancelled ? 'cancelled' : digest(files) !== source ? 'stale' : null;
    const tasks = new Map();
    for (const name of waves.flat()) {
      const task = plan.tasks.find(t => t.id === name);
      const parents = task.after.map(p => tasks.get(p));
      const ready = parents.every(p => p.state === 'passed');
      const attempt = store.get('SELECT * FROM requests WHERE flow=? AND task=? ORDER BY rowid DESC LIMIT 1', id, name);
      const lineage = new Set(parents.flatMap(p => [...p.lineage, p.task.id]));
      // Rebuild the selected packet for approval and dispatch, including resume.
      // Status checks verify signed records without serializing every sibling's input.
      const prior = attempt && JSON.parse(attempt.body).action;
      const resolved = task.agent ? resolveAdapter(policy, task) : null;
      const packet = task.agent && ready && !blocked && selected === name
        ? assignment(resolved, task, merged({ files, tasks }, id => lineage.has(id)), roles.get(task.role))
        : null;
      const action = {
        kind: task.agent ? 'dispatch_subagent' : 'run_command', workflow: id, plan, task: name,
        source, files: task.agent ? [...task.files, ...(task.readFiles ?? [])] : policy.files,
        check: policy.checks[task.check],
        ...(task.agent ? {
          adapter: resolved, adapterName: resolved.name, args: familyArgs(resolved), profile: familyProfile(resolved),
          context: packet?.context ?? prior?.context, verifierFiles: policy.files,
        } : {}),
        ...(task.role ? { guidance: digest(roles.get(task.role)) } : {}),
        inputs: parents.map(p => ({ approval: p.attempt?.id, artifact: p.result?.artifactDigest })),
      };
      let state = blocked || (!ready ? 'waiting' : attempt?.state || 'pending');
      if (attempt && !blocked && ready && digest(prior) !== digest(action)) state = 'stale';
      if (['passed', 'approved', 'running'].includes(state) && !store.signed(attempt)) state = 'invalid';
      const result = attempt?.result ? JSON.parse(attempt.result) : null;
      tasks.set(name, { task, lineage, attempt, action, state, result, ready: ready && !blocked, input: packet?.input });
    }
    const last = tasks.get(waves.at(-1)[0]);
    const state = blocked || (last.state === 'passed' ? 'ready-for-human-review' :
      [...tasks.values()].some(t => ['failed', 'rejected', 'revoked', 'interrupted', 'invalid', 'blocked'].includes(t.state))
        ? 'blocked' : 'incomplete');
    return { plan, tasks, state, files, last };
  }

  function merged(flow, include) {
    const files = { ...flow.files };
    for (const { task, state, result } of flow.tasks.values()) {
      if (state === 'passed' && include(task.id)) {
        for (const edit of result.edits) files[edit.file] = edit.text;
      }
    }
    return files;
  }
  function status({ id }, handoff = false) {
    const flow = inspect(id);
    const tasks = [...flow.tasks.values()].map(({ task, state, attempt, result }) => ({
      id: task.id, owner: task.owner, state, approvalId: attempt?.id,
      code: result?.code, reason: result?.reason, outputDigest: result?.outputDigest,
      artifactDigest: result?.artifactDigest, report: result?.report, usage: result?.usage,
    }));
    const history = store.all(`SELECT h.request,h.state,h.at,r.task FROM history h JOIN requests r
      ON h.request=r.id WHERE r.flow=? ORDER BY h.rowid DESC LIMIT 128`, id).reverse();
    const response = { id, plan: flow.plan, state: flow.state, tasks, history };
    if (handoff && flow.state === 'ready-for-human-review') {
      const files = merged(flow, () => true);
      if (digest(files) !== flow.last.result.artifactDigest) throw new Error('Combined artifact mismatch');
      response.changes = Object.entries(files).filter(([name, text]) => text !== flow.files[name])
        .map(([file, text]) => ({ file, text }));
    }
    return response;
  }
  function select({ id, task }) {
    const item = inspect(id, task).tasks.get(task);
    if (!item?.ready) throw new Error('Unknown task, stale workflow or unfinished prerequisites');
    return item;
  }
  function request(ref) {
    return store.atomic(() => {
      const item = select(ref);
      const { context } = item.action;
      if (context && context.bytes > context.maxBytes) {
        throw new Error(`Context exceeds byte limit (${context.bytes}/${context.maxBytes}). Reduce the scope and resubmit.`);
      }
      if (item.attempt?.pid) throw new Error('Prior attempt still running');
      if (item.attempt && ['pending', 'approved', 'passed'].includes(item.state)) {
        return { approvalId: item.attempt.id, state: item.state };
      }
      return store.request(ref.id, ref.task, item.action, item.attempt);
    });
  }
  async function perform(ref, agent, signal) {
    const { item, files } = store.atomic(() => {
      const flow = inspect(ref.id, ref.task);
      const item = flow.tasks.get(ref.task);
      if (item?.task.agent !== agent || item.state !== 'approved') throw new Error('Approved matching action required');
      // Second barrier: never dispatch a contract-only family, even defensively.
      if (item.action.adapter?.contractOnly) throw new Error(REFUSE);
      store.claim(item.attempt);
      return { item, files: merged(flow, name => item.lineage.has(name)) };
    });
    const approvalId = item.attempt.id;
    const guard = () => {
      store.current();
      const current = select(ref);
      if (signal.aborted || current.state !== 'running' || current.attempt.id !== approvalId) {
        throw new Error('Authorization changed or request cancelled');
      }
    };
    const started = Date.now();
    let result, failure;
    try {
      result = await runTask(store, item.task, files, guard, item.input);
      guard();
    } catch (error) {
      failure = error;
      result = { state: 'failed', reason: error.message.slice(0, 250), ...(error.usage ? { usage: error.usage } : {}) };
    }
    // One fixed-label metric per adapter dispatch attempt (agents only; command
    // checks are not adapter dispatches). No adapter name, model or path.
    if (agent) {
      const family = item.action.adapter?.family ?? 'opencode';
      const cancelled = Boolean(store.get('SELECT cancelled FROM flows WHERE id=?', ref.id)?.cancelled);
      store.metric('adapter/dispatch', `${family}/${classifyDispatch(failure, result, signal, cancelled)}`, Date.now() - started);
    }
    return store.finish(approvalId, result);
  }
  async function resume(ref, signal) {
    // Only consume existing grants. New dependent inputs require new decisions.
    const { tasks } = inspect(ref.id);
    const queue = [...tasks.values()].filter(t => t.state === 'approved');
    const count = Math.max(0, policy.parallel - store.get('SELECT COUNT(*) AS n FROM requests WHERE pid IS NOT NULL').n);
    await Promise.all(Array.from({ length: Math.min(queue.length, count) }, async () => {
      while (queue.length && !signal.aborted) {
        const { task } = queue.shift();
        await perform({ ...ref, task: task.id }, task.agent, signal);
      }
    }));
    return status(ref);
  }
  function cancel({ id }) {
    const row = store.get('SELECT body FROM flows WHERE id=?', id);
    if (!row || JSON.parse(row.body).fingerprint !== fingerprint) throw new Error('Unknown workflow');
    store.run('UPDATE flows SET cancelled=1 WHERE id=?', id);
    return { id, state: 'cancelled' };
  }
  return { create, request, status, perform, resume, cancel };
}

module.exports = { workflows, input, reference, selection };
