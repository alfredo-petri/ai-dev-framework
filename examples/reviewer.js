// Copy this dependency-free file to the reviewer's trusted POSIX device.
// It does not import the runtime, open the project, or contact the agent.
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createHash, generateKeyPairSync, sign, verify } = require('node:crypto');
const { createInterface } = require('node:readline/promises');

const usage = `On a separate reviewer device:
  node reviewer.js init            Create a dedicated local Ed25519 key pair once
  node reviewer.js DECISION.json   Inspect and confirm an exported decision
Only return reviewer.pub and detached signatures. Never share reviewer.pem.`;
const home = os.homedir();
const dir = path.join(home, '.adf-reviewer');
const secret = path.join(dir, 'reviewer.pem');
const publicFile = path.join(dir, 'reviewer.pub');
const write = (file, data) => fs.writeFileSync(file, data, { flag: 'wx', mode: 0o600 });

function initialize() {
  // Exclusive directory creation prevents silent key replacement.
  fs.mkdirSync(dir, { mode: 0o700 });
  const pair = generateKeyPairSync('ed25519');
  write(secret, pair.privateKey.export({ type: 'pkcs8', format: 'pem' }));
  write(publicFile, pair.publicKey.export({ type: 'spki', format: 'pem' }));
  console.log('Created ~/.adf-reviewer. Transfer only reviewer.pub to the operator for policy.approver.');
}

function read(file, limit, privateKey = false) {
  const fd = fs.openSync(file, fs.constants.O_RDONLY | fs.constants.O_NOFOLLOW | fs.constants.O_NONBLOCK);
  try {
    const info = fs.fstatSync(fd);
    if (!info.isFile() || info.nlink !== 1 || info.size > limit ||
        (privateKey && (info.uid !== process.getuid() || (info.mode & 0o077)))) throw Error();
    const buf = Buffer.alloc(info.size + 1);
    if (fs.readSync(fd, buf) !== info.size) throw Error();
    return buf.subarray(0, info.size);
  } finally { fs.closeSync(fd); }
}

// Escape non-ASCII and control characters so exported text cannot rewrite the terminal.
const printable = text => text.replace(/[^\x20-\x7e\n]/g, c => `\\u${c.charCodeAt(0).toString(16).padStart(4, '0')}`);

function describe(bytes) {
  const data = JSON.parse(bytes);
  const { decision, request } = data;
  const { action, id } = request;
  const json = JSON.stringify(data, null, 2) + '\n';
  if (!bytes.equals(Buffer.from(json)) || !['approve', 'reject', 'revoke'].includes(decision) ||
      typeof id !== 'string' || !/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(id) ||
      !path.isAbsolute(request.project) || !/^[a-f0-9]{64}$/.test(request.fingerprint)) throw Error();
  const update = action.kind === 'update_framework';
  const agent = action.kind === 'dispatch_subagent';
  if (!update && !agent && action.kind !== 'run_command') throw Error();
  const summary = {
    Decision: decision, ID: id, Project: request.project, Runtime: request.version,
    Action: action.kind, 'Previous attempt': request.previous ?? 'none',
    ...(update ? {
      Package: action.name, From: action.global, To: action.latest, Destination: action.target,
      Executable: action.npm, Integrity: action.integrity,
    } : {
      Revision: action.plan.revision, Task: action.task, Command: action.check,
      Scope: action.files, Source: action.source, 'Predecessor inputs': action.inputs,
      ...(agent ? { Adapter: action.adapterName, Family: action.adapter?.family,
        Destination: action.adapter, Arguments: action.args, Permissions: action.profile,
        'Outgoing context': action.context, 'Local verification': action.verifierFiles } : {}),
    }),
  };
  console.log('Review the complete exported decision (escaped JSON):');
  console.log(printable(json));
  console.log('Check against the trusted project and policy:');
  for (const [label, value] of Object.entries(summary)) {
    console.log(`${label}: ${printable(JSON.stringify(value))}`);
  }
  console.log(update ? 'Check the package version, installation target and integrity independently.' :
    'Check the actual files independently; the export contains no source diff.');
  console.log({
    approve: 'Approval permits one attempt. It does not authorize a merge.',
    reject: 'Rejection refuses this pending attempt.',
    revoke: 'Revocation stops further use. It cannot undo previous effects.',
  }[decision]);
  const hash = createHash('sha256').update(bytes).digest('hex');
  console.log(`Decision SHA-256: ${hash}`);
  return { decision, id, token: `${decision} ${hash.slice(0, 12)}` };
}

async function review(file) {
  const info = fs.lstatSync(dir);
  if (!info.isDirectory() || info.uid !== process.getuid() || (info.mode & 0o077)) throw Error();
  const bytes = read(file, 262144);
  const start = performance.now();
  const { decision, id, token } = describe(bytes);
  const terminal = createInterface({ input: process.stdin, output: process.stdout });
  let answer;
  try {
    answer = await terminal.question(`Type "${token}" to sign, or press Enter to cancel: `);
  } finally { terminal.close(); }
  if (answer !== token) {
    console.log('Cancelled. No signature created. Request a different export to change the decision.');
    process.exitCode = 1;
    return;
  }
  if (!bytes.equals(read(file, 262144))) throw Error();
  const key = read(secret, 4096, true);
  let signature;
  try { signature = sign(null, bytes, key); } finally { key.fill(0); }
  if (!verify(null, bytes, read(publicFile, 4096), signature)) throw Error();
  write(`${file}.sig`, signature);
  console.log(`approval/decide: ${decision} signed locally in ${Math.round(performance.now() - start)} ms.`);
  console.log(`Detached signature created next to the export (.sig). Import on the runtime host:
review POLICY ${id} ${decision} SIGNATURE
Check the returned state before proceeding. A local signature alone does not change runtime state.`);
}

async function main([arg, ...rest]) {
  if (!arg || arg === '--help') return console.log(usage);
  if (rest.length || !process.stdin.isTTY || !process.stdout.isTTY ||
      process.platform === 'win32' || fs.realpathSync(home) !== home) throw Error();
  for (let p = home; p !== path.dirname(p); p = path.dirname(p)) {
    if (fs.existsSync(path.join(p, '.git')) || path.basename(p) === '.adf-runtime') throw Error();
  }
  if (arg === 'init') return initialize();
  await review(arg);
}

if (require.main === module) main(process.argv.slice(2)).catch(() => {
  console.error('Stopped. Use a private POSIX terminal, check key permissions and request a fresh export. Existing keys and signatures are never overwritten.');
  process.exitCode = 1;
});
