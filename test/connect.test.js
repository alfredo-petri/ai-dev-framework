const test = require('node:test');
const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const { generateKeyPairSync } = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { connection, diagnose } = require('../examples/connect');
const { name, version } = require('../package.json');

function profile(t) {
  const home = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'adf profile ')));
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  const run = (args, bin = process.env.PATH) => {
    const result = spawnSync(process.execPath, [require.resolve('../examples/connect'), ...args], {
      cwd: home, env: { HOME: home, USERPROFILE: home, PATH: bin }, encoding: 'utf8', timeout: 15000,
    });
    assert.ifError(result.error);
    return result;
  };
  return { home, run };
}

test('read-only discovery works without Git and leaves empty and configured profiles untouched', t => {
  const { home, run } = profile(t);
  const local = run(['mcpServers'], home);
  assert.equal(local.status, 0, local.stderr);
  assert.deepEqual(JSON.parse(local.stdout).mcpServers.adf, {
    command: process.execPath, args: [require.resolve('../bin/cli'), 'mcp'],
  });
  assert.ok(local.stderr.includes(`ADF ${version} · read-only`));
  assert.match(local.stderr, /setup\/connect: 1\/1 .*ai-df-skill-write-tests \(\d+ ms\)/);
  assert.match(local.stderr, /Disconnected/);
  assert.deepEqual(fs.readdirSync(home), []);

  const prior = '{"mcp":{"servers":{"other":{"type":"local","command":["other"]}}}}';
  const file = path.join(home, 'opencode.json');
  fs.writeFileSync(file, prior);
  const second = run(['opencode']);
  assert.equal(second.status, 0, second.stderr);
  assert.deepEqual(JSON.parse(second.stdout).mcp.servers.adf, {
    type: 'local', command: [process.execPath, require.resolve('../bin/cli'), 'mcp'],
  });
  assert.deepEqual(fs.readdirSync(home), ['opencode.json']);
  assert.equal(fs.readFileSync(file, 'utf8'), prior);
});

test('reject ambiguous pins, missing releases and mismatched registry data before launching npx', async t => {
  for (const pin of ['latest', '1.12.1', '2.0.0 --runtime', '']) {
    assert.throws(() => connection(['opencode', '--pin', pin]), /exact published/);
  }
  const request = connection(['mcpServers', '--pin', '2.0.0']);
  assert.deepEqual(request.config.mcpServers.adf, {
    command: 'npx', args: ['-y', '--ignore-scripts', `${name}@2.0.0`, 'mcp'],
  });
  const registry = t.mock.method(globalThis, 'fetch', async () => new Response(null, { status: 404 }));
  await assert.rejects(diagnose(request), /not published/);
  registry.mock.mockImplementation(async () => Response.json({ name, version: '2.0.1' }));
  await assert.rejects(diagnose(request), /Cannot verify npm metadata/);
});

test('supervision is explicit; recover from missing Git, invalid policy and failed handshake without disclosing data',
  { skip: process.platform === 'win32' }, t => {
    const { home, run } = profile(t);
    const project = path.join(home, 'project');
    fs.mkdirSync(project);
    const policy = path.join(home, 'policy.json');
    const args = ['opencode', '--runtime', policy];
    const reject = (result, message) => {
      assert.equal(result.status, 1);
      assert.equal(result.stdout, '');
      assert.match(result.stderr, /setup\/connect: 0\/1/);
      assert.match(result.stderr, message);
      assert.doesNotMatch(result.stderr, /sentinel/);
    };
    reject(run(args, home), /Git is required/);
    fs.writeFileSync(policy, 'sentinel');
    reject(run(args), /Invalid runtime policy/);
    const save = approver => fs.writeFileSync(policy, JSON.stringify({ project, files: ['sentinel.js'], approver }));
    save('invalid-sentinel');
    reject(run(args), /Connection failed.*public key/);
    assert.equal(fs.existsSync(path.join(home, '.adf-runtime')), false);
    save(generateKeyPairSync('ed25519').publicKey.export({ type: 'spki', format: 'pem' }));
    const retry = run(args);
    assert.equal(retry.status, 0, retry.stderr);
    assert.match(retry.stderr, /supervised, files in scope: 1/);
    assert.doesNotMatch(retry.stderr, /sentinel/);
    const command = JSON.parse(retry.stdout).mcp.servers.adf.command;
    assert.deepEqual(command.slice(-3), ['mcp', '--runtime', policy]);
    assert.equal(command.includes('--experimental-sqlite'), process.versions.node.startsWith('22.12.'));
    assert.deepEqual(fs.readdirSync(project), []);
    assert.ok(fs.existsSync(path.join(home, '.adf-runtime')));
  });
