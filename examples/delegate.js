// End-to-end delegation with synthetic CSV data in a disposable home.
// Default: a simulated adapter. --opencode runs the real CLI against a local
// fake provider. --model contacts a real provider and may cost money.
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const { execFileSync } = require('node:child_process');
const { createHash, createPublicKey, generateKeyPairSync, sign } = require('node:crypto');
const { createInterface } = require('node:readline/promises');
const { parseArgs } = require('node:util');
const { withClient } = require('./client');
const { rows, encode } = require('./csv');
const { version } = require('../package.json');

const cli = path.resolve(__dirname, '../bin/cli.js');
const usage = `Usage:
  node examples/delegate.js                      Simulated adapter, no OpenCode
  node examples/delegate.js --opencode PATH      Real OpenCode process, fake local provider
  node examples/delegate.js --opencode PATH --model PROVIDER/MODEL --credential-env NAME_API_KEY
      --approver REVIEWER.pub --max-output-tokens N [--timeout-ms N]
                                                 Real provider. Sends synthetic data, may cost money.
Every delegation needs its own signature. A real provider always requires signatures from your reviewer key.`;

const expected = encode(rows);
const selection = JSON.stringify(rows.filter(r => r.status === 'ready').map(r => r.id).sort((a, b) => a - b)) + '\n';
const acceptance = {
  select: 'selection.json is a compact JSON array with the numeric IDs of records whose status is ready, in ascending order, ending with one newline',
  encode: 'export.csv has the header id,description,total and one line per record whose status is ready, in ascending ID order. ' +
    'Quote a field only if it contains a comma or a double quote, and double embedded quotes. Use LF line endings and end with one newline',
};

// Compares data only. Nothing written by a model is executed.
const verifier = `const fs = require('node:fs');
const expected = ${JSON.stringify({ select: ['selection.json', selection], encode: ['export.csv', expected] })};
const names = process.argv[2] === 'combined' ? ['select', 'encode'] : [process.argv[2]];
for (const name of names) {
  const [file, text] = expected[name];
  if (fs.readFileSync(file, 'utf8') !== text) process.exit(3);
}`;

function propose(task) {
  const text = task.id === 'select' ? selection : expected;
  const report = { objective: task.acceptance, context: 'Synthetic records', decisions: 'Canned answer',
    artifacts: task.files[0], risks: 'Not written by a model', nextSteps: 'Verify' };
  return JSON.stringify({ report, edits: [{ file: task.files[0], text }] });
}

// The wrapper fails the first encode attempt before anything is sent. It then
// either answers itself or starts the trusted OpenCode executable unchanged.
function wrapper({ home, opencode, port }) {
  const file = path.join(home, 'adapter');
  fs.writeFileSync(file, `#!${process.execPath}
const fs = require('node:fs');
const input = fs.readFileSync(0, 'utf8');
const { task } = JSON.parse(input);
const marker = ${JSON.stringify(path.join(home, 'injected'))};
if (task.id === 'encode' && !fs.existsSync(marker)) {
  fs.writeFileSync(marker, '');
  console.log(JSON.stringify({ type: 'error', error: { type: 'injected-failure' } }));
  process.exit(1);
}
${opencode ? `${port ? `const file = '.config/opencode/opencode.json';
const config = JSON.parse(fs.readFileSync(file, 'utf8'));
const model = config.providers.local.models.fake;
config.providers.local = { package: '@opencode/ai/providers/openai-compatible',
  settings: { baseURL: 'http://127.0.0.1:${port}/v1' },
  models: { fake: { ...model, limit: { context: 32000, ...model.limit }, cost: { input: 1, output: 2 } } } };
fs.writeFileSync(file, JSON.stringify(config));
` : ''}const { status } = require('node:child_process').spawnSync(${JSON.stringify(opencode)}, process.argv.slice(2),
  { input, stdio: ['pipe', 'inherit', 'inherit'] });
process.exitCode = status ?? 1;` : `const propose = ${propose};
const selection = ${JSON.stringify(selection)}, expected = ${JSON.stringify(expected)};
console.log(JSON.stringify({ type: 'text', part: { text: propose(task) } }));
console.log(JSON.stringify({ type: 'step_finish', part: { reason: 'stop', cost: 0,
  tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } } } }));`}
`, { mode: 0o700 });
  return file;
}

// An OpenAI-compatible endpoint on loopback that returns canned proposals.
async function fakeProvider() {
  const requests = [];
  const server = http.createServer((request, response) => {
    let body = '';
    request.on('data', chunk => { body += chunk; });
    request.on('end', () => {
      try {
        const { model, max_tokens: cap, max_completion_tokens: maxTokens = cap, tools, messages } = JSON.parse(body);
        const content = messages.at(-1).content;
        const text = typeof content === 'string' ? content : content.map(part => part.text).join('');
        requests.push({ model, maxTokens, tools: tools?.length ?? 0, text });
        const chunk = (delta, finish = null, used) => response.write(`data: ${JSON.stringify({
          id: 'fake', object: 'chat.completion.chunk', created: 1, model,
          choices: [{ index: 0, delta, finish_reason: finish }], ...(used ? { usage: used } : {}),
        })}\n\n`);
        const answer = propose(JSON.parse(text).task);
        response.writeHead(200, { 'content-type': 'text/event-stream' });
        chunk({ role: 'assistant', content: answer });
        chunk({}, 'stop', { prompt_tokens: 100, completion_tokens: 50, total_tokens: 150 });
        response.end('data: [DONE]\n\n');
      } catch { response.writeHead(400).end('{}'); }
    });
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  return { port: server.address().port, requests, close: () => { server.close(); server.closeAllConnections(); } };
}

async function run(options = {}) {
  const { opencode, model, credentialEnv, approver, maxOutputTokens = 2000, timeoutMs = 60000, log = () => {} } = options;
  const real = Boolean(model);
  if (real && !(opencode && credentialEnv && approver && options.maxOutputTokens)) throw new Error(usage);
  if (real && !process.env[credentialEnv]) throw new Error(`Set ${credentialEnv} in this process only.`);
  const keys = real ? null : generateKeyPairSync('ed25519');
  const publicKey = real ? createPublicKey(fs.readFileSync(approver)) : keys.publicKey;
  const home = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'adf-delegate-')));
  const provider = opencode && !real ? await fakeProvider() : null;
  const started = Date.now();
  try {
    const project = path.join(home, 'project');
    const policy = path.join(home, 'policy.json');
    fs.mkdirSync(project);
    fs.writeFileSync(path.join(project, 'orders.json'), JSON.stringify(rows, null, 2) + '\n');
    fs.writeFileSync(path.join(project, 'selection.json'), '[]\n');
    fs.writeFileSync(path.join(project, 'export.csv'), 'id,description,total\n');
    const before = fs.readdirSync(project).map(f => fs.readFileSync(path.join(project, f), 'utf8')).join('\0');
    fs.writeFileSync(path.join(home, 'verify.cjs'), verifier);
    const files = ['orders.json', 'selection.json', 'export.csv'];
    fs.writeFileSync(policy, JSON.stringify({
      project, files, approver: publicKey.export({ type: 'spki', format: 'pem' }), parallel: 2, timeoutMs,
      checks: Object.fromEntries(['select', 'encode', 'combined'].map(name =>
        [name, { executable: process.execPath, args: [path.join(home, 'verify.cjs'), name] }])),
      opencode: { executable: wrapper({ home, opencode: opencode && fs.realpathSync(opencode), port: provider?.port }),
        model: model ?? (opencode ? 'local/fake' : 'simulated/fixture'), files, maxContextBytes: 8192, maxOutputTokens,
        ...(real ? { credentialEnv } : {}) },
    }));
    const env = { HOME: home, USERPROFILE: home, PATH: process.env.PATH, ...(real ? { [credentialEnv]: process.env[credentialEnv] } : {}) };
    const sqlite = process.versions.node.startsWith('22.12.') ? ['--experimental-sqlite'] : [];
    const review = (...args) => execFileSync(process.execPath, [...sqlite, cli, 'review', policy, ...args], { env, cwd: home, stdio: 'pipe' });
    const attempts = [];
    async function approve(id) {
      const payload = review(id, 'approve');
      const exported = path.join(home, 'decision.json');
      const signature = exported + '.sig';
      fs.writeFileSync(exported, payload);
      if (keys) fs.writeFileSync(signature, sign(null, payload, keys.privateKey));
      else {
        console.error(`\nReview and sign on the reviewer device: ${exported}\nSave the detached signature as: ${signature}`);
        const prompt = createInterface({ input: process.stdin, output: process.stderr });
        const answer = await prompt.question('Type "signed" when it is there, or anything else to stop: ');
        prompt.close();
        if (answer !== 'signed') throw new Error('Stopped before sending. Nothing was approved.');
      }
      review(id, 'approve', signature);
      fs.unlinkSync(signature);
    }
    const agent = (name, target) => ({ id: name, owner: 'developer', agent: true, check: name,
      files: [target], readFiles: ['orders.json'], acceptance: acceptance[name] });
    const plan = (revision, tasks) => ({ revision, change: 'feature', publicContract: true, tasks });

    const result = await withClient(async call => {
      async function step(id, name, tool) {
        const { approvalId } = await call('request_approval', { id, task: name });
        await approve(approvalId);
        return async () => {
          const at = Date.now();
          const { state, reason, usage: used } = await call(tool, { id, task: name });
          if (tool === 'dispatch_subagent') attempts.push({ task: name, state, reason, ms: Date.now() - at, usage: (opencode && used) || null });
          log(`${name}: ${state}${reason ? ` (${reason})` : ''}`);
          return state;
        };
      }
      const delegate = async (id, name) => (await step(id, name, 'dispatch_subagent'))();
      log('One assignment');
      const first = await call('create_workflow', plan('single', [agent('select', 'selection.json')]));
      await delegate(first.id, 'select');
      const single = (await call('validate_handoff', { id: first.id })).state;

      log('Two independent assignments; the first encode attempt fails on purpose before sending');
      const { id } = await call('create_workflow', plan('parallel', [
        agent('select', 'selection.json'), agent('encode', 'export.csv'),
        { id: 'verify', owner: 'reviewer', check: 'combined', files: [], after: ['select', 'encode'], acceptance: 'Both files match the fixture' },
      ]));
      const ready = [await step(id, 'select', 'dispatch_subagent'), await step(id, 'encode', 'dispatch_subagent')];
      const [selected, failed] = await Promise.all(ready.map(start => start()));
      let recovered = failed;
      // Only the failed assignment gets a new signature and a second attempt.
      if (selected === 'passed' && failed === 'failed') recovered = await delegate(id, 'encode');
      if (selected === 'passed' && recovered === 'passed') await (await step(id, 'verify', 'run_command'))();
      const handoff = await call('validate_handoff', { id });
      return { single, parallel: handoff.state, changes: handoff.changes?.map(({ file, text }) =>
        ({ file, sha256: createHash('sha256').update(text).digest('hex') })) ?? [] };
    }, { args: [...sqlite, cli, 'mcp', '--runtime', policy], env, cwd: home });

    const injected = attempts.filter(a => a.reason?.includes('injected-failure')).length;
    const unchanged = fs.readdirSync(project).map(f => fs.readFileSync(path.join(project, f), 'utf8')).join('\0') === before;
    const known = attempts.map(a => a.usage).filter(Boolean);
    const total = key => opencode && known.length ? Number(known.reduce((sum, u) => sum + u[key], 0).toFixed(6)) : null;
    return {
      framework: version, adapter: !opencode ? 'simulated' : 'opencode',
      provider: real ? 'real' : opencode ? 'fake-loopback' : 'simulated',
      opencodeVersion: opencode ? execFileSync(fs.realpathSync(opencode), ['--version'],
        { env: { HOME: home, PATH: '/usr/bin:/bin' }, cwd: home, encoding: 'utf8' }).trim() : null,
      model: model ?? null, signatures: real ? 'external reviewer' : 'ephemeral test key',
      'dispatch/verify': { verified: attempts.filter(a => a.state === 'passed').length, attempts: attempts.length, injectedFailures: injected },
      // select runs once per workflow. More would mean passed work was repeated.
      unnecessaryRework: attempts.filter(a => a.task === 'select').length - 2,
      attempts, totalMs: Date.now() - started,
      usage: { inputTokens: total('inputTokens'), outputTokens: total('outputTokens'),
        cost: opencode && known.length && known.every(u => u.cost !== null) ? total('cost') : null },
      ...result, projectUnchanged: unchanged, integration: 'pending human review',
      ...(provider ? { providerRequests: provider.requests.map(({ text, ...rest }) => rest) } : {}),
    };
  } finally {
    provider?.close();
    fs.rmSync(home, { recursive: true, force: true });
  }
}

async function main() {
  let values;
  try {
    ({ values } = parseArgs({ options: {
      opencode: { type: 'string' }, model: { type: 'string' }, 'credential-env': { type: 'string' }, approver: { type: 'string' },
      'max-output-tokens': { type: 'string' }, 'timeout-ms': { type: 'string' }, help: { type: 'boolean' },
    } }));
  } catch { throw new Error(usage); }
  if (values.help) return console.log(usage);
  const number = name => values[name] === undefined ? undefined : Number(values[name]);
  const report = await run({ opencode: values.opencode, model: values.model, credentialEnv: values['credential-env'],
    approver: values.approver, maxOutputTokens: number('max-output-tokens'), timeoutMs: number('timeout-ms'), log: console.error });
  console.log(JSON.stringify(report, null, 2));
  if (report.parallel !== 'ready-for-human-review') process.exitCode = 1;
}

if (require.main === module) main().catch(error => { console.error(error.message); process.exitCode = 1; });
module.exports = { run };
