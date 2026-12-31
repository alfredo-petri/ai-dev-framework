const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { createHash } = require('node:crypto');
const { z } = require('zod');
const { execute, environment } = require('./runner');
const { digest } = require('./workspace');
const { linkedTargets } = require('../managed');
const { name, version } = require('../../package.json');

const stable = z.string().regex(/^(0|[1-9]\d{0,7})\.(0|[1-9]\d{0,7})\.(0|[1-9]\d{0,7})$/);
const registry = 'https://registry.npmjs.org';
const native = () => path.join(os.homedir(), '.ai-dev-framework');
function installed(root) {
  const file = path.join(root, 'package.json');
  if (!fs.existsSync(file)) return null;
  const pkg = JSON.parse(fs.readFileSync(file, 'utf8'));
  if (pkg.name !== name) throw new Error('Unexpected package at installation target');
  return stable.parse(pkg.version);
}
function compare(a, b) {
  const right = b.split('.').map(Number);
  return a.split('.').map((v, i) => Number(v) - right[i]).find(Boolean) || 0;
}

async function download(url, limit) {
  const response = await fetch(url, { redirect: 'error', signal: AbortSignal.timeout(15000) });
  if (!response.ok) throw new Error(`npm registry unavailable (${response.status})`);
  const chunks = [];
  let size = 0;
  for await (const chunk of response.body) {
    if ((size += chunk.length) > limit) throw new Error('Unexpected registry response size');
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}

function maintenance(store, fetchBytes = download) {
  const target = store.policy.updates;
  const root = target && path.join(target.prefix, 'lib/node_modules', name);
  const pending = path.join(store.home, 'native-refresh.pending');
  async function search() {
    const pkg = JSON.parse(await fetchBytes(`${registry}/${name.replace('/', '%2f')}/latest`, 1048576));
    if (pkg.name !== name || !/^sha512-[\w+/]{86}==$/.test(pkg.dist?.integrity)) {
      throw new Error('Unexpected registry metadata');
    }
    const latest = stable.parse(pkg.version);
    const managed = installed(native());
    const global = root ? installed(root) : null;
    const present = [version, managed, global].filter(Boolean);
    const downgrade = present.some(v => compare(v, latest) > 0);
    const repair = !!managed && fs.existsSync(pending);
    const available = !downgrade && (repair || present.some(v => compare(v, latest) < 0));
    return {
      name, running: version, managed, global, latest, integrity: pkg.dist.integrity,
      releaseNotes: `https://github.com/alfredo-petri/ai-dev-framework/releases/tag/v${latest}`,
      available, downgrade, target: target?.prefix, refreshNative: !!managed, repair,
      integrations: managed ? linkedTargets() : [],
      restartRequired: global === latest && version !== latest,
    };
  }
  async function prepare(update) {
    if (!target) throw new Error('Enable an installation prefix in operator policy first');
    const info = await search();
    if (info.latest !== update || info.downgrade) throw new Error('Version changed or downgrade refused. Run search_update.');
    if (info.managed && !fs.existsSync(path.join(native(), '.managed.json'))) {
      throw new Error('Unmanaged installation. Follow the migration guide before updating.');
    }
    if (!info.repair && info.global === update && (!info.managed || info.managed === update)) {
      return { state: 'installed', ...info };
    }
    if (!info.available) throw new Error('No newer version available');
    const action = { kind: 'update_framework', ...info, npm: target.npm };
    return store.atomic(() => store.request(null, 'update', action));
  }
  async function apply({ approvalId }, signal) {
    if (!target) throw new Error('Maintenance disabled');
    const row = store.find(approvalId);
    const action = JSON.parse(row.body).action;
    if (action.kind !== 'update_framework' || !store.signed(row)) throw new Error('Signed update request required');
    if (row.state === 'passed') return JSON.parse(row.result);
    const lock = path.join(store.home, 'install.lock');
    fs.writeFileSync(lock, String(process.pid), { flag: 'wx', mode: 0o600 });
    try {
      const { kind, npm, ...approved } = action;
      if (digest(approved) !== digest(await search())) throw new Error('Installation or version changed. Request new approval.');
      store.atomic(() => store.claim(store.find(approvalId)));
      let phase = 'download';
      const guard = () => {
        store.current(true);
        if (signal.aborted || !store.active(approvalId)) throw new Error('Update cancelled or revoked');
      };
      let result;
      const archive = path.join(store.home, `${approvalId}.tgz`);
      try {
        const { latest, integrity, refreshNative } = approved;
        const options = { cwd: store.home, env: environment(os.homedir()), guard, timeoutMs: 120000 };
        if (approved.global !== latest) {
          guard();
          const bytes = await fetchBytes(`${registry}/${name}/-/ai-dev-framework-${latest}.tgz`, 8 * 1024 * 1024);
          if (`sha512-${createHash('sha512').update(bytes).digest('base64')}` !== integrity) {
            throw new Error('Package integrity mismatch');
          }
          fs.writeFileSync(archive, bytes, { flag: 'wx', mode: 0o600 });
          phase = 'install';
          const installedPackage = await execute(npm, ['install', '--global', '--prefix', target.prefix, '--ignore-scripts',
            '--include=optional', '--no-audit', '--no-fund', `--registry=${registry}`, archive], options);
          if (installedPackage.code !== 0) throw new Error('npm installation failed');
        }
        phase = 'verify';
        if (installed(root) !== latest) throw new Error('Installed version mismatch');
        const cli = path.join(root, 'bin/cli.js');
        const smoke = await execute(process.execPath, ['-e', 'require(process.argv[1])', path.join(root, 'bin/mcp.js')], options);
        if (smoke.code !== 0) throw new Error('Installed MCP dependencies unavailable');
        if (refreshNative) {
          phase = 'refresh';
          guard();
          if (digest(linkedTargets()) !== digest(approved.integrations)) throw new Error('Linked integrations changed');
          fs.writeFileSync(pending, latest, { mode: 0o600 });
          const refreshed = await execute(process.execPath, [cli, 'update', '--offline', '--linked-only'], options);
          if (refreshed.code !== 0 || installed(native()) !== latest) {
            throw new Error('Native refresh incomplete. Review preserved files and request a repair.');
          }
          fs.rmSync(pending);
        }
        guard();
        result = { state: 'passed', installed: latest, refreshedNative: refreshNative,
          integrations: approved.integrations, running: version, restartRequired: true, cli,
          next: 'Point the client at this CLI or update its version pin, then reconnect.' };
      } catch (error) {
        result = { state: 'failed', phase, reason: error.message.slice(0, 250),
          next: 'Check installed versions and resolve conflicts before retrying. Do not assume rollback.' };
      } finally { fs.rmSync(archive, { force: true }); }
      return store.finish(approvalId, result);
    } finally { fs.rmSync(lock, { force: true }); }
  }
  return { search, prepare, apply };
}

module.exports = { maintenance, stable };
