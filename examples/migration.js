// Standalone, local preflight. Never import this from the MCP server or the updater.
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createHash } = require('node:crypto');
const { parseArgs } = require('node:util');
const { name } = require('../package.json');

const usage = `Usage: node examples/migration.js --inspect-legacy --running X.Y.Z --target 2.Y.Z [--prefix /absolute/npm/prefix]
Only run if you authorize reading legacy metadata and recognized managed files in this home.
Supply your client's reported version and a verified release. No writes, downloads or execution.
For manual steps, see docs/migration.md.`;
const version = /^[12]\.(0|[1-9]\d{0,7})\.(0|[1-9]\d{0,7})$/;
const digest = data => createHash('sha256').update(data).digest('hex');

// Fail closed on links at any depth, special files, hard links and oversized input.
function stat(file) {
  const parent = path.dirname(file);
  if (parent !== file) {
    const directory = stat(parent);
    if (!directory) return undefined;
    if (!directory.isDirectory()) throw Error();
  }
  const info = fs.lstatSync(file, { throwIfNoEntry: false });
  if (info?.isSymbolicLink()) throw Error();
  return info;
}

function read(file) {
  const info = stat(file);
  if (!info) return null;
  if (!info.isFile() || info.nlink !== 1 || info.size > 524288) throw Error();
  const fd = fs.openSync(file, fs.constants.O_RDONLY | fs.constants.O_NOFOLLOW | fs.constants.O_NONBLOCK);
  try {
    const opened = fs.fstatSync(fd);
    if (opened.ino !== info.ino || opened.dev !== info.dev || opened.size !== info.size) throw Error();
    const bytes = Buffer.alloc(info.size + 1);
    if (fs.readSync(fd, bytes) !== info.size) throw Error();
    return new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes.subarray(0, info.size));
  } finally { fs.closeSync(fd); }
}

function installed(file) {
  const data = read(file);
  if (data === null) return null;
  const pkg = JSON.parse(data);
  if (pkg.name !== name || typeof pkg.version !== 'string' || !version.test(pkg.version)) throw Error();
  return pkg.version;
}

// Manifest keys are untrusted. Derive the finite set of locations independently.
function locations(home, root) {
  const { SKILL_WRAPPERS } = require('../bin/catalog');
  const { support } = require('../bin/mcp');
  const known = new Map();
  for (const file of ['package.json', '.last-check', ...support, ...SKILL_WRAPPERS.map(e => e.file)]) {
    known.set(path.join(root, file), 'catalog');
  }
  const workflows = '.gemini/antigravity-ide/global_workflows';
  for (const file of ['.claude/CLAUDE.md', '.codex/AGENTS.md', '.gemini/GEMINI.md',
    '.gemini/antigravity-cli/AGENTS.md', '.cursor/rules/ai-dev-framework.mdc',
    '.codeium/windsurf/memories/global_rules.md', `${workflows}/ai-dev-framework.md`]) {
    known.set(`block:${path.join(home, file)}`, 'block');
  }
  for (const { name } of SKILL_WRAPPERS) {
    for (const dir of ['.agents', '.config/opencode', '.codex', '.copilot', '.gemini/antigravity-cli']) {
      known.set(path.join(home, dir, 'skills', name, 'SKILL.md'), 'wrapper');
    }
    for (const dir of ['.claude/commands', workflows]) known.set(path.join(home, dir, `${name}.md`), 'wrapper');
  }
  return known;
}

function inspectCatalog(home, report) {
  const root = path.join(home, '.ai-dev-framework');
  const info = stat(root);
  if (!info) return 'absent';
  if (!info.isDirectory()) return 'manual';
  const pkg = path.join(root, 'package.json');
  report.catalog = installed(pkg);
  if (!/^1\.(10|11|12)\.\d+$/.test(report.catalog)) return 'manual';
  const data = JSON.parse(read(path.join(root, '.managed.json')));
  if (data?.format !== 'ai-dev-framework/1' || !Array.isArray(data.entries)) return 'manual';
  const known = locations(home, root);
  if (data.entries.length > known.size) return 'manual';
  let recordedPackage = false;
  for (const entry of data.entries) {
    if (!Array.isArray(entry) || entry.length !== 2) return 'manual';
    const [key, record] = entry;
    const kind = known.get(key);
    if (!kind) return 'manual';
    known.delete(key);
    const block = kind === 'block';
    const expected = block ? record?.hash : record;
    if (typeof expected !== 'string' || !/^[a-f0-9]{64}$/.test(expected)) return 'manual';
    let content = read(block ? key.slice(6) : key);
    if (content === null) return 'manual';
    if (block) {
      const parts = content.split('<!-- ai-dev-framework -->');
      if (parts.length !== 3 || typeof record.created !== 'boolean' ||
          typeof record.beforeHash !== 'string' || !/^[a-f0-9]{64}$/.test(record.beforeHash) ||
          !['', '\n'].includes(record.spacer) || typeof record.prefix !== 'string') return 'manual';
      content = parts[1];
    }
    if (kind !== 'catalog') report.links++;
    if (key === pkg) recordedPackage = true;
    if (digest(content) !== expected) report.edited++;
  }
  return recordedPackage && !report.edited ? 'managed' : 'manual';
}

function diagnose({ running, target, prefix }) {
  const home = os.homedir();
  const report = { running, target, installed: null, catalog: null, pending: null, links: 0, edited: 0 };
  try {
    if (prefix) report.installed = installed(path.join(prefix, 'lib/node_modules', name, 'package.json'));
    const pending = read(path.join(home, '.adf-runtime/native-refresh.pending'));
    if (pending !== null && !version.test(pending)) throw Error();
    report.pending = pending;
    report.legacy = inspectCatalog(home, report);
  } catch {
    report.legacy = 'manual';
  }
  const next = ['Back up client settings, the legacy home and custom instructions. Stop active workflows.'];
  if (report.pending) next.push('An old native refresh was interrupted. Preserve the marker; do not retry the 1.x updater.');
  const newer = [running, report.installed, report.pending].some(v =>
    v && v.localeCompare(target, 'en', { numeric: true }) > 0);
  if (newer) {
    next.push('Stop: a newer version was reported. Preserve existing files, verify the intended release and avoid a downgrade.');
    return { ...report, next };
  }
  if (report.installed === target) next.push('Target already installed. Do not reinstall to repair native files.');
  else if (prefix) next.push('The selected prefix does not confirm the target. Verify the package before switching.');
  if (running !== target) next.push(`Select ${name}@${target} mcp in the client and reconnect.`);
  next.push('Check server version, 27 prompts and search_skills → load_skill. Restore the previous pin and settings if verification fails.');
  if (report.legacy === 'managed') {
    next.push('After verification, review the optional cleanup command. Exit code 1 can mean edited files were preserved.');
    report.cleanup = `npx -y ${name}@1.12.0 uninstall`;
  } else if (report.legacy === 'manual') {
    next.push('Preserve uncertain files and links. Review manually; no automatic cleanup. A previous exit code 1 may indicate preserved edits.');
  }
  return { ...report, next };
}

function main() {
  const { values } = parseArgs({ options: {
    'inspect-legacy': { type: 'boolean' }, running: { type: 'string' }, target: { type: 'string' },
    prefix: { type: 'string' }, help: { type: 'boolean' },
  } });
  if (values.help || !values['inspect-legacy']) return console.log(usage);
  const { running, target, prefix } = values;
  if (!version.test(running) || !version.test(target) || !target.startsWith('2.') ||
      (prefix !== undefined && (!path.isAbsolute(prefix) || path.resolve(prefix) !== prefix))) throw Error();
  console.log(JSON.stringify(diagnose(values), null, 2));
}

if (require.main === module) {
  try { main(); } catch { console.error(usage); process.exitCode = 1; }
}
