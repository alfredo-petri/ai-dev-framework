const test = require('node:test');
const assert = require('node:assert/strict');
const { reconcile, settle } = require('../.github/release.cjs');
const { name, version } = require('../package.json');
const sha = 'a'.repeat(40);
const published = { sha, version, registry: { status: 200, body: { name, version, gitHead: sha } } };

test('resume only missing release steps for the same source revision', () => {
  assert.deepEqual(reconcile({ sha, version, registry: { status: 404 } }), { publish: true, tag: true, release: true });
  assert.deepEqual(reconcile(published), { publish: false, tag: true, release: true });
  assert.deepEqual(reconcile({ ...published, tag: sha }), { publish: false, tag: false, release: true });
  assert.deepEqual(reconcile({ ...published, tag: sha, release: true }), { publish: false, tag: false, release: false });
});

test('stop on outage, unverified artifact, divergent tag and inconsistent public state', () => {
  for (const change of [
    { registry: { status: 503 } }, { registry: { status: 403 } },
    { registry: { status: 200, body: { name, version } } },
    { registry: { status: 200, body: { name, version, gitHead: 'b'.repeat(40) } } },
    { tag: 'b'.repeat(40) }, { release: true }, { registry: { status: 404 }, tag: sha },
  ]) assert.throws(() => reconcile({ ...published, ...change }));
});

test('wait for a slow registry, but never past the deadline or through another failure', async () => {
  const run = async statuses => {
    let clock = 0, calls = 0;
    const result = await settle(async () => {
      const status = statuses[Math.min(calls++, statuses.length - 1)];
      if (status instanceof Error) throw status;
      return { status };
    }, { timeoutMs: 60, intervalMs: 20, now: () => clock, sleep: async ms => { clock += ms; } });
    return { status: result.status, calls, clock };
  };
  assert.deepEqual(await run([200]), { status: 200, calls: 1, clock: 0 });
  assert.deepEqual(await run([404, 404, 200]), { status: 200, calls: 3, clock: 40 });
  assert.deepEqual(await run([404]), { status: 404, calls: 4, clock: 60 });
  await assert.rejects(run([404, new Error('HTTP 503')]), /503/);
});
