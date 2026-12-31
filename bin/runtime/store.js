const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createPublicKey, randomUUID, verify } = require('node:crypto');
const { version } = require('../../package.json');
const { digest, readPolicy } = require('./workspace');

function privateDirectory(dir) {
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  const info = fs.lstatSync(dir);
  if (!info.isDirectory() || info.uid !== process.getuid() || (info.mode & 0o077)) {
    throw new Error('Runtime state must be a private directory owned by this user.');
  }
  return dir;
}

function openStore(file) {
  const policy = readPolicy(file);
  const key = createPublicKey(policy.approver);
  if (key.asymmetricKeyType !== 'ed25519') throw new Error('Expected an Ed25519 public key');
  const home = path.join(os.homedir(), '.adf-runtime');
  if (home === policy.project || home.startsWith(policy.project + '/')) {
    throw new Error('Runtime state cannot be inside the project');
  }
  privateDirectory(home);
  const dir = privateDirectory(path.join(home, digest(policy.project)));
  if (!process.getBuiltinModule('node:sqlite')) throw new Error('Use Node 22.13+ or enable --experimental-sqlite on 22.12.');
  const { DatabaseSync } = require('node:sqlite');
  const db = new DatabaseSync(path.join(dir, 'state.sqlite'));
  db.exec(`
    PRAGMA busy_timeout=3000;
    CREATE TABLE IF NOT EXISTS flows(id TEXT PRIMARY KEY, body TEXT NOT NULL, cancelled INTEGER DEFAULT 0);
    CREATE TABLE IF NOT EXISTS requests(
      id TEXT PRIMARY KEY, flow TEXT, task TEXT, body TEXT NOT NULL, state TEXT NOT NULL,
      signature BLOB, result TEXT, pid INTEGER, created INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS by_task ON requests(flow, task);
    CREATE TABLE IF NOT EXISTS history(request TEXT, state TEXT, at INTEGER, signature BLOB);
    CREATE TABLE IF NOT EXISTS metrics(day TEXT, version TEXT, operation TEXT, outcome TEXT,
      count INTEGER, total_ms INTEGER, PRIMARY KEY(day,version,operation,outcome));
  `);
  const get = (sql, ...args) => db.prepare(sql).get(...args);
  const all = (sql, ...args) => db.prepare(sql).all(...args);
  const run = (sql, ...args) => db.prepare(sql).run(...args);
  const fingerprint = digest([policy, version]);
  function current(upgrading = false) {
    const active = upgrading ? version : JSON.parse(fs.readFileSync(require.resolve('../../package.json'), 'utf8')).version;
    if (digest([readPolicy(file), active]) !== fingerprint) throw new Error('Policy or version changed. Reconnect.');
  }
  // No asynchronous work inside a transaction. Competing stdio servers must
  // claim a request exactly once before launching any external process.
  function atomic(fn) {
    db.exec('BEGIN IMMEDIATE');
    try {
      const result = fn();
      db.exec('COMMIT');
      return result;
    } catch (error) {
      db.exec('ROLLBACK');
      throw error;
    }
  }
  function find(id) {
    const row = get('SELECT * FROM requests WHERE id=?', id);
    if (!row) throw new Error('Unknown approval ID');
    return row;
  }
  function request(flow, task, action, prior) {
    const id = randomUUID();
    const created = Date.now();
    const previous = prior && { request: prior.id, state: prior.state };
    const body = JSON.stringify({ id, created, project: policy.project, version, fingerprint, previous, action });
    run('INSERT INTO requests(id,flow,task,body,state,created) VALUES(?,?,?,?,?,?)',
      id, flow, task, body, 'pending', created);
    log(id, 'pending');
    return { approvalId: id, state: 'pending' };
  }
  function log(id, state, signature = null) {
    run('INSERT INTO history VALUES(?,?,?,?)', id, state, Date.now(), signature);
  }
  function message(row, decision) {
    return Buffer.from(JSON.stringify({ decision, request: JSON.parse(row.body) }, null, 2) + '\n');
  }
  function signed(row) {
    const body = JSON.parse(row.body);
    return body.id === row.id && body.fingerprint === fingerprint && row.signature &&
      verify(null, message(row, 'approve'), key, row.signature);
  }
  function decide(id, decision, signature) {
    return atomic(() => {
      const row = find(id);
      if (!verify(null, message(row, decision), key, signature)) throw new Error('Invalid decision signature');
      const state = { approve: 'approved', reject: 'rejected', revoke: 'revoked' }[decision];
      if (!state || (decision === 'revoke' ? !['approved', 'running', 'passed'].includes(row.state) :
        row.state !== 'pending')) throw new Error('Decision no longer applicable');
      if (decision === 'approve' && (JSON.parse(row.body).fingerprint !== fingerprint ||
        get('SELECT cancelled FROM flows WHERE id=?', row.flow)?.cancelled)) throw new Error('Stale request');
      run('UPDATE requests SET state=?, signature=? WHERE id=?', state, signature, id);
      log(id, state, signature);
      return { id, state };
    });
  }
  function claim(row) {
    if (row.state !== 'approved' || !signed(row)) throw new Error('Independent approval required');
    if (get('SELECT COUNT(*) AS n FROM requests WHERE pid IS NOT NULL').n >= policy.parallel) {
      throw new Error('Parallel limit reached');
    }
    run("UPDATE requests SET state='running', pid=? WHERE id=?", process.pid, row.id);
    log(row.id, 'running');
  }
  function active(id) {
    const row = find(id);
    return row.state === 'running' && signed(row) && !get('SELECT cancelled FROM flows WHERE id=?', row.flow)?.cancelled;
  }
  function finish(id, result) {
    return atomic(() => {
      const state = active(id) ? result.state : 'blocked';
      run("UPDATE requests SET pid=NULL, result=?, state=CASE WHEN state='running' THEN ? ELSE state END WHERE id=?",
        JSON.stringify(result), state, id);
      log(id, state);
      return state === 'blocked' ? { state } : result;
    });
  }
  // A dead coordinator is never evidence of success. Keep the attempt and
  // require another signed grant after the operator reconciles its effects.
  atomic(() => {
    for (const row of all('SELECT id,pid FROM requests WHERE pid IS NOT NULL')) {
      try { process.kill(row.pid, 0); } catch (error) {
        if (error.code !== 'ESRCH') continue;
        run("UPDATE requests SET pid=NULL,state='interrupted' WHERE id=?", row.id);
        log(row.id, 'interrupted');
      }
    }
  });
  function metric(operation, outcome, ms) {
    try {
      run(`INSERT INTO metrics VALUES(date('now'),?,?,?,1,?)
        ON CONFLICT DO UPDATE SET count=count+1,total_ms=total_ms+excluded.total_ms`,
      version, operation, outcome, ms);
      run("DELETE FROM metrics WHERE day < date('now','-29 days')");
    } catch { /* Observability cannot change an action's outcome. */ }
  }
  return { db, home, dir, get, all, run, atomic, policy, fingerprint, current, request, find, message,
    decide, signed, claim, active, finish, metric };
}

// The MCP server has only the public key. Sign the exact exported bytes on
// the maintainer's machine, then import the detached signature here.
function review(file, id, decision = 'approve', signatureFile) {
  if (!id || !['approve', 'reject', 'revoke'].includes(decision)) {
    throw new Error('Usage: review POLICY ID [approve|reject|revoke] [SIGNATURE]');
  }
  const store = openStore(file);
  try {
    if (id === 'metrics') return console.log(JSON.stringify(store.all('SELECT * FROM metrics ORDER BY day')));
    if (!signatureFile) return process.stdout.write(store.message(store.find(id), decision));
    console.log(JSON.stringify(store.decide(id, decision, fs.readFileSync(signatureFile))));
  } finally { store.db.close(); }
}

module.exports = { openStore, review };
