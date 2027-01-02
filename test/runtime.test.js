const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync, spawnSync } = require('node:child_process');
const { generateKeyPairSync, sign, createHash } = require('node:crypto');
const { withClient } = require('../examples/client');
const { plan, rows, encode } = require('../examples/csv');

const cli = require.resolve('../bin/cli');
const sqliteFlags = process.versions.node.startsWith('22.12.') ? ['--experimental-sqlite'] : [];
function fixture(t) {
  const home = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'adf-runtime-')));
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
    checks: {
      pass: { executable: process.execPath, args: ['-e', 'process.exit(0)'] },
      fail: { executable: process.execPath, args: ['-e', 'process.exit(7)'] },
    },
  };
  const save = () => fs.writeFileSync(file, JSON.stringify(config));
  save();
  const connect = (fn, flags = []) =>
    withClient(fn, { args: [...sqliteFlags, ...flags, cli, 'mcp', '--runtime', file], env, cwd: home });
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

function single(check = 'pass') {
  return { ...plan, tasks: [{ ...plan.tasks[0], check }] };
}

test('offline reviewer confirms exact bytes; cancellation, wrong key, replay and revocation stay separate',
  { skip: process.platform !== 'linux' }, async t => {
    const f = fixture(t);
    const device = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'adf-reviewer-')));
    t.after(() => fs.rmSync(device, { recursive: true, force: true }));
    const file = path.join(device, 'decision.json');
    const key = path.join(device, '.adf-reviewer/reviewer.pem');
    function terminal(arg, input = '') {
      // A pseudo-terminal on Linux exercises the actual reviewer entry point.
      const r = spawnSync('script', ['-qec', '"$NODE" "$REVIEWER" "$ARG"', '/dev/null'], {
        cwd: device, timeout: 10000, encoding: 'utf8', input: input + '\n',
        env: { HOME: device, USERPROFILE: device, PATH: process.env.PATH, NODE: process.execPath,
          REVIEWER: require.resolve('../examples/reviewer'), ARG: arg, TERM: 'dumb' },
      });
      assert.ifError(r.error);
      assert.doesNotMatch(r.stdout, /BEGIN PRIVATE KEY/);
      return r;
    }
    assert.equal(terminal('init').status, 0);
    assert.equal(fs.statSync(key).mode & 0o077, 0);
    assert.notEqual(terminal('init').status, 0);
    f.config.approver = fs.readFileSync(path.join(device, '.adf-reviewer/reviewer.pub'), 'utf8');
    f.save();
    const signDecision = (id, decision, cancel = false, update = false) => {
      const bytes = f.review(id, decision);
      fs.writeFileSync(file, bytes);
      const token = createHash('sha256').update(bytes).digest('hex').slice(0, 12);
      const result = terminal(file, cancel ? '' : `${decision} ${token}`);
      if (update) {
        assert.match(result.stdout, /update_framework/);
        assert.match(result.stdout, /Destination: .*prefix/);
        assert.match(result.stdout, /Integrity: "sha512-/);
      } else {
        assert.match(result.stdout, /run_command/);
        assert.match(result.stdout, /csv-v2/);
        assert.match(result.stdout, /select\.js/);
      }
      assert.match(result.stdout, /Previous attempt/);
      if (cancel) {
        assert.match(result.stdout, /Cancelled/);
        assert.ok(!fs.existsSync(file + '.sig'));
        return;
      }
      assert.equal(result.status, 0, result.stdout);
      assert.match(result.stdout, /Import/);
      const sig = fs.readFileSync(file + '.sig');
      fs.unlinkSync(file + '.sig');
      const transfer = path.join(f.home, `${decision}.sig`);
      fs.writeFileSync(transfer, sig);
      return transfer;
    };
    const ref = await f.connect(async call => {
      const { id } = await call('create_workflow', single());
      const ref = { id, task: 'select' };
      const first = (await call('request_approval', ref)).approvalId;
      signDecision(first, 'approve', true);
      await assert.rejects(call('run_command', ref));
      const altered = JSON.parse(f.review(first, 'approve'));
      altered.request.action.plan.revision = 'different';
      altered.request.action.files = [];
      const changed = JSON.stringify(altered, null, 2) + '\n';
      fs.writeFileSync(file, changed);
      const token = createHash('sha256').update(changed).digest('hex').slice(0, 12);
      assert.equal(terminal(file, `approve ${token}`).status, 0);
      assert.throws(() => f.review(first, 'approve', file + '.sig'), /Invalid decision signature/);
      fs.unlinkSync(file + '.sig');
      const reject = signDecision(first, 'reject');
      assert.equal(JSON.parse(f.review(first, 'reject', reject)).state, 'rejected');
      const next = (await call('request_approval', ref)).approvalId;
      assert.notEqual(next, first);
      const signature = signDecision(next, 'approve');
      assert.throws(() => f.review(first, 'approve', signature));
      assert.throws(() => f.decide(next), /Invalid decision signature/);
      assert.equal(JSON.parse(f.review(next, 'approve', signature)).state, 'approved');
      assert.throws(() => f.review(next, 'approve', signature), /no longer applicable/);
      return { id, next };
    });
    await f.connect(async call => {
      const status = () => call('get_workflow_status', { id: ref.id });
      assert.equal((await status()).tasks[0].state, 'approved');
      const revoke = signDecision(ref.next, 'revoke');
      f.review(ref.next, 'revoke', revoke);
      assert.equal((await status()).tasks[0].state, 'revoked');
      await assert.rejects(call('run_command', { id: ref.id, task: 'select' }));
    });
    const prefix = path.join(f.home, 'prefix');
    fs.mkdirSync(prefix);
    f.config.updates = { prefix, npm: process.execPath };
    f.save();
    const registry = path.join(f.home, 'registry.cjs');
    fs.writeFileSync(registry, `global.fetch = async () => Response.json({
      name:'@alfredo-petri/ai-dev-framework', version:'9.0.0', dist:{integrity:'sha512-' + 'A'.repeat(86) + '=='}
    });`);
    await f.connect(async call => {
      const update = await call('request_approval', { update: '9.0.0' });
      const reject = signDecision(update.approvalId, 'reject', false, true);
      assert.equal(JSON.parse(f.review(update.approvalId, 'reject', reject)).state, 'rejected');
      await assert.rejects(call('update_framework', { approvalId: update.approvalId }), /Signed/);
      assert.deepEqual(fs.readdirSync(prefix), []);
    }, ['--require', registry]);
    assert.ok(!fs.existsSync(path.join(f.home, '.adf-reviewer')));
  });

test('runtime scopes files, bounds searches and never promotes a supplied report to evidence', async t => {
  const f = fixture(t);
  await f.connect(async (call, client) => {
    const { tools } = await client.listTools();
    assert.equal(tools.find(x => x.name === 'run_command').annotations.readOnlyHint, false);
    assert.equal(tools.find(x => x.name === 'search_update').annotations.openWorldHint, true);
    assert.equal((await call('inspect_files', { files: ['csv.js'] })).contents['csv.js'], 'encode');
    assert.deepEqual((await call('search_codebase', { query: 'nco' })).matches,
      [{ file: 'csv.js', line: 1, excerpt: 'encode' }]);
    f.write('csv.js', 'a\n'.repeat(120));
    assert.equal((await call('search_codebase', { query: 'a' })).truncated, true);
    const fields = { objective: 'test', context: 'csv', decisions: 'ok', artifacts: 'csv', risks: 'none', nextSteps: 'review' };
    assert.equal((await call('emit_structured_output', fields)).verified, false);
    await assert.rejects(call('emit_structured_output', { objective: 'test' }));
    for (const file of ['../policy.json', 'other.js', '/etc/passwd']) {
      await assert.rejects(call('inspect_files', { files: [file] }));
    }
    const dest = path.join(f.project, 'csv.js');
    fs.unlinkSync(dest);
    fs.symlinkSync(f.file, dest);
    await assert.rejects(call('search_codebase', { query: 'key' }), /regular text/);
    fs.unlinkSync(dest);
    fs.linkSync(f.file, dest);
    await assert.rejects(call('inspect_files', { files: ['csv.js'] }), /regular text/);
  });
  const metrics = JSON.parse(f.review('metrics'));
  assert.equal(metrics.find(m => m.operation === 'search_codebase' && m.outcome === 'ok').count, 2);
});

test('independent approvals survive reconnect, reject forgery, stale inputs, replay and revocation', async t => {
  const f = fixture(t);
  const ref = await f.connect(async call => {
    await assert.rejects(call('create_workflow', single('unknown')));
    const { id } = await call('create_workflow', single());
    const ref = { id, task: 'select' };
    await assert.rejects(call('run_command', { ...ref, approved: true }));
    await assert.rejects(call('run_command', ref));
    const first = await call('request_approval', ref);
    assert.deepEqual(await call('request_approval', ref), first);
    assert.throws(() => f.decide(first.approvalId, 'approve', generateKeyPairSync('ed25519').privateKey));
    f.decide(first.approvalId, 'reject');
    await assert.rejects(call('run_command', ref));
    const grant = await call('request_approval', ref);
    f.decide(grant.approvalId);
    assert.throws(() => f.decide(grant.approvalId));
    return ref;
  });
  await f.connect(async call => {
    const { id } = ref;
    f.write('csv.js', 'changed');
    await assert.rejects(call('run_command', ref));
    assert.equal((await call('validate_handoff', { id })).state, 'stale');
    f.write('csv.js', 'encode');
    const results = await Promise.allSettled([call('run_command', ref), call('run_command', ref)]);
    assert.equal(results.filter(r => r.status === 'fulfilled' && r.value.code === 0).length, 1);
    const review = await call('validate_handoff', { id });
    assert.equal(review.state, 'ready-for-human-review');
    f.decide(review.tasks[0].approvalId, 'revoke');
    assert.equal((await call('validate_handoff', { id })).state, 'blocked');
    await call('cancel_workflow', { id });
    await assert.rejects(call('request_approval', ref));
    assert.equal((await call('resume_workflow', { id })).state, 'cancelled');
  });
});

test('a lost coordinator requires reconciliation and a fresh signed attempt, never silent replay', async t => {
  const f = fixture(t);
  const ref = await f.connect(async call => {
    const { id } = await call('create_workflow', single());
    const { approvalId } = await call('request_approval', { id, task: 'select' });
    f.decide(approvalId);
    // End the coordinator after consuming the grant but before it can record a result.
    execFileSync(process.execPath, [...sqliteFlags, '-e', `
      const store = require(process.argv[1]).openStore(process.argv[2]);
      store.atomic(() => store.claim(store.find(process.argv[3])));
    `, require.resolve('../bin/runtime/store'), f.file, approvalId], { env: f.env, stdio: 'pipe' });
    return { id, task: 'select' };
  });
  await f.connect(async call => {
    const status = await call('resume_workflow', { id: ref.id });
    assert.equal(status.tasks[0].state, 'interrupted');
    await assert.rejects(call('run_command', ref));
    const grant = await call('request_approval', ref);
    assert.equal(JSON.parse(f.review(grant.approvalId)).request.previous.state, 'interrupted');
    f.decide(grant.approvalId);
    assert.equal((await call('run_command', ref)).state, 'passed');
  });
});

test('parallel OpenCode contract: partial failure, scoped retry, combined CSV check and human handoff', async t => {
  const f = fixture(t);
  f.config.files.push('private.txt');
  f.write('private.txt', 'never-forward-this');
  const executable = path.join(f.home, 'fake-opencode');
  const attempts = path.join(f.home, 'attempts');
  fs.writeFileSync(executable, `#!${process.execPath}
    const fs = require('node:fs');
    const input = fs.readFileSync(0, 'utf8');
    const { task, files, guidance } = JSON.parse(input);
    fs.appendFileSync(${JSON.stringify(attempts + '.jsonl')}, input);
    const config = JSON.parse(fs.readFileSync('.config/opencode/opencode.json'));
    if (JSON.stringify(process.argv.slice(2)) !== JSON.stringify(['--standalone','run','--format','json','--title','ADF task','--model','test/model']) ||
        config.permissions[0].effect !== 'deny' || !guidance.includes('refactor-engineer')) process.exit(1);
    const counter = ${JSON.stringify(attempts)};
    fs.appendFileSync(counter, task.id + '\\n');
    // The first worker cannot finish until its sibling starts.
    const deadline = Date.now() + 2000;
    while (fs.readFileSync(counter, 'utf8').trim().split('\\n').length < 2) {
      if (Date.now() > deadline) process.exit(2);
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 10);
    }
    const invalid = task.id === 'encode' && fs.readFileSync(counter,'utf8').split('encode').length === 2;
    const text = task.id === 'select' ? '10,20' : ${JSON.stringify(encode(rows))};
    const report = {objective:'export',context:task.id,decisions:'csv',artifacts:'file',risks:'none',nextSteps:'review'};
    console.log(JSON.stringify({report,edits:[{file:invalid?'select.js':task.files[0],text}]}));
  `, { mode: 0o700 });
  f.config.opencode = { executable, model: 'test/model' };
  f.config.checks.csv = { executable: process.execPath, args: ['-e', `
    const fs = require('node:fs');
    if (fs.readFileSync('select.js','utf8') !== '10,20' ||
        fs.readFileSync('csv.js','utf8') !== ${JSON.stringify(encode(rows))} ||
        !fs.statSync('.git').isFile()) process.exit(3);`] };
  f.save();
  await f.connect(async call => {
    const { id } = await call('create_workflow', { ...plan, tasks: plan.tasks.map(t => ({
      ...t, check: t.id === 'verify' ? 'csv' : 'pass', agent: t.id !== 'verify',
      ...(t.id !== 'verify' ? { role: 'ai-df-subagent-refactor-engineer' } : {}),
    })) });
    const grant = async task => f.decide((await call('request_approval', { id, task })).approvalId);
    await assert.rejects(grant('verify'));
    await grant('select');
    await grant('encode');
    const partial = await call('resume_workflow', { id });
    assert.deepEqual(partial.tasks.map(t => t.state), ['passed', 'failed', 'waiting'], JSON.stringify(partial.tasks));
    assert.match(partial.tasks[1].reason, /out-of-scope/);
    await grant('encode');
    assert.equal((await call('dispatch_subagent', { id, task: 'encode' })).state, 'passed');
    await grant('verify');
    assert.equal((await call('resume_workflow', { id })).state, 'ready-for-human-review');
    const handoff = await call('validate_handoff', { id });
    assert.equal(handoff.changes.find(f => f.file === 'csv.js').text, encode(rows));
    assert.equal(fs.readFileSync(path.join(f.project, 'csv.js'), 'utf8'), 'encode');
    assert.equal(fs.readFileSync(attempts, 'utf8').match(/select/g).length, 1);
    const received = fs.readFileSync(attempts + '.jsonl', 'utf8');
    assert.equal(/never-forward-this|private\.txt/.test(received), false, 'unexpected file sent to adapter');
    const packets = received.trim().split('\n').map(line => JSON.parse(line));
    assert.equal(packets.length, 3);
    for (const { task, files } of packets) {
      assert.deepEqual(files, task.id === 'select' ? { 'select.js': 'select' } : { 'csv.js': 'encode' });
    }
    f.decide(partial.tasks[0].approvalId, 'revoke');
    assert.equal((await call('validate_handoff', { id })).changes, undefined);
    assert(!fs.readdirSync(path.join(f.home, '.adf-runtime'), { recursive: true }).some(x => x.includes('attempt-')));
  });
});

test('delegated reads require both scopes; signed byte counts match the actual input after reconnect', async t => {
  const f = fixture(t);
  const executable = path.join(f.home, 'adapter');
  const capture = path.join(f.home, 'capture');
  fs.writeFileSync(executable, `#!${process.execPath}
    const fs = require('node:fs');
    const input = fs.readFileSync(0, 'utf8');
    const {task} = JSON.parse(input);
    fs.writeFileSync(${JSON.stringify(capture)} + task.id, input);
    if (task.id === 'missing') {
      console.log(JSON.stringify({needsContext:true}));
    } else {
      const report = {objective:'export',context:'x',decisions:'x',artifacts:'x',risks:'x',nextSteps:'x'};
      const file = task.id === 'bad' ? 'select.js' : task.files[0];
      console.log(JSON.stringify({report,edits:[{file,text:'ação ✓'}]}));
    }
  `, { mode: 0o700 });
  f.config.opencode = { executable, model: 'test/model' };
  f.save();
  const agent = { ...plan.tasks[1], check: 'pass', agent: true, readFiles: ['select.js'] };
  const create = (call, task) => call('create_workflow', { ...plan, tasks: [task] });
  await f.connect(async call => {
    await assert.rejects(create(call, agent), /scope/);
  });
  f.config.opencode.files = ['select.js', 'csv.js'];
  f.config.opencode.maxContextBytes = 4096;
  f.config.files.push('other.txt');
  f.write('other.txt', 'unrelated');
  f.save();
  const { id, context } = await f.connect(async call => {
    await assert.rejects(create(call, { ...agent, files: ['other.txt'] }), /scope/);
    for (const readFiles of [['other.txt'], ['csv.js'], ['select.js', 'select.js'], ['missing.js']]) {
      await assert.rejects(create(call, { ...agent, readFiles }), /scope/);
    }
    const { id } = await call('create_workflow', { ...plan, tasks: [
      { ...plan.tasks[0], agent: true, check: 'pass' },
      { ...agent, after: ['select'] },
      { ...plan.tasks[2], check: 'pass' },
    ] });
    const select = { id, task: 'select' };
    f.decide((await call('request_approval', select)).approvalId);
    assert.equal((await call('dispatch_subagent', select)).state, 'passed');
    const { approvalId } = await call('request_approval', { id, task: 'encode' });
    const { action } = JSON.parse(f.review(approvalId)).request;
    assert.deepEqual(action.files, ['csv.js', 'select.js']);
    assert.deepEqual(action.verifierFiles, f.config.files);
    assert.deepEqual(action.context.readOnly, ['select.js']);
    assert.deepEqual(action.context.writable, ['csv.js']);
    assert.equal(action.context.maxBytes, 4096);
    assert.equal(action.adapter.model, 'test/model');
    assert.ok(!JSON.stringify(action).includes('ação'));
    f.decide(approvalId);
    return { id, context: action.context };
  });
  await f.connect(async call => {
    const status = await call('resume_workflow', { id });
    assert.equal(status.tasks[1].state, 'passed');
    const input = fs.readFileSync(capture + 'encode', 'utf8');
    assert.deepEqual(JSON.parse(input).files, { 'select.js': 'ação ✓', 'csv.js': 'encode' });
    assert.equal(context.bytes, Buffer.byteLength(input));
    assert.equal(context.inputDigest, createHash('sha256').update(input).digest('hex'));
    assert.equal(context.fileBytes, Buffer.byteLength('ação ✓encode'));
    assert.equal(context.projectBytes, context.fileBytes + Buffer.byteLength('unrelated'));
    assert.doesNotMatch(input, /other\.txt|unrelated/);
    for (const task of ['bad', 'missing']) {
      const { id } = await create(call, { ...agent, id: task });
      f.decide((await call('request_approval', { id, task })).approvalId);
      const result = await call('dispatch_subagent', { id, task });
      assert.equal(result.state, 'failed');
      assert.match(result.reason, task === 'bad' ? /out-of-scope/ : /new approval/);
      await assert.rejects(call('dispatch_subagent', { id, task }), /Approved/);
    }
    const request = { id: (await create(call, agent)).id, task: 'encode' };
    f.decide((await call('request_approval', request)).approvalId);
    f.write('select.js', 'changed');
    await assert.rejects(call('dispatch_subagent', request), /Approved/);
    f.write('select.js', 'x'.repeat(4096));
    const oversized = await create(call, agent);
    await assert.rejects(call('request_approval', { id: oversized.id, task: 'encode' }), /byte limit/);
    fs.unlinkSync(path.join(f.project, 'select.js'));
    fs.symlinkSync('csv.js', path.join(f.project, 'select.js'));
    await assert.rejects(create(call, agent), /regular text file/);
    assert.equal(fs.readFileSync(capture + 'encode', 'utf8'), input);
  });
});

test('nonzero results, timeouts and cancellation are never successful evidence', async t => {
  const f = fixture(t);
  f.config.timeoutMs = 400;
  f.config.checks.slow = { executable: process.execPath, args: ['-e', 'setTimeout(()=>{},5000)'] };
  f.save();
  await f.connect(async call => {
    for (const check of ['fail', 'slow', 'cancel']) {
      const { id } = await call('create_workflow', single(check === 'cancel' ? 'slow' : check));
      const ref = { id, task: 'select' };
      f.decide((await call('request_approval', ref)).approvalId);
      const promise = call('run_command', ref);
      if (check === 'cancel') await call('cancel_workflow', { id });
      const result = await promise;
      if (check === 'fail') assert.equal(result.code, 7);
      if (check === 'slow') assert.match(result.reason, /timed out/);
      assert.notEqual((await call('validate_handoff', { id })).state, 'ready-for-human-review');
    }
  });
});

test('signed upgrade verifies the exact package, detects target drift and requires reconnection', async t => {
  const f = fixture(t);
  const prefix = path.join(f.home, 'prefix');
  fs.mkdirSync(prefix);
  const npm = execFileSync('which', ['npm'], { encoding: 'utf8' }).trim();
  f.config.updates = { prefix, npm };
  f.save();
  const pkg = path.join(f.home, 'package');
  fs.mkdirSync(path.join(pkg, 'bin'), { recursive: true });
  fs.copyFileSync(cli, path.join(pkg, 'bin/cli.js'));
  fs.writeFileSync(path.join(pkg, 'bin/mcp.js'), 'module.exports = {};');
  const name = require('../package.json').name;
  const metadata = path.join(f.home, 'latest.json');
  const archive = path.join(f.home, 'adf.tgz');
  function pack(version) {
    fs.writeFileSync(path.join(pkg, 'package.json'), JSON.stringify({ name, version }));
    execFileSync('tar', ['-czf', archive, 'package'], { cwd: f.home });
    const integrity = 'sha512-' + createHash('sha512').update(fs.readFileSync(archive)).digest('base64');
    fs.writeFileSync(metadata, JSON.stringify({ name, version, dist: { integrity } }));
  }
  const registry = path.join(f.home, 'registry.cjs');
  fs.writeFileSync(registry, `
    const fs = require('node:fs');
    global.fetch = async url => {
      if (!url.startsWith('https://registry.npmjs.org/@alfredo-petri')) throw Error('Unknown origin');
      if (!fs.existsSync('latest.json')) return new Response('', {status:503});
      return new Response(fs.readFileSync(url.endsWith('/latest') ? 'latest.json' : 'adf.tgz'));
    };`);
  await f.connect(async call => {
    await assert.rejects(call('search_update', {}), /unavailable/);
    pack('1.0.0');
    await assert.rejects(call('request_approval', { update: '1.0.0' }), /downgrade/);
    pack('9.0.0');
    const info = await call('search_update', {});
    assert(info.available && info.latest === '9.0.0');
    assert.equal(info.target, prefix);
    assert.equal(info.running, require('../package.json').version);
    const stale = await call('request_approval', { update: info.latest });
    const apply = ({ approvalId }) => call('update_framework', { approvalId });
    await assert.rejects(apply(stale), /Signed/);
    f.decide(stale.approvalId);
    pack('9.0.1');
    await assert.rejects(apply(stale), /changed/);
    const corrupt = await call('request_approval', { update: '9.0.1' });
    f.decide(corrupt.approvalId);
    fs.appendFileSync(archive, 'corrupt');
    assert.equal((await apply(corrupt)).phase, 'download');
    assert.equal((await call('search_update', {})).global, null);
    pack('9.0.2');
    const selected = await call('request_approval', { update: '9.0.2' });
    f.decide(selected.approvalId);
    const result = await apply(selected);
    assert.equal(result.state, 'passed', JSON.stringify(result));
    assert.equal(result.installed, '9.0.2');
    assert.equal(result.restartRequired, true);
    assert.match(result.next, /reconnect/);
    assert(fs.existsSync(result.cli));
    assert.deepEqual(await apply(selected), result);
    const next = await call('search_update', {});
    assert(next.restartRequired);
    assert.equal(next.global, '9.0.2');
    assert.equal((await call('request_approval', { update: '9.0.2' })).state, 'installed');
    pack('9.0.3');
    const conflict = await call('request_approval', { update: '9.0.3' });
    f.decide(conflict.approvalId);
    fs.writeFileSync(path.resolve(result.cli, '../../package.json'), JSON.stringify({ name, version: '9.0.4' }));
    await assert.rejects(apply(conflict), /changed/);
    assert.equal((await call('search_update', {})).downgrade, true);
  }, ['--require', registry]);
});
