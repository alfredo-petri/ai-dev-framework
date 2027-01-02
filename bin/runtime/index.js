const { z } = require('zod');
const { openStore } = require('./store');
const { registerWorkspace, id } = require('./workspace');
const { workflows, reference, selection, input } = require('./flows');
const { maintenance, stable } = require('./updates');
const { resolveAdapters, availability } = require('./adapters');

function register(registerTool, policy, roles) {
  const store = openStore(policy);
  const flows = workflows(store, roles);
  const updates = maintenance(store);
  const write = { writes: true };
  const execute = { writes: true, external: true };
  const disconnected = new AbortController();
  process.stdin.once('end', () => disconnected.abort());
  function tool(name, description, schema, handle, hints) {
    registerTool(name, description, schema, async (args, signal) => {
      const start = Date.now();
      let outcome = 'error';
      try {
        store.current();
        const result = await handle(args, AbortSignal.any([signal, disconnected.signal]));
        outcome = result.state || 'ok';
        return result;
      } finally { store.metric(name, outcome, Date.now() - start); }
    }, hints);
  }
  registerWorkspace(tool, store.policy);
  tool('create_workflow', 'Persist a plan with one policy check per task. Agents receive their writable files plus explicit policy-permitted readFiles. Join branches in a final check.',
    input, flows.create, write);
  tool('get_workflow_status', 'Inspect local progress, decision history and evidence after reconnecting.',
    reference, ref => flows.status(ref));
  tool('request_approval', 'Request an independent signature for {id,task} or {update:"X.Y.Z"}. Cannot approve.',
    z.strictObject({ id: z.uuid().optional(), task: selection.shape.task.optional(), update: stable.optional() }),
    args => {
      if (args.update && !args.id && !args.task) return updates.prepare(args.update);
      return flows.request(selection.parse(args));
    }, execute);
  tool('run_command', 'Run a signed, operator-defined verification in an isolated worktree.',
    selection, (ref, signal) => flows.perform(ref, false, signal), execute);
  tool('dispatch_subagent', 'Send a signed assignment to the authorized adapter and verify the proposed files.',
    selection, (ref, signal) => flows.perform(ref, true, signal), execute);
  tool('check_adapter', 'Verify a configured adapter before deciding: executable, version, credential presence, permissions and limits. Runs only --version in a clean, disposable environment and never contacts a provider.',
    z.strictObject({ adapter: id.optional() }),
    ({ adapter }) => {
      const adapters = resolveAdapters(store.policy);
      if (adapter && !adapters.has(adapter)) throw new Error('Unknown adapter');
      const names = adapter ? [adapter] : [...adapters.keys()];
      return { adapters: names.map(name => availability(adapters.get(name), store.policy.project, store.policy.timeoutMs)) };
    });
  tool('resume_workflow', 'Run eligible, approved tasks up to the project limit. Never retries uncertain work automatically.',
    reference, flows.resume, execute);
  tool('cancel_workflow', 'Permanently stop a workflow and invalidate its results.', reference, flows.cancel, write);
  tool('validate_handoff', 'Check recorded verification results and return the combined proposal for human review.',
    reference, ref => flows.status(ref, true));
  tool('search_update', 'Compare active and installed versions with npm latest. Does not install.',
    z.strictObject({}), updates.search, { external: true });
  tool('update_framework', 'Install the approved MCP package at the configured prefix. Reconnect after upgrading.',
    z.strictObject({ approvalId: z.uuid() }), updates.apply, execute);
}

module.exports = { register };
