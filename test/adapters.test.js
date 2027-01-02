const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const { generateKeyPairSync, sign } = require('node:crypto');
const { withClient } = require('../examples/client');
const { plan, rows, encode } = require('../examples/csv');
const { assignment, runTask } = require('../bin/runtime/runner');
const { resolveAdapter, codexArgs, adapterArgs } = require('../bin/runtime/adapters');

const cli = require.resolve('../bin/cli');
const sqliteFlags = process.versions.node.startsWith('22.12.') ? ['--experimental-sqlite'] : [];

function fixture(t) {
  const home = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'adf-adapters-')));
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  const { privateKey, publicKey } = generateKeyPairSync('ed25519');
  const env = { HOME: home, USERPROFILE: home, PATH: process.env.PATH };
  const project = path.join(home, 'project');
  fs.mkdirSync(project);
  const file = path.join(home, 'policy.json');
  const write = (name, text) => fs.writeFileSync(path.join(project, name), text);
  write('select.js', 'select');
  write('csv.js', 'encode');
  const config = {
    project, files: ['select.js', 'csv.js'], approver: publicKey.export({ type: 'spki', format: 'pem' }),
    parallel: 2, timeoutMs: 5000,
    checks: { pass: { executable: process.execPath, args: ['-e', 'process.exit(0)'] } },
  };
  const save = () => fs.writeFileSync(file, JSON.stringify(config));
  save();
  const connect = fn => withClient(fn, { args: [...sqliteFlags, cli, 'mcp', '--runtime', file], env, cwd: home });
  function review(...args) {
    return execFileSync(process.execPath, [...sqliteFlags, cli, 'review', file, ...args],
      { env, cwd: home, stdio: 'pipe' });
  }
  function decide(id, decision = 'approve', key = privateKey) {
    const payload = review(id, decision);
    const signature = path.join(home, 'decision.sig');
    fs.writeFileSync(signature, sign(null, payload, key));
    return JSON.parse(review(id, decision, signature));
  }
  return { home, env, file, project, config, save, connect, write, decide, review };
}

const report = { objective: 'export', context: 'csv', decisions: 'csv', artifacts: 'file', risks: 'none', nextSteps: 'review' };

// A fake OpenCode CLI that prints one finished answer. `behavior` selects the
// proposal (valid / out-of-scope) or a hang for timeout/cancellation tests.
function fakeOpenCode(home, behavior = 'valid') {
  const file = path.join(home, `oc-${behavior}-${Math.random().toString(36).slice(2)}`);
  const valid = `const {task}=JSON.parse(fs.readFileSync(0,'utf8'));
console.log(JSON.stringify({type:'text',part:{text:JSON.stringify({report:${JSON.stringify(report)},edits:[{file:task.files[0],text:'10,20'}]})}}));
console.log(JSON.stringify({type:'step_finish',part:{reason:'stop',cost:0,tokens:{input:0,output:0,reasoning:0,cache:{read:0,write:0}}}}));`;
  const contract = `const {task}=JSON.parse(fs.readFileSync(0,'utf8'));
console.log(JSON.stringify({type:'text',part:{text:JSON.stringify({report:${JSON.stringify(report)},edits:[{file:'other.js',text:'x'}]})}}));
console.log(JSON.stringify({type:'step_finish',part:{reason:'stop',cost:0,tokens:{input:0,output:0,reasoning:0,cache:{read:0,write:0}}}}));`;
  const hang = 'setTimeout(()=>{},5000);';
  const body = behavior === 'contract' ? contract : behavior === 'hang' ? hang : valid;
  fs.writeFileSync(file, `#!${process.execPath}
const fs=require('node:fs');
if(process.argv[2]==='--version'){console.log('opencode 2.4.2');process.exit(0);}
${body}
`, { mode: 0o700 });
  return file;
}

function fakeCodex(home, capture, behavior) {
  const file = path.join(home, `codex-${behavior}-${Math.random().toString(36).slice(2)}`);
  const expectedArgs = JSON.stringify(codexArgs({ model: 'gpt-5.1-codex' }));
  const expected = encode(rows);
  const behave = {
    valid: `console.log(JSON.stringify({report:${JSON.stringify(report)},edits:[{file:'csv.js',text:${JSON.stringify(expected)}}]}));`,
    invalid: `console.log('this is not json');`,
    'out-of-scope': `console.log(JSON.stringify({report:${JSON.stringify(report)},edits:[{file:'other.js',text:'x'}]}));`,
    needsContext: `console.log(JSON.stringify({needsContext:true}));`,
    exit: `process.exit(7);`,
    hang: `setTimeout(()=>{},5000);`,
  }[behavior];
  fs.writeFileSync(file, `#!${process.execPath}
const fs=require('node:fs');
if(process.argv[2]==='--version'){console.log('codex-cli 0.180.0');process.exit(0);}
const input=fs.readFileSync(0,'utf8');
const {task,files}=JSON.parse(input);
fs.appendFileSync(${JSON.stringify(capture)},JSON.stringify({task:task.id,args:process.argv.slice(2),home:process.env.CODEX_HOME,files})+'\\n');
if(JSON.stringify(process.argv.slice(2))!==${JSON.stringify(expectedArgs)})process.exit(2);
if(!process.env.CODEX_HOME||!process.env.CODEX_HOME.endsWith('.codex'))process.exit(3);
${behave}
`, { mode: 0o700 });
  return file;
}

const agentTask = (over = {}) => ({ ...plan.tasks[0], agent: true, check: 'pass', ...over });
const singleAgent = (over = {}) => ({ ...plan, tasks: [agentTask(over)] });

test('codex contract at the runner level: verified proposal, refusals, timeout, cancellation and retry', async t => {
  const home = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'adf-codex-run-')));
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  const project = path.join(home, 'project');
  fs.mkdirSync(project);
  fs.writeFileSync(path.join(project, 'csv.js'), 'initial');
  const expected = encode(rows);
  const policy = {
    project, files: ['csv.js'], timeoutMs: 2000, parallel: 1,
    checks: { csv: { executable: process.execPath, args: ['-e', `const fs=require('node:fs');if(fs.readFileSync('csv.js','utf8')!==${JSON.stringify(expected)})process.exit(3);`] } },
    adapters: { cx: { family: 'codex', executable: null, model: 'gpt-5.1-codex', files: ['csv.js'], maxContextBytes: 8192 } },
  };
  const capture = path.join(home, 'capture.jsonl');
  const task = { id: 'encode', owner: 'developer', agent: true, check: 'csv', files: ['csv.js'], acceptance: 'Match CSV' };
  const store = { dir: home, policy };
  const snapshot = { 'csv.js': 'initial' };
  const attempt = (behavior, guard = () => {}) => {
    policy.adapters.cx.executable = fakeCodex(home, capture, behavior);
    const adapter = resolveAdapter(policy, task);
    const { input } = assignment(adapter, task, snapshot, undefined);
    return runTask(store, task, snapshot, guard, input);
  };

  const ok = await attempt('valid');
  assert.equal(ok.state, 'passed');
  assert.deepEqual(ok.edits, [{ file: 'csv.js', text: expected }]);
  await assert.rejects(attempt('invalid'), /Invalid Codex handoff/);
  await assert.rejects(attempt('out-of-scope'), /out-of-scope/);
  await assert.rejects(attempt('exit'), /Codex did not complete/);

  policy.timeoutMs = 300;
  await assert.rejects(attempt('hang'), /timed out/);
  policy.timeoutMs = 2000;

  let cancel = false;
  setTimeout(() => { cancel = true; }, 50);
  await assert.rejects(attempt('hang', () => { if (cancel) throw new Error('Authorization changed or request cancelled'); }), /cancel/i);

  const retry = await attempt('valid');
  assert.equal(retry.state, 'passed');

  const received = fs.readFileSync(capture, 'utf8').trim().split('\n').map(line => JSON.parse(line));
  assert.ok(received.length >= 2);
  for (const r of received) {
    assert.equal(r.task, 'encode');
    assert.deepEqual(r.files, { 'csv.js': 'initial' });
    assert.ok(r.home.endsWith('.codex'));
  }
});

test('named adapters require explicit selection and refuse the contract-only Codex family', async t => {
  const f = fixture(t);
  const oc = fakeOpenCode(f.home);
  const cx = path.join(f.home, 'codex');
  fs.writeFileSync(cx, `#!${process.execPath}\nconsole.log('codex-cli 0.180.0');\n`, { mode: 0o700 });

  f.config.adapters = {
    a: { family: 'opencode', executable: oc, model: 'test/a' },
    b: { family: 'opencode', executable: oc, model: 'test/b' },
  };
  f.save();
  await f.connect(async call => {
    await assert.rejects(call('create_workflow', singleAgent()), /More than one adapter/);
    await assert.rejects(call('create_workflow', singleAgent({ adapter: 'missing' })), /Unknown adapter/);
    const { id } = await call('create_workflow', singleAgent({ adapter: 'a' }));
    const { approvalId } = await call('request_approval', { id, task: 'select' });
    const { request } = JSON.parse(f.review(approvalId));
    assert.equal(request.action.adapterName, 'a');
    assert.equal(request.action.adapter.family, 'opencode');
    assert.deepEqual(request.action.args, adapterArgs(request.action.adapter));
    assert.ok(request.action.profile);
  });

  f.config.adapters = { cx: { family: 'codex', executable: cx, model: 'gpt-5.1-codex', files: ['csv.js'] } };
  f.save();
  await f.connect(async call => {
    const codexTask = { ...plan.tasks[1], agent: true, check: 'pass', adapter: 'cx' };
    await assert.rejects(call('create_workflow', { ...plan, tasks: [codexTask] }), /Codex delegation is disabled/);
  });
});

test('legacy opencode policies keep working and the signed action names the adapter', async t => {
  const f = fixture(t);
  f.config.opencode = { executable: fakeOpenCode(f.home), model: 'test/model' };
  f.save();
  await f.connect(async call => {
    const { id } = await call('create_workflow', singleAgent());
    const { approvalId } = await call('request_approval', { id, task: 'select' });
    const { request } = JSON.parse(f.review(approvalId));
    assert.equal(request.action.adapterName, 'opencode');
    assert.equal(request.action.adapter.family, 'opencode');
    assert.deepEqual(request.action.args, adapterArgs(request.action.adapter));
  });
});

test('check_adapter probes only --version, never leaks the credential, and blocks Codex', async t => {
  const f = fixture(t);
  f.config.opencode = { executable: fakeOpenCode(f.home), model: 'test/model', credentialEnv: 'ADF_TEST_API_KEY' };
  f.save();
  f.env.ADF_TEST_API_KEY = 'secret-value';
  await f.connect(async call => {
    const { adapters } = await call('check_adapter', {});
    assert.equal(adapters.length, 1);
    const [a] = adapters;
    assert.equal(a.name, 'opencode');
    assert.equal(a.status, 'ready');
    assert.equal(a.credentialPresent, true);
    assert.equal(a.credentialEnv, 'ADF_TEST_API_KEY');
    assert.match(a.version, /2\.4\.2/);
    assert.doesNotMatch(JSON.stringify(adapters), /secret-value/);
  });

  delete f.env.ADF_TEST_API_KEY;
  await f.connect(async call => {
    assert.equal((await call('check_adapter', {})).adapters[0].status, 'unauthenticated');
  });

  f.config.opencode = { executable: '/definitely/missing/opencode', model: 'test/model' };
  f.save();
  await f.connect(async call => {
    assert.equal((await call('check_adapter', {})).adapters[0].status, 'unavailable');
    assert.deepEqual((await call('inspect_files', {})).files, ['select.js', 'csv.js']);
  });

  const dir = path.join(f.home, 'not-a-bin');
  fs.mkdirSync(dir);
  f.config.opencode = { executable: dir, model: 'test/model' };
  f.save();
  await f.connect(async call => {
    assert.equal((await call('check_adapter', {})).adapters[0].status, 'unavailable');
  });

  const nonzero = path.join(f.home, 'oc-nonzero');
  fs.writeFileSync(nonzero, `#!${process.execPath}\nprocess.exit(3);\n`, { mode: 0o700 });
  f.config.opencode = { executable: nonzero, model: 'test/model' };
  f.save();
  await f.connect(async call => {
    assert.equal((await call('check_adapter', {})).adapters[0].status, 'unavailable');
  });

  const badShebang = path.join(f.home, 'oc-bad-shebang');
  fs.writeFileSync(badShebang, '#!/does/not/exist\n', { mode: 0o700 });
  f.config.opencode = { executable: badShebang, model: 'test/model' };
  f.save();
  await f.connect(async call => {
    assert.equal((await call('check_adapter', {})).adapters[0].status, 'unavailable');
  });

  f.config.opencode = undefined;
  f.config.adapters = { cx: { family: 'codex', executable: path.join(f.home, 'codex'), model: 'gpt-5.1-codex' } };
  fs.writeFileSync(path.join(f.home, 'codex'), `#!${process.execPath}\nconsole.log('codex-cli 0.180.0');\n`, { mode: 0o700 });
  f.save();
  await f.connect(async call => {
    const { adapters } = await call('check_adapter', {});
    assert.equal(adapters[0].status, 'contract-only');
    assert.equal(adapters[0].version, '0.180.0');
  });
});

test('adapter/dispatch metrics use fixed family/result labels with no adapter identity', async t => {
  const f = fixture(t);
  f.config.timeoutMs = 400;
  f.save();
  const dispatch = async (behavior, cancel = false) => {
    f.config.opencode = { executable: fakeOpenCode(f.home, behavior), model: 'test/model' };
    f.save();
    return f.connect(async call => {
      const { id } = await call('create_workflow', singleAgent());
      const ref = { id, task: 'select' };
      f.decide((await call('request_approval', ref)).approvalId);
      const promise = call('dispatch_subagent', ref);
      if (cancel) await call('cancel_workflow', { id });
      await promise;
    });
  };
  await dispatch('valid');
  await dispatch('contract');
  await dispatch('hang');
  await dispatch('hang', true);

  // A passing command check is not an adapter dispatch and must not add a row.
  await f.connect(async call => {
    const { id } = await call('create_workflow', { ...plan, tasks: [{ ...plan.tasks[0], check: 'pass' }] });
    const ref = { id, task: 'select' };
    f.decide((await call('request_approval', ref)).approvalId);
    assert.equal((await call('run_command', ref)).state, 'passed');
  });

  const metrics = JSON.parse(f.review('metrics'));
  const dispatchRows = metrics.filter(m => m.operation === 'adapter/dispatch');
  assert.equal(dispatchRows.length, 4, JSON.stringify(dispatchRows));
  const outcomes = dispatchRows.map(m => m.outcome);
  assert(outcomes.includes('opencode/verified'), JSON.stringify(outcomes));
  assert(outcomes.includes('opencode/contract'));
  assert(outcomes.includes('opencode/timeout'));
  assert(outcomes.includes('opencode/cancelled'));
  for (const o of outcomes) {
    assert.match(o, /^opencode\/(verified|verifier-failed|contract|timeout|cancelled|auth|unavailable|refused|execution)$/);
  }
  assert.doesNotMatch(JSON.stringify(metrics), /test\/model/);
  assert.doesNotMatch(JSON.stringify(metrics), /fakeOpenCode|adf-adapters/);
});

test('the supervised runtime exposes 20 tools, including read-only check_adapter', async t => {
  const f = fixture(t);
  f.config.opencode = { executable: fakeOpenCode(f.home), model: 'test/model' };
  f.save();
  await f.connect(async (call, client) => {
    const { tools } = await client.listTools();
    assert.equal(tools.length, 20);
    const check = tools.find(x => x.name === 'check_adapter');
    assert.ok(check);
    assert.equal(check.annotations.readOnlyHint, true);
  });
});
