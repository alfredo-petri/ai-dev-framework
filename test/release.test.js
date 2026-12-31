const test = require('node:test');
const assert = require('node:assert/strict');
const { reconcile } = require('../.github/release.cjs');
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
