const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createHash } = require('node:crypto');

const root = path.join(os.homedir(), '.ai-dev-framework');
const manifest = path.join(root, '.managed.json');
const digest = value => createHash('sha256').update(value).digest('hex');
const stat = file => fs.lstatSync(file, { throwIfNoEntry: false });

function checkPath(file) {
  let cursor = path.resolve(file);
  for (;;) {
    if (stat(cursor)?.isSymbolicLink()) throw new Error(`Refusing to follow a link: ${cursor}`);
    const parent = path.dirname(cursor);
    if (parent === cursor) break;
    cursor = parent;
  }
}

function atomicWrite(file, content) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, content, { flag: 'wx', mode: stat(file)?.mode ?? 0o600 });
  try { fs.renameSync(tmp, file); } finally { fs.rmSync(tmp, { force: true }); }
}

function readManifest() {
  checkPath(manifest);
  if (!stat(manifest)) return new Map();
  const data = JSON.parse(fs.readFileSync(manifest, 'utf8'));
  if (data.format !== 'ai-dev-framework/1' || !Array.isArray(data.entries)) {
    throw new Error('Unrecognized .managed.json. Preserve it and inspect the installation before retrying.');
  }
  return new Map(data.entries);
}

function save(records) {
  atomicWrite(manifest, JSON.stringify({ format: 'ai-dev-framework/1', entries: [...records] }, null, 2));
}

function preserve(file) {
  console.error(`Preserved unmanaged or edited file: ${file}. Move it aside and retry to replace it.`);
  process.exitCode = 1;
  return false;
}

// Keep fingerprints, not copies of private configuration. Only manage whole generated files.
function write(file, content) {
  checkPath(file);
  const records = readManifest();
  const current = stat(file);
  const next = digest(content);
  if (current) {
    if (!current.isFile()) return preserve(file);
    const previous = digest(fs.readFileSync(file));
    if (previous === next) return true;
    if (records.get(file) !== previous) return preserve(file);
  }
  atomicWrite(file, content);
  records.set(file, next);
  save(records);
  return true;
}

const marker = '<!-- ai-dev-framework -->';
function block(file, content, prefix = '') {
  checkPath(file);
  const statBefore = stat(file);
  const existing = statBefore ? fs.readFileSync(file, 'utf8') : '';
  const parts = existing.split(marker);
  if (parts.length !== 1 && parts.length !== 3) return preserve(file);
  const records = readManifest();
  const key = `block:${file}`;
  const body = `\n${content.trimEnd()}\n`;
  const prior = records.get(key);
  if (parts.length === 3 && prior?.hash !== digest(parts[1])) {
    return parts[1] === body || preserve(file);
  }
  const before = existing ? parts[0] : prefix;
  const spacer = before && !before.endsWith('\n') ? '\n' : '';
  const next = `${before}${spacer}${marker}${body}${marker}${parts[2] ?? '\n'}`;
  if (existing !== next) {
    atomicWrite(file, next);
    const original = parts.length === 3 ? prior : {
      created: !statBefore, prefix: existing ? '' : prefix, spacer, beforeHash: digest(before + spacer),
    };
    records.set(key, { ...original, hash: digest(body) });
    save(records);
  }
}

function removeBlock(file) {
  checkPath(file);
  const records = readManifest();
  const key = `block:${file}`;
  if (!records.has(key)) return;
  if (!stat(file)) {
    records.delete(key);
    save(records);
    return;
  }
  if (!stat(file).isFile()) return preserve(file);
  const original = records.get(key);
  const parts = fs.readFileSync(file, 'utf8').split(marker);
  if (parts.length !== 3 || original.hash !== digest(parts[1])) return preserve(file);
  let before = parts[0];
  if (digest(before) === original.beforeHash) {
    if (original.spacer) before = before.slice(0, -1);
    if (original.prefix && parts[2] === '\n') before = '';
  }
  const rest = before + parts[2].replace(/^\n/, '');
  if (rest || !original.created) atomicWrite(file, rest);
  else fs.unlinkSync(file);
  records.delete(key);
  save(records);
}

function remove(files) {
  const records = readManifest();
  const dirs = new Set();
  for (const file of files) {
    if (!records.has(file)) continue;
    checkPath(file);
    if (stat(file)) {
      if (!stat(file).isFile() || records.get(file) !== digest(fs.readFileSync(file))) {
        preserve(file);
        continue;
      }
      fs.unlinkSync(file);
    }
    records.delete(file);
    dirs.add(path.dirname(file));
  }
  if (records.size) save(records);
  else fs.rmSync(manifest, { force: true });
  for (const dir of dirs) {
    if (dir !== root && stat(dir)?.isDirectory() && !fs.readdirSync(dir).length) fs.rmdirSync(dir);
  }
  if (stat(root)?.isDirectory() && !fs.readdirSync(root).length) fs.rmdirSync(root);
}

function linkedTargets() {
  const records = readManifest();
  const anchors = {
    claude: '.claude/CLAUDE.md',
    codex: '.codex/AGENTS.md',
    gemini: '.gemini/GEMINI.md',
    antigravity: '.gemini/antigravity-cli/AGENTS.md',
    cursor: '.cursor/rules/ai-dev-framework.mdc',
    windsurf: '.codeium/windsurf/memories/global_rules.md',
    antigravityide: '.gemini/antigravity-ide/global_workflows/ai-dev-framework.md',
  };
  const linked = Object.keys(anchors).filter(name => records.has(`block:${path.join(os.homedir(), anchors[name])}`));
  for (const [name, dir] of [['copilot', '.copilot'], ['opencode', '.config/opencode']]) {
    const prefix = path.join(os.homedir(), dir, 'skills') + path.sep;
    if ([...records.keys()].some(file => file.startsWith(prefix))) linked.push(name);
  }
  return linked;
}

module.exports = { write, block, removeBlock, remove, linkedTargets };
