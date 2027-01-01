const { parseArgs } = require('node:util');
const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { name, version } = require('../package.json');

const usage = `Usage: node examples/connect.js <opencode|mcpServers> [--pin 2.x.y] [--runtime /absolute/policy.json]
Default: check this local package in read-only mode. --pin downloads a published package.
--runtime opens local workflow state. Merge the printed adf entry into your client yourself.`;

// Never echo raw transport, policy or server errors (they may contain private data).
class SetupError extends Error {}

function connection(argv) {
  const { positionals, values: { pin, runtime } } = parseArgs({
    args: argv, allowPositionals: true, options: { pin: { type: 'string' }, runtime: { type: 'string' } },
  });
  const [client] = positionals;
  if (positionals.length !== 1 || !['opencode', 'mcpServers'].includes(client)) throw new SetupError(usage);
  if (pin !== undefined && !/^2\.(0|[1-9]\d{0,7})\.(0|[1-9]\d{0,7})$/.test(pin)) {
    throw new SetupError('Use an exact published 2.x.y version, or omit --pin for the local package.');
  }
  const [major, minor] = process.versions.node.split('.').map(Number);
  if (major < 22 || (major === 22 && minor < 12)) throw new SetupError('Install Node.js 22.12 or later and retry.');
  const args = pin ? ['-y', '--ignore-scripts', `${name}@${pin}`, 'mcp'] : [require.resolve('../bin/cli'), 'mcp'];
  if (runtime !== undefined) {
    if (!path.isAbsolute(runtime)) throw new SetupError('Pass an absolute policy path outside the project.');
    if (process.platform === 'win32') throw new SetupError('Use a POSIX host or omit --runtime.');
    if (major === 22 && minor === 12) {
      if (pin) throw new SetupError('Use Node 22.13+ for supervised npx, or omit --pin to use the local package.');
      args.unshift('--experimental-sqlite');
    } else if (!process.getBuiltinModule('node:sqlite')) {
      throw new SetupError('Enable Node SQLite or retry without --runtime.');
    }
    if (spawnSync('git', ['--version'], { env: { PATH: process.env.PATH }, timeout: 3000, stdio: 'ignore' }).status !== 0) {
      throw new SetupError('Git is required on PATH for supervised workflows. Fix PATH or omit --runtime.');
    }
    try {
      require('../bin/runtime/workspace').readPolicy(runtime);
    } catch (error) {
      if (error.code === 'MODULE_NOT_FOUND') throw error;
      throw new SetupError('Invalid runtime policy. Check JSON, canonical paths and scope in docs/runtime.md.');
    }
    args.push('--runtime', runtime);
  }
  const command = pin ? 'npx' : process.execPath;
  const config = client === 'opencode'
    ? { mcp: { servers: { adf: { type: 'local', command: [command, ...args] } } } }
    : { mcpServers: { adf: { command, args } } };
  return { config, command, args, pin, runtime };
}

async function checkPin(pin) {
  const response = await fetch(`https://registry.npmjs.org/${encodeURIComponent(name)}/${pin}`, {
    redirect: 'error', signal: AbortSignal.timeout(10000),
  }).catch(() => null);
  if (response?.status === 404) throw new SetupError('Pin not published. Select an existing release or omit --pin.');
  const pkg = response?.ok && await response.json().catch(() => null);
  if (pkg?.name !== name || pkg.version !== pin) throw new SetupError('Cannot verify npm metadata. Check connectivity and retry.');
}

async function diagnose({ config, command, args, pin, runtime }, report = console.error) {
  const start = performance.now();
  if (pin) await checkPin(pin);
  const { withClient } = require('./client');
  // Keep npm away from the caller's project, registry settings and saved credentials.
  const temp = pin && fs.mkdtempSync(path.join(os.tmpdir(), 'adf-connect-'));
  const isolated = pin ? { cwd: temp, env: {
    npm_config_userconfig: path.join(temp, 'user.npmrc'), npm_config_globalconfig: path.join(temp, 'global.npmrc'),
    npm_config_cache: path.join(temp, 'cache'), npm_config_registry: 'https://registry.npmjs.org/',
    npm_config_fetch_retries: '0',
  } } : {};
  try {
    report('Connecting over stdio…');
    await withClient(async (call, client) => {
      const server = client.getServerVersion();
      if (server?.name !== 'ai-dev-framework' || server.version !== (pin || version)) {
        throw new SetupError('Unexpected server. Check the executable and version pin.');
      }
      const { tools } = await client.listTools();
      const names = new Set(tools.map(t => t.name));
      const supervised = names.has('inspect_files') && names.has('request_approval');
      if (runtime ? !supervised : names.has('inspect_files') || !tools.every(t => t.annotations?.readOnlyHint)) {
        throw new SetupError('Unexpected mode. Check --runtime and reconnect.');
      }
      if (!names.has('search_skills') || !names.has('load_skill')) {
        throw new SetupError('Missing catalog tools. Check the package version and reconnect.');
      }
      const { matches } = await call('search_skills', { query: 'write-tests' });
      const skill = matches.find(m => m.name === 'ai-df-skill-write-tests');
      if (!skill || !(await call('load_skill', { name: skill.name })).markdown.trim()) {
        throw new SetupError('Catalog check failed. Reinstall the selected package and retry.');
      }
      const ms = Math.round(performance.now() - start);
      const caps = client.getServerCapabilities();
      const scope = runtime
        ? `supervised, files in scope: ${(await call('inspect_files', {})).files.length}; execution requires signatures`
        : 'read-only, no project access';
      report(`ADF ${server.version} · ${scope} · ${tools.length} tools · prompts: ${!!caps.prompts} · resources: ${!!caps.resources}`);
      report(`setup/connect: 1/1 · search_skills → load_skill: ${skill.name} (${ms} ms). Use these tools if prompts are hidden.`);
    }, { command, args, stderr: 'ignore', ...isolated });
    report('Disconnected. Merge only the adf entry, then connect in your client.');
    return config;
  } finally {
    if (temp) fs.rmSync(temp, { recursive: true, force: true });
  }
}

if (require.main === module) {
  const argv = process.argv.slice(2);
  if (argv.includes('--help')) console.log(usage);
  else Promise.resolve().then(() => diagnose(connection(argv))).then(config => {
    console.log(JSON.stringify(config, null, 2));
  }).catch(error => {
    const message = error instanceof SetupError ? error.message
      : String(error.code).startsWith('ERR_PARSE_ARGS') ? usage
      : error.code === 'MODULE_NOT_FOUND' ? 'Run npm ci --ignore-scripts from the checkout, then retry.'
      : 'Connection failed. Check PATH, package, reviewer public key and runtime state permissions; retry.';
    console.error(`setup/connect: 0/1 · ${message}`);
    process.exitCode = 1;
  });
}
module.exports = { connection, diagnose };
