const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawn } = require('node:child_process');
const { generateKeyPairSync, sign } = require('node:crypto');
const { parseEvents, adapterArgs } = require('../bin/runtime/runner');
const { run } = require('../examples/delegate');

const text = value => ({ type: 'text', part: { text: value } });
const finish = (reason = 'stop', cost = 0.01) => ({ type: 'step_finish', part: { reason, cost,
  tokens: { input: 10, output: 5, reasoning: 1, cache: { read: 2, write: 0 } } } });
const lines = (...events) => events.map(e => JSON.stringify(e)).join('\n') + '\n';

test('OpenCode events: one finished answer, known usage, nothing invented and no provider text in errors', () => {
  const ok = parseEvents(lines({ type: 'step_start' }, text('{"a":1}'), finish()), 0);
  assert.deepEqual(ok.result, { a: 1 });
  assert.deepEqual(ok.usage, { steps: 1, inputTokens: 10, outputTokens: 5, reasoningTokens: 1,
    cacheReadTokens: 2, cacheWriteTokens: 0, cost: 0.01 });
  assert.equal(parseEvents(lines(text('{}'), finish('stop', 0)), 0).usage.cost, null);
  assert.deepEqual(parseEvents('{\n  "a": 1\n}\n', 0), { result: { a: 1 } });
  for (const events of [
    [text('{}')], [finish()], [text('{}'), text('{}'), finish()], [text('{}'), finish('length')],
    [text('{}'), finish(), finish()], [{ type: 'tool_use', part: {} }, text('{}'), finish()],
    [text('{}'), { type: 'step_finish', part: { reason: 'stop' } }],
  ]) assert.throws(() => parseEvents(lines(...events), 0), /Invalid OpenCode handoff/);
  assert.throws(() => parseEvents(lines(text('{}'), finish()) + 'not JSON', 0), /Invalid OpenCode handoff/);
  assert.throws(() => parseEvents('', 0), /Invalid OpenCode handoff/);
  const failed = [finish('length'), { type: 'error', error: { type: 'provider.invalid-request', message: 'PRIVATE' } }];
  for (const code of [0, 1]) {
    assert.throws(() => parseEvents(lines(...failed), code), error =>
      error.message === 'OpenCode did not complete (provider.invalid-request)' && error.usage.inputTokens === 10);
  }
  assert.throws(() => parseEvents(lines({ type: 'error', error: { type: 'PRIVATE text' } }), 1), { message: 'OpenCode did not complete' });
});

test('simulated journey: one assignment, two fronts, scoped retry and human handoff', async () => {
  const report = await run();
  assert.equal(report.provider, 'simulated');
  assert.deepEqual(report['dispatch/verify'], { verified: 3, attempts: 4, injectedFailures: 1 });
  assert.equal(report.unnecessaryRework, 0);
  assert.deepEqual([report.single, report.parallel], ['ready-for-human-review', 'ready-for-human-review']);
  assert.equal(report.projectUnchanged, true);
  assert.deepEqual(report.usage, { inputTokens: null, outputTokens: null, cost: null });
});

test('a real provider needs an explicit model, limit, credential and an external signature for every dispatch', async t => {
  await assert.rejects(run({ model: 'example/model', opencode: process.execPath }), /Usage/);
  await assert.rejects(run({ model: 'example/model', opencode: process.execPath, credentialEnv: 'ADF_MISSING_API_KEY',
    approver: 'x', maxOutputTokens: 10 }), /Set ADF_MISSING_API_KEY/);
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'adf-delegate-test-')));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const { privateKey, publicKey } = generateKeyPairSync('ed25519');
  const approver = path.join(dir, 'reviewer.pub');
  const opencode = path.join(dir, 'opencode');
  const capture = path.join(dir, 'capture');
  fs.writeFileSync(approver, publicKey.export({ type: 'spki', format: 'pem' }));
  // Stands in for the CLI. No provider is contacted in this test.
  fs.writeFileSync(opencode, `#!${process.execPath}
    const fs = require('node:fs');
    if (process.argv[2] === '--version') return console.log('fixture');
    const { task } = JSON.parse(fs.readFileSync(0, 'utf8'));
    const { providers } = JSON.parse(fs.readFileSync('.config/opencode/opencode.json', 'utf8'));
    fs.appendFileSync(${JSON.stringify(capture)}, JSON.stringify({ task: task.id, args: process.argv.slice(2),
      key: process.env.ADF_TEST_API_KEY, providers }) + '\\n');
    console.log(JSON.stringify({ type: 'text', part: { text: '{"needsContext":true}' } }));
    console.log(JSON.stringify(${JSON.stringify(finish())}));
  `, { mode: 0o700 });
  async function journey(answers) {
    const child = spawn(process.execPath, [require.resolve('../examples/delegate'), '--opencode', opencode,
      '--model', 'example/team/model', '--credential-env', 'ADF_TEST_API_KEY', '--approver', approver, '--max-output-tokens', '77'],
    { env: { PATH: process.env.PATH, HOME: dir, ADF_TEST_API_KEY: 'test-only-key' } });
    const decisions = [];
    let stdout = '', stderr = '', seen = 0;
    child.stdout.on('data', chunk => { stdout += chunk; });
    child.stderr.on('data', chunk => {
      stderr += chunk;
      const prompts = stderr.split('anything else to stop: ').length - 1;
      if (prompts === seen) return;
      seen = prompts;
      const exported = [...stderr.matchAll(/reviewer device: (.+)/g)].at(-1)[1];
      const payload = fs.readFileSync(exported);
      decisions.push(JSON.parse(payload));
      if (answers) fs.writeFileSync(exported + '.sig', sign(null, payload, privateKey));
      child.stdin.write(answers ? 'signed\n' : 'stop\n');
    });
    const code = await new Promise(resolve => child.on('close', resolve));
    assert.doesNotMatch(stdout + stderr, /test-only-key/);
    return { code, stdout, stderr, decisions };
  }
  const stopped = await journey(false);
  assert.equal(stopped.code, 1);
  assert.match(stopped.stderr, /Nothing was approved/);
  assert.ok(!fs.existsSync(capture));
  const { code, stdout, decisions } = await journey(true);
  assert.equal(code, 1);
  const report = JSON.parse(stdout);
  assert.deepEqual([report.provider, report.signatures, report.model], ['real', 'external reviewer', 'example/team/model']);
  assert.equal(report['dispatch/verify'].verified, 0);
  assert.equal(report.attempts.length, decisions.length);
  assert.equal(report.usage.inputTokens, 20);
  const sent = fs.readFileSync(capture, 'utf8').trim().split('\n').map(line => JSON.parse(line));
  assert.deepEqual(sent.map(s => s.task), ['select', 'select']);
  for (const { action } of decisions.map(d => d.request)) {
    assert.deepEqual(action.args, adapterArgs(action.adapter));
    assert.equal(action.adapter.maxOutputTokens, 77);
  }
  for (const { args, key, providers } of sent) {
    assert.deepEqual(args, decisions[0].request.action.args);
    assert.equal(key, 'test-only-key');
    assert.deepEqual(providers, { example: { models: { 'team/model': { limit: { output: 77 } } } } });
  }
});

// Opt-in: ADF_E2E_OPENCODE=/absolute/path/to/opencode. Loopback provider, no credential.
test('real OpenCode process sends one request per approved dispatch, without tools or a title request',
  { skip: !process.env.ADF_E2E_OPENCODE }, async () => {
    const report = await run({ opencode: process.env.ADF_E2E_OPENCODE, maxOutputTokens: 1234 });
    assert.equal(report.provider, 'fake-loopback');
    assert.equal(report.parallel, 'ready-for-human-review');
    assert.deepEqual(report.providerRequests, Array(3).fill({ model: 'fake', maxTokens: 1234, tools: 0 }));
    assert.deepEqual(report.usage, { inputTokens: 300, outputTokens: 150, cost: 0.0006 });
    console.log(JSON.stringify({ opencode: report.opencodeVersion, 'dispatch/verify': report['dispatch/verify'], totalMs: report.totalMs }));
  });
