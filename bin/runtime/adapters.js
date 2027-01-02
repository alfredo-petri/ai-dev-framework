const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { z } = require('zod');

// Adapter families. Codex ships "contract-only": its isolation is not yet
// verified against a real client, so the runtime refuses to delegate to it.
// No policy field, environment variable or MCP parameter enables Codex here.
const FAMILIES = { opencode: { contractOnly: false }, codex: { contractOnly: true } };

const REFUSE = 'Codex delegation is disabled in this version: its isolation is not verified against a real client. ' +
  'Use an OpenCode adapter instead. No adapter is switched automatically.';

// --title stops OpenCode from generating one, which would send the same input in
// a second request, possibly to another model. Shown in the signed request.
const adapterArgs = ({ model }) => ['--standalone', 'run', '--format', 'json', '--title', 'ADF task', '--model', model];

// Codex CLI (documented against 0.180.0). Not executed by dispatch in this
// version; these arguments are part of the signed decision and the contract test.
const codexArgs = ({ model }) => ['exec', '--model', model, '--sandbox', 'read-only', '--ask-for-approval', 'never',
  '--ephemeral', '--skip-git-repo-check', '--ignore-user-config',
  '-c', 'features.shell_tool=false', '-c', 'web_search=disabled', '-'];

const familyArgs = adapter => adapter.family === 'codex' ? codexArgs(adapter) : adapterArgs(adapter);

function codexEnv(baseEnv, home) {
  return { ...baseEnv, CODEX_HOME: path.join(home, '.codex') };
}

// A static summary of the permission/limit profile, shown in the signed decision.
function familyProfile(adapter) {
  if (adapter.family === 'codex') {
    return { isolation: 'read-only-sandbox', sandbox: 'read-only', approvals: 'never', shell: 'disabled',
      webSearch: 'disabled', session: 'ephemeral', home: 'disposable CODEX_HOME', contractOnly: true };
  }
  return { isolation: 'proposal-only', tools: 'denied', home: 'disposable', title: 'pinned' };
}

const tokens = z.number().int().nonnegative();
const step = z.object({
  reason: z.string(), cost: z.number().nonnegative(),
  tokens: z.object({ input: tokens, output: tokens, reasoning: tokens, cache: z.object({ read: tokens, write: tokens }) }),
});

// OpenCode prints one JSON event per line. Accept exactly one finished answer.
// Provider messages can echo private input, so only the error type is kept.
function parseEvents(stdout, code) {
  const read = text => { try { return JSON.parse(text); } catch { return null; } };
  // An adapter may still print the bare proposal. It reports no usage.
  const bare = read(stdout);
  if (code === 0 && bare && !Object.hasOwn(bare, 'type')) return { result: bare };
  const events = stdout.split('\n').filter(line => line.trim()).map(read);
  const of = type => events.filter(event => event?.type === type);
  const steps = of('step_finish').map(({ part }) => step.safeParse(part));
  const sum = pick => steps.reduce((total, { data }) => total + pick(data), 0);
  const usage = steps.length && steps.every(s => s.success) ? {
    steps: steps.length, inputTokens: sum(s => s.tokens.input), outputTokens: sum(s => s.tokens.output),
    reasoningTokens: sum(s => s.tokens.reasoning), cacheReadTokens: sum(s => s.tokens.cache.read),
    cacheWriteTokens: sum(s => s.tokens.cache.write),
    // OpenCode reports 0 when it has no price, so 0 is not a known cost.
    cost: sum(s => s.cost) || null,
  } : undefined;
  const fail = message => { throw Object.assign(new Error(message), { usage }); };
  const [failure] = of('error');
  if (code !== 0 || failure) {
    const type = failure?.error?.type;
    fail(`OpenCode did not complete${/^[\w.-]{1,60}$/.test(type) ? ` (${type})` : ''}`);
  }
  const answers = of('text');
  if (events.some(event => !['step_start', 'text', 'step_finish'].includes(event?.type)) ||
      answers.length !== 1 || steps.length !== 1 || steps[0].data?.reason !== 'stop') fail('Invalid OpenCode handoff');
  return { result: read(answers[0].part?.text), usage };
}

// Codex (non-JSON mode) prints only the final message to stdout: the proposal.
function parseCodex(stdout, code) {
  if (code !== 0) throw new Error('Codex did not complete');
  let result;
  try { result = JSON.parse(stdout); }
  catch { throw new Error('Invalid Codex handoff'); }
  return { result };
}

function describe(name, family, cfg) {
  return {
    name, family,
    executable: cfg.executable, model: cfg.model, credentialEnv: cfg.credentialEnv,
    files: cfg.files, maxContextBytes: cfg.maxContextBytes, maxOutputTokens: cfg.maxOutputTokens,
    contractOnly: family === 'codex',
  };
}

// Normalize legacy `opencode` plus named `adapters` into one keyed map.
function resolveAdapters(policy) {
  const adapters = new Map();
  if (policy.opencode) adapters.set('opencode', describe('opencode', 'opencode', policy.opencode));
  for (const [name, cfg] of Object.entries(policy.adapters ?? {})) {
    if (adapters.has(name)) throw new Error(`Duplicate adapter name: ${name}`);
    adapters.set(name, describe(name, cfg.family, cfg));
  }
  return adapters;
}

// Resolve exactly one adapter for an agent task. Never choose implicitly.
function resolveAdapter(policy, task) {
  const adapters = resolveAdapters(policy);
  if (task.adapter) {
    const adapter = adapters.get(task.adapter);
    if (!adapter) throw new Error(`Unknown adapter: ${task.adapter}`);
    return adapter;
  }
  if (adapters.size === 0) throw new Error('No authorized adapter. Configure opencode or adapters in the policy.');
  if (adapters.size === 1) return [...adapters.values()][0];
  throw new Error('More than one adapter is configured. Declare task.adapter explicitly; no adapter is chosen automatically.');
}

// Re-check the executable path against the project immediately before running it.
// readPolicy no longer fails on a missing adapter, so this repeats that boundary.
function assertRunnable(executable, project) {
  let real;
  try { real = fs.realpathSync(executable); }
  catch (error) { if (error.code === 'ENOENT') throw new Error('Cannot start approved executable'); throw error; }
  if (real === project || real.startsWith(project + '/')) {
    throw new Error('Keep policy and trusted executables outside the project.');
  }
  try { fs.accessSync(real, fs.constants.X_OK); }
  catch { throw new Error('Cannot start approved executable'); }
  return real;
}

// Best-effort `--version` probe in a clean environment. Never contacts a provider.
// Returns the version string only when the probe started and exited 0; otherwise null.
function probeVersion(executable, timeoutMs) {
  const result = spawnSync(executable, ['--version'], {
    env: { HOME: os.tmpdir(), PATH: `${path.dirname(process.execPath)}:/usr/bin:/bin`, LANG: 'C.UTF-8' },
    timeout: timeoutMs, maxBuffer: 65536, encoding: 'utf8', shell: false,
  });
  if (result.error || result.status !== 0) return null;
  const text = `${result.stdout || ''}\n${result.stderr || ''}`.trim();
  const match = text.match(/\bv?\d+(?:\.\d+)+(?:[-.+][\w.-]+)?/i);
  return match ? match[0] : (text ? text.slice(0, 80) : null);
}

// Read-only availability report for check_adapter. Reports only whether the
// credential environment variable exists, never its value.
function availability(adapter, project, timeoutMs = 5000) {
  const info = {
    name: adapter.name, family: adapter.family, model: adapter.model, executable: adapter.executable,
    contractOnly: adapter.contractOnly, profile: familyProfile(adapter),
    credentialEnv: adapter.credentialEnv ?? null,
    limits: { maxContextBytes: adapter.maxContextBytes, maxOutputTokens: adapter.maxOutputTokens ?? null },
  };
  info.available = false;
  try {
    const real = fs.realpathSync(adapter.executable);
    if (real === project || real.startsWith(project + '/')) {
      info.blocked = 'Executable resolves inside the project.';
    } else if (!fs.statSync(real).isFile()) {
      info.unavailable = 'Executable is not a file.';
    } else {
      fs.accessSync(real, fs.constants.X_OK);
      info.version = probeVersion(adapter.executable, Math.min(timeoutMs, 10000));
      if (info.version == null) info.unavailable = 'Version probe failed.';
      else info.available = true;
    }
  } catch (error) {
    if (!info.unavailable) {
      info.unavailable = error.code === 'ENOENT' ? 'Executable not found.' : String(error.message || error.code).slice(0, 120);
    }
  }
  info.credentialPresent = adapter.credentialEnv ? Boolean(process.env[adapter.credentialEnv]) : null;
  if (adapter.contractOnly) info.status = 'contract-only';
  else if (info.blocked) info.status = 'blocked';
  else if (!info.available) info.status = 'unavailable';
  else if (adapter.credentialEnv && !info.credentialPresent) info.status = 'unauthenticated';
  else info.status = 'ready';
  return info;
}

module.exports = {
  FAMILIES, REFUSE, adapterArgs, codexArgs, familyArgs, codexEnv, familyProfile,
  parseEvents, parseCodex, resolveAdapters, resolveAdapter, assertRunnable, availability,
};
