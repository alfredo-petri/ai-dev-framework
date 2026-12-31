const { withClient } = require('./client');
const { plan, review, encode, rows } = require('./csv');
const { performance } = require('node:perf_hooks');
const assert = require('node:assert/strict');

async function benchmark(call) {
  const results = [];
  for (const [name, args, check] of [
    ['search_skills', { query: 'risk matrix' }, v => v.matches.length > 0],
    ['load_skill', { name: 'ai-df-skill-build-risk-matrix' }, v => v.markdown.length > 0],
    ['plan_change', plan, v => v.waves.length === 2],
    ['review_handoff', review('approved', encode(rows)), v => v.status === 'ready-for-human-review'],
  ]) {
    const times = [];
    let size;
    for (let i = 0; i < 33; i++) {
      const start = performance.now();
      const value = await call(name, args);
      const elapsed = performance.now() - start;
      assert(check(value), `Unexpected result from ${name}`);
      if (i >= 3) times.push(elapsed);
      size = Buffer.byteLength(JSON.stringify(value));
    }
    times.sort((a, b) => a - b);
    const percentile = n => Number(times[Math.ceil(n * times.length) - 1].toFixed(3));
    results.push({ name, samples: times.length, p50_ms: percentile(0.5), p95_ms: percentile(0.95), structured_bytes: size });
  }
  return { node: process.version, platform: process.platform, arch: process.arch, results };
}
withClient(benchmark).then(value => console.log(JSON.stringify(value, null, 2)));
