const fs = require('node:fs');
const path = require('node:path');
const { createHash } = require('node:crypto');
const { z } = require('zod');

const digest = value => createHash('sha256').update(JSON.stringify(value)).digest('hex');
const id = z.string().regex(/^[a-z][a-z0-9-]{0,63}$/);
const absolute = z.string().refine(path.isAbsolute, 'Use an absolute path');
const filename = z.string().max(200).regex(/^[a-zA-Z0-9_-][a-zA-Z0-9_.-]*(\/[a-zA-Z0-9_-][a-zA-Z0-9_.-]*)*$/);
const adapterBase = {
  executable: absolute,
  credentialEnv: z.string().regex(/^[A-Z][A-Z0-9_]*_API_KEY$/).optional(),
  files: z.array(filename).max(100).optional(),
  maxContextBytes: z.int().min(1).max(524288).default(65536),
  maxOutputTokens: z.int().min(1).max(200000).optional(),
};
const adapterEntry = z.discriminatedUnion('family', [
  z.strictObject({ family: z.literal('opencode'), model: z.string().regex(/^[\w.-]+\/[\w./-]+$/), ...adapterBase }),
  z.strictObject({ family: z.literal('codex'), model: z.string().min(1).max(200).regex(/^[A-Za-z0-9][\w./:-]*$/), ...adapterBase }),
]);

const policySchema = z.strictObject({
  project: absolute,
  files: z.array(filename).max(100),
  approver: z.string().max(1024),
  parallel: z.int().min(1).max(8).default(1),
  timeoutMs: z.int().min(100).max(300000).default(30000),
  checks: z.record(id, z.strictObject({
    executable: absolute, args: z.array(z.string().max(1000)).max(32),
  })).default({}),
  opencode: z.strictObject({
    executable: absolute, model: z.string().regex(/^[\w.-]+\/[\w./-]+$/),
    credentialEnv: z.string().regex(/^[A-Z][A-Z0-9_]*_API_KEY$/).optional(),
    files: z.array(filename).max(100).optional(),
    maxContextBytes: z.int().min(1).max(524288).default(65536),
    maxOutputTokens: z.int().min(1).max(200000).optional(),
  }).optional(),
  adapters: z.record(id, adapterEntry).optional(),
  updates: z.strictObject({ prefix: absolute, npm: absolute }).optional(),
});

function readPolicy(file) {
  if (process.platform === 'win32') throw new Error('The execution runtime requires a POSIX host.');
  const policy = policySchema.parse(JSON.parse(fs.readFileSync(file, 'utf8')));
  const root = fs.realpathSync(policy.project);
  if (root !== policy.project || !fs.statSync(root).isDirectory() || root === '/') {
    throw new Error('Use a canonical project directory.');
  }
  for (const location of [file, ...Object.values(policy.checks).map(c => c.executable),
    policy.updates?.npm, policy.updates?.prefix]) {
    if (location && (fs.realpathSync(location) === root || fs.realpathSync(location).startsWith(root + '/'))) {
      throw new Error('Keep policy and trusted executables outside the project.');
    }
  }
  // Adapter executables may be absent (check_adapter reports them); still keep
  // any existing executable outside the project. Re-checked before each run.
  for (const executable of adapterExecutables(policy)) {
    if (!outsideProject(executable, root)) {
      throw new Error('Keep policy and trusted executables outside the project.');
    }
  }
  if (policy.opencode && policy.adapters && Object.hasOwn(policy.adapters, 'opencode')) {
    throw new Error('Duplicate adapter name: opencode');
  }
  if (policy.updates && fs.realpathSync(policy.updates.prefix) !== policy.updates.prefix) {
    throw new Error('Use a canonical npm prefix');
  }
  if (new Set(policy.files.map(f => f.toLowerCase())).size !== policy.files.length) {
    throw new Error('Duplicate file in policy');
  }
  for (const { name, files } of adapterAllowlists(policy)) {
    const delegated = files ?? [];
    if (new Set(delegated).size !== delegated.length || delegated.some(f => !policy.files.includes(f))) {
      throw new Error(`${name === 'opencode' ? 'OpenCode' : name} files must be a unique subset of project files`);
    }
  }
  return policy;
}

function adapterExecutables(policy) {
  return [policy.opencode?.executable,
    ...Object.values(policy.adapters ?? {}).map(adapter => adapter.executable)].filter(Boolean);
}

function adapterAllowlists(policy) {
  const list = [];
  if (policy.opencode) list.push({ name: 'opencode', files: policy.opencode.files });
  for (const [name, cfg] of Object.entries(policy.adapters ?? {})) list.push({ name, files: cfg.files });
  return list;
}

function outsideProject(executable, root) {
  let real;
  try { real = fs.realpathSync(executable); }
  catch (error) { if (error.code === 'ENOENT') return true; throw error; }
  return real !== root && !real.startsWith(root + '/');
}

// Read a finite, explicit set of ordinary files. Never walk directories or follow
// project links. All actions use the same snapshot, not a later working copy.
function readFiles(root, files) {
  let size = 0;
  return Object.fromEntries(files.map(file => {
    const target = path.join(root, filename.parse(file));
    const fail = () => { throw new Error(`Not an allowed regular text file: ${file}`); };
    if (fs.realpathSync(target) !== target) fail();
    const fd = fs.openSync(target, fs.constants.O_RDONLY | fs.constants.O_NOFOLLOW | fs.constants.O_NONBLOCK);
    try {
      const stat = fs.fstatSync(fd);
      if (!stat.isFile() || stat.nlink !== 1 || stat.size > 65536 || (size += stat.size) > 524288) fail();
      if (process.platform === 'linux' && fs.realpathSync(`/proc/self/fd/${fd}`) !== target) fail();
      const buf = Buffer.alloc(stat.size + 1);
      if (fs.readSync(fd, buf) !== stat.size || buf.subarray(0, stat.size).includes(0)) fail();
      return [file, new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(buf.subarray(0, stat.size))];
    } finally { fs.closeSync(fd); }
  }));
}

const field = z.string().trim().min(1).max(2000);
const report = z.strictObject({
  objective: field, context: field, decisions: field, artifacts: field, risks: field, nextSteps: field,
});

function registerWorkspace(tool, policy) {
  const allowed = filename.refine(file => policy.files.includes(file), 'File outside policy');
  tool('inspect_files', 'Read operator-selected text files. Omit files for the allowed inventory.',
    z.strictObject({ files: z.array(allowed).min(1).max(8).optional() }),
    ({ files }) => files ? { contents: readFiles(policy.project, files) } : { files: policy.files });
  tool('search_codebase', 'Find literal text in the approved files. Returns one-based lines.',
    z.strictObject({ query: z.string().min(1).max(200) }), ({ query }) => {
      const matches = [];
      for (const [file, text] of Object.entries(readFiles(policy.project, policy.files))) {
        for (const [i, line] of text.split(/\r?\n/).entries()) {
          const at = line.indexOf(query);
          if (at < 0) continue;
          if (matches.length === 100) return { matches, truncated: true };
          matches.push({ file, line: i + 1, excerpt: line.slice(Math.max(0, at - 80), at + 240) });
        }
      }
      return { matches, truncated: false };
    });
  tool('emit_structured_output', 'Format a six-field handoff. Not proof of execution.', report,
    fields => ({ report: fields, verified: false,
      markdown: Object.entries(fields).map(([k, v]) => `**${k}**: ${v}`).join('\n\n') }));
}

module.exports = { digest, id, filename, readFiles, readPolicy, registerWorkspace, report };
