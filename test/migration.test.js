const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { createHash } = require('node:crypto');
const { spawnSync } = require('node:child_process');
const { name } = require('../package.json');

const digest = value => createHash('sha256').update(value).digest('hex');
function fixture(t) {
  const home = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'adf-migrate-')));
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  const options = { cwd: home, env: { HOME: home, USERPROFILE: home, PATH: process.env.PATH }, encoding: 'utf8' };
  const run = (...args) => spawnSync(process.execPath, [require.resolve('../examples/migration'), ...args], options);
  const check = (...args) => {
    const r = run('--inspect-legacy', '--running', '1.12.1', '--target', '2.1.0', ...args);
    assert.equal(r.status, 0, r.stderr);
    assert.ok(!r.stdout.includes(home));
    return JSON.parse(r.stdout);
  };
  function write(relative, text) {
    const file = path.join(home, relative);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, text);
    return file;
  }
  const catalog = version => write('.ai-dev-framework/package.json', JSON.stringify({ name, version }));
  const manifest = entries => write('.ai-dev-framework/.managed.json', JSON.stringify({
    format: 'ai-dev-framework/1', entries,
  }));
  return { home, options, run, check, write, catalog, manifest };
}

test('migration is opt-in and a clean MCP-only profile stays empty on repeat', t => {
  const f = fixture(t);
  assert.match(f.run().stdout, /--inspect-legacy/);
  assert.notEqual(f.run('--inspect-legacy', '--running', 'unknown', '--target', '2.x').status, 0);
  const first = f.check();
  assert.equal(first.legacy, 'absent');
  assert.equal(first.cleanup, undefined);
  assert.deepEqual(f.check(), first);
  assert.deepEqual(fs.readdirSync(f.home), []);
});

test('failed native refresh after package replacement recommends reconnection, never reinstall', t => {
  const f = fixture(t);
  const pkg = f.catalog('1.12.1');
  const link = f.write('.config/opencode/skills/ai-df-skill-write-tests/SKILL.md', 'managed');
  const block = f.write('.claude/CLAUDE.md', 'private\n<!-- ai-dev-framework -->\nbody\n<!-- ai-dev-framework -->\n');
  const manifest = f.manifest([[pkg, digest(fs.readFileSync(pkg))], [link, digest('managed')],
    [`block:${block}`, { hash: digest('\nbody\n'), beforeHash: digest('private\n'), created: false, spacer: '', prefix: '' }]]);
  const prefix = path.join(f.home, 'prefix');
  f.write(`prefix/lib/node_modules/${name}/package.json`, JSON.stringify({ name, version: '2.1.0' }));
  const pending = f.write('.adf-runtime/native-refresh.pending', '2.1.0');
  // Reproduce only the obsolete post-install call, not an upgrade.
  const failure = spawnSync(process.execPath, [require.resolve('../bin/cli'), 'update', '--offline', '--linked-only'], f.options);
  assert.equal(failure.status, 1);
  assert.match(failure.stderr, /Unsupported command/);
  const before = [manifest, link, pkg, pending, block].map(file => fs.readFileSync(file));
  const report = f.check('--prefix', prefix);
  assert.equal(report.running, '1.12.1');
  assert.equal(report.target, '2.1.0');
  assert.equal(report.installed, '2.1.0');
  assert.equal(report.pending, '2.1.0');
  assert.equal(report.catalog, '1.12.1');
  assert.equal(report.legacy, 'managed');
  assert.equal(report.links, 2);
  assert.match(report.next.join(' '), /already installed.*reconnect/i);
  assert.match(report.cleanup, /@1\.12\.0 uninstall$/);
  assert.doesNotMatch(JSON.stringify(report), /private|body|--linked-only/);
  assert.deepEqual(f.check('--prefix', prefix), report);
  assert.deepEqual([manifest, link, pkg, pending, block].map(file => fs.readFileSync(file)), before);
  fs.writeFileSync(pending, '2.10.0');
  const newer = f.check('--prefix', prefix);
  assert.equal(newer.cleanup, undefined);
  assert.match(newer.next.join(' '), /avoid a downgrade/);
  fs.writeFileSync(pending, '2.1.0');
  fs.writeFileSync(link, 'personal edit');
  const conflict = f.check();
  assert.equal(conflict.edited, 1);
  assert.equal(conflict.cleanup, undefined);
  assert.match(conflict.next.join(' '), /exit code 1/i);
  assert.equal(fs.readFileSync(link, 'utf8'), 'personal edit');
});

test('unmanaged, malformed, outside, missing and symbolic paths get preservation guidance only', t => {
  const f = fixture(t);
  const manual = () => {
    const report = f.check();
    assert.equal(report.legacy, 'manual');
    assert.equal(report.cleanup, undefined);
    assert.match(report.next.join(' '), /preserve/i);
  };
  const pkg = f.catalog('1.9.1');
  manual();
  f.manifest([[pkg, digest(fs.readFileSync(pkg))]]);
  manual();
  f.catalog('1.12.0');
  f.write('.ai-dev-framework/.managed.json', 'not JSON');
  manual();
  const entry = [pkg, digest(fs.readFileSync(pkg))];
  f.manifest([entry, [path.join(f.home, '.other'), digest('x')]]);
  manual();
  const link = path.join(f.home, '.claude/commands/ai-df-skill-write-tests.md');
  f.manifest([entry, [link, digest('x')]]);
  manual();
  f.write('.other/ai-df-skill-write-tests.md', 'x');
  fs.mkdirSync(path.dirname(path.dirname(link)));
  fs.symlinkSync(path.join(f.home, '.other'), path.dirname(link), 'dir');
  manual();
  assert.ok(fs.lstatSync(path.dirname(link)).isSymbolicLink());
  assert.equal(fs.readFileSync(path.join(f.home, '.other/ai-df-skill-write-tests.md'), 'utf8'), 'x');
});
