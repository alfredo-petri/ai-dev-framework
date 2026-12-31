const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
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
  const executable = path.join(f.home, 'fake-opencode');
  const attempts = path.join(f.home, 'attempts');
  fs.writeFileSync(executable, `#!${process.execPath}
    const fs = require('node:fs');
    const { task, files, guidance } = JSON.parse(fs.readFileSync(0, 'utf8'));
    const config = JSON.parse(fs.readFileSync('.config/opencode/opencode.json'));
    if (process.argv.slice(2).join(' ') !== '--standalone run --model test/model' ||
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
    f.decide(partial.tasks[0].approvalId, 'revoke');
    assert.equal((await call('validate_handoff', { id })).changes, undefined);
    assert(!fs.readdirSync(path.join(f.home, '.adf-runtime'), { recursive: true }).some(x => x.includes('attempt-')));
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

test('signed upgrade uses an exact verified archive, refreshes linked skills and preserves edits', async t => {
  const f = fixture(t);
  const prefix = path.join(f.home, 'prefix');
  fs.mkdirSync(prefix);
  const npm = execFileSync('which', ['npm'], { encoding: 'utf8' }).trim();
  f.config.updates = { prefix, npm };
  f.save();
  const pkg = path.join(f.home, 'package');
  fs.mkdirSync(path.join(pkg, 'bin'), { recursive: true });
  for (const name of ['bin/cli.js', 'bin/managed.js', 'skills', 'tools', 'templates', 'agents', 'sub-agents',
    'agents.md', 'constitution.md', 'components-registry.md']) {
    fs.cpSync(path.join(__dirname, '..', name), path.join(pkg, name), { recursive: true });
  }
  fs.writeFileSync(path.join(pkg, 'bin/mcp.js'), 'module.exports = {};');
  const name = require('../package.json').name;
  const metadata = path.join(f.home, 'latest.json');
  const archive = path.join(f.home, 'adf.tgz');
  function pack(version) {
    fs.writeFileSync(path.join(pkg, 'package.json'), JSON.stringify({ name, version }));
    fs.writeFileSync(path.join(pkg, 'skills/update.md'), `upgrade fixture ${version}`);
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
  const local = { env: f.env, cwd: f.home, stdio: 'pipe' };
  execFileSync(process.execPath, [cli, 'install'], local);
  execFileSync(process.execPath, [cli, 'link', 'codex'], local);
  fs.mkdirSync(path.join(f.home, '.claude'));
  const wrapper = path.join(f.home, '.codex/skills/ai-df-skill-update/SKILL.md');
  await f.connect(async call => {
    await assert.rejects(call('search_update', {}), /unavailable/);
    pack('1.0.0');
    await assert.rejects(call('request_approval', { update: '1.0.0' }), /downgrade/);
    pack('9.0.0');
    const info = await call('search_update', {});
    assert(info.available && info.refreshNative && info.latest === '9.0.0');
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
    assert.deepEqual(result.integrations, ['codex']);
    assert.deepEqual(fs.readdirSync(path.join(f.home, '.claude')), []);
    assert.deepEqual(await apply(selected), result);
    assert.match(fs.readFileSync(wrapper, 'utf8'), /upgrade fixture 9\.0\.2/);
    const next = await call('search_update', {});
    assert.equal(next.managed, '9.0.2');
    assert.equal(next.global, '9.0.2');
    fs.writeFileSync(wrapper, 'personal edits');
    pack('9.0.3');
    const conflict = await call('request_approval', { update: '9.0.3' });
    f.decide(conflict.approvalId);
    assert.equal((await apply(conflict)).phase, 'refresh');
    assert.equal(fs.readFileSync(wrapper, 'utf8'), 'personal edits');
    assert.equal((await call('search_update', {})).repair, true);
    fs.renameSync(wrapper, wrapper + '.backup');
    const repair = await call('request_approval', { update: '9.0.3' });
    f.decide(repair.approvalId);
    assert.equal((await apply(repair)).state, 'passed');
    assert.match(fs.readFileSync(wrapper, 'utf8'), /upgrade fixture 9\.0\.3/);
    assert.equal((await call('search_update', {})).repair, false);
  }, ['--require', registry]);
});
