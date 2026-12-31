const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { spawnSync } = require('node:child_process');
const { SKILL_WRAPPERS } = require('../bin/cli');

function sandbox(t) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'adf-test-'));
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  const file = (...parts) => path.join(home, ...parts);
  const run = (args, expected = 0) => {
    const result = spawnSync(process.execPath, [require.resolve('../bin/cli'), ...args.split(' ')], {
      cwd: home, encoding: 'utf8', timeout: 15000,
      env: { HOME: home, USERPROFILE: home, PATH: path.dirname(process.execPath) },
    });
    assert.equal(result.status, expected, `${args}: ${result.stderr}`);
    return result.stdout + result.stderr;
  };
  return { file, run };
}

test('each native adapter can link alone without a pre-installed shared catalog', t => {
  for (const [agent, dir] of Object.entries({
    codex: '.codex', copilot: '.copilot', antigravity: '.gemini/antigravity-cli', opencode: '.agents',
  })) {
    const { file, run } = sandbox(t);
    run('install');
    run(`link ${agent}`);
    for (const item of SKILL_WRAPPERS) {
      const doc = fs.readFileSync(file(dir, 'skills', item.name, 'SKILL.md'), 'utf8');
      assert(doc.startsWith(`---\nname: ${item.name}\n`));
      assert(doc.includes(fs.readFileSync(file('.ai-dev-framework', item.file), 'utf8').trim()));
    }
    run('uninstall');
    assert(!fs.existsSync(file('.ai-dev-framework')));
  }
});

test('legacy migration is explicit, recoverable and repeatable after an interruption', t => {
  const { file, run } = sandbox(t);
  const legacy = file('.ai-dev-framework');
  fs.mkdirSync(legacy);
  const old = { name: '@alfredo-petri/ai-dev-framework', version: '1.9.1' };
  fs.writeFileSync(path.join(legacy, 'package.json'), JSON.stringify(old));
  fs.writeFileSync(path.join(legacy, 'local.txt'), 'private customization');
  assert.match(run('install', 1), /backup-legacy/);
  assert.deepEqual(fs.readdirSync(legacy).sort(), ['local.txt', 'package.json']);
  run('install --backup-legacy');
  run('install --backup-legacy');
  const backups = fs.readdirSync(file()).filter(name => name.startsWith('.ai-dev-framework-backup-'));
  assert.equal(backups.length, 1);
  assert.equal(fs.readFileSync(file(backups[0], 'original', 'local.txt'), 'utf8'), 'private customization');
  run('uninstall');
  fs.renameSync(file(backups[0], 'original'), legacy);
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(legacy, 'package.json'))), old);
});

test('restore missing final newline and empty instructions; preserve edits inside a block', t => {
  const { file, run } = sandbox(t);
  run('install');
  for (const [dir, name, text] of [['.codex', 'AGENTS.md', 'keep'], ['.gemini', 'GEMINI.md', ''], ['.claude', 'CLAUDE.md', 'me']]) {
    fs.mkdirSync(file(dir));
    fs.writeFileSync(file(dir, name), text);
  }
  run('link --all');
  const target = file('.claude', 'CLAUDE.md');
  const edited = fs.readFileSync(target, 'utf8').replace('## AI Dev Framework', '## Custom instructions');
  fs.writeFileSync(target, edited);
  run('link claude', 1);
  run('uninstall', 1);
  assert.equal(fs.readFileSync(target, 'utf8'), edited);
  assert.equal(fs.readFileSync(file('.codex', 'AGENTS.md'), 'utf8'), 'keep');
  assert.equal(fs.readFileSync(file('.gemini', 'GEMINI.md'), 'utf8'), '');
});

test('preserve unrelated instructions, edited files and siblings through update and removal', t => {
  const { file, run } = sandbox(t);
  fs.mkdirSync(file('.codex'));
  fs.writeFileSync(file('.codex', 'instructions.md'), 'personal');
  const rules = file('.codex', 'AGENTS.md');
  fs.writeFileSync(rules, 'Existing instructions\n');
  run('install');
  run('link codex');
  const original = fs.readFileSync(rules, 'utf8');
  run('link codex');
  assert.equal(fs.readFileSync(rules, 'utf8'), original);
  const dir = file('.codex', 'skills', SKILL_WRAPPERS[0].name);
  fs.writeFileSync(path.join(dir, 'SKILL.md'), 'modified');
  fs.writeFileSync(path.join(dir, 'personal.md'), 'notes');
  fs.writeFileSync(file('.ai-dev-framework', 'local.txt'), 'local');
  assert.match(run('update --offline', 1), /Preserved/);
  run('uninstall', 1);
  assert.equal(fs.readFileSync(rules, 'utf8'), 'Existing instructions\n');
  assert.equal(fs.readFileSync(file('.codex', 'instructions.md'), 'utf8'), 'personal');
  assert.equal(fs.readFileSync(path.join(dir, 'SKILL.md'), 'utf8'), 'modified');
  assert.equal(fs.readFileSync(path.join(dir, 'personal.md'), 'utf8'), 'notes');
  assert.equal(fs.readFileSync(file('.ai-dev-framework', 'local.txt'), 'utf8'), 'local');
});

test('decline name collisions and dangling links; resolve conflict and retry', t => {
  const { file, run } = sandbox(t);
  run('link codex', 1);
  run('install');
  run('link unknown', 1);
  const dir = file('.copilot', 'skills', SKILL_WRAPPERS[0].name);
  fs.mkdirSync(dir, { recursive: true });
  const target = path.join(dir, 'SKILL.md');
  fs.writeFileSync(target, 'another author');
  run('link copilot', 1);
  assert.equal(fs.readFileSync(target, 'utf8'), 'another author');
  fs.renameSync(target, file('backup'));
  fs.symlinkSync(file('missing'), target);
  assert.match(run('link copilot', 1), /Refusing to follow/);
  assert.equal(fs.readlinkSync(target), file('missing'));
  fs.unlinkSync(target);
  run('link copilot');
  assert(fs.statSync(target).isFile());
});

test('repeated install, link-all, project injection and offline update stay idempotent', t => {
  const { file, run } = sandbox(t);
  for (const dir of ['.claude', '.gemini', '.cursor']) fs.mkdirSync(file(dir));
  run('install');
  run('install');
  run('link --all');
  run('inject cursor');
  const target = file('.cursor', 'rules', 'ai-dev-framework.mdc');
  const before = fs.readFileSync(target, 'utf8');
  run('inject cursor');
  run('update --offline');
  assert.equal(fs.readFileSync(target, 'utf8'), before);
  assert.match(run('status'), /installed/);
  assert.equal(fs.readdirSync(file('.claude', 'commands')).length, 27);
  run('uninstall');
  run('uninstall');
});
