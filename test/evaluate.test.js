const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { spawnSync } = require('node:child_process');
const { compare, template } = require('../examples/evaluate');

const script = require.resolve('../examples/evaluate');
const samplePath = require.resolve('../examples/evaluation-sample.json');
const sample = () => structuredClone(require('../examples/evaluation-sample.json'));
const run = (...args) => spawnSync(process.execPath, [script, ...args], { encoding: 'utf8' });

// Ten alternated field pairs built from one complete synthetic pair.
function complete() {
  const data = sample();
  const base = data.pairs.find(p => p.id === 'framework-better');
  data.source = 'field';
  data.pairs = Array.from({ length: 10 }, (_, i) => ({
    ...structuredClone(base), id: `pair-${i}`, first: i % 2 ? 'baseline' : 'framework',
  }));
  return data;
}

test('sample: failures count, missing usage is not zero and refused pairs stay visible', () => {
  const report = compare(sample());
  assert.deepEqual(report['evaluation/compare'], { comparable: 3, received: 5 });
  assert.deepEqual(report.refused, [
    { id: 'different-model', reasons: ['different-model'] }, { id: 'unfinished', reasons: ['missing-arm'] },
  ]);
  assert.deepEqual(report.accepted, { baseline: { accepted: 2, attempts: 3 }, framework: { accepted: 2, attempts: 3 } });
  // Baseline minutes are 60 (failed), 20 and 30: 110 over two accepted results.
  assert.equal(report.metrics.minutes.baseline.perAccepted, 55);
  assert.equal(report.metrics.minutes.framework.perAccepted, 55);
  const { inputTokens } = report.metrics;
  assert.deepEqual([inputTokens.pairs, inputTokens.missing], [2, 1]);
  assert.equal(inputTokens.baseline.total, 70000);
  assert.equal(inputTokens.framework.perAccepted, 130000);
  assert.equal(report.conclusion.status, 'insufficient');
  assert.equal(report.conclusion.reasons.length, 3);
});

test('no gain is claimed from synthetic, small, unbalanced or incomplete data', () => {
  const enough = compare(complete());
  assert.equal(enough.conclusion.status, 'descriptive');
  assert.match(enough.conclusion.statement, /do not prove/);
  for (const [change, reason] of [
    [d => { d.source = 'synthetic'; }, /synthetic/],
    [d => { d.pairs.pop(); }, /at least 10/],
    [d => { d.pairs.forEach(p => { p.first = 'baseline'; }); }, /alternated/],
    [d => { d.pairs[0].framework.cost = null; }, /cost/],
  ]) {
    const data = complete();
    change(data);
    const { conclusion } = compare(data);
    assert.equal(conclusion.status, 'insufficient');
    assert.match(conclusion.reasons.join(' '), reason);
  }
  const none = complete();
  none.pairs.forEach(p => { p.framework.outcome = 'rejected'; });
  const report = compare(none);
  assert.equal(report.accepted.framework.accepted, 0);
  assert.equal(report.metrics.minutes.framework.perAccepted, null);
  assert.equal(report.metrics.minutes.framework.total, 300);
});

test('incomparable pairs are refused with a reason and bias is counted', () => {
  for (const [change, reason] of [
    [p => { p.framework.revision = 'other'; }, 'different-revision'],
    [p => { p.framework.client = 'other'; }, 'different-client'],
    [p => { p.framework.limits.minutes = 90; }, 'different-limits'],
    [p => { p.framework.operator = 'operator-2'; }, 'operator-design-mismatch'],
    [p => { p.design = 'separate-operators'; p.framework.task = p.baseline.task; }, 'operator-design-mismatch'],
    [p => { p.design = 'repeated-task'; }, 'task-design-mismatch'],
    [p => { delete p.framework.rubric['fixture-match']; }, 'different-rubric'],
    [p => { p.framework.rubric['fixture-match'] = 'not-checked'; }, 'accepted-without-passing-rubric'],
    [p => { p.framework.minutes = 61; }, 'accepted-over-limit'],
  ]) {
    const data = complete();
    change(data.pairs[0]);
    const report = compare(data);
    assert.deepEqual(report.refused, [{ id: 'pair-0', reasons: [reason] }]);
    assert.equal(report['evaluation/compare'].comparable, 9);
  }
  const data = complete();
  Object.assign(data.pairs[0], { design: 'repeated-task', differences: ['Second attempt knew the fixture'] });
  data.pairs[0].framework.task = data.pairs[0].baseline.task;
  Object.assign(data.pairs[0].framework, { reviewer: 'operator-1', reviewerKnewArm: true });
  const { refused, bias } = compare(data);
  assert.deepEqual(refused, []);
  assert.equal(bias.length, 5);
});

test('the command reports locally, hides task text and explains an unfinished form', t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'adf-evaluate-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const file = path.join(dir, 'form.json');
  const text = run(samplePath);
  assert.equal(text.status, 0, text.stderr);
  assert.match(text.stdout, /evaluation\/compare: 3\/5/);
  assert.match(text.stdout, /Do not claim a gain/);
  const json = run(samplePath, '--json');
  assert.deepEqual(JSON.parse(json.stdout), compare(sample()));
  for (const private of ['CSV export', 'operator-1', 'baseline client']) assert.ok(!(text.stdout + json.stdout).includes(private));
  fs.writeFileSync(file, run('template').stdout);
  assert.deepEqual(JSON.parse(fs.readFileSync(file, 'utf8')), template());
  const blank = run(file);
  assert.equal(blank.status, 1);
  assert.match(blank.stderr, /pairs\.0\.objective/);
  const data = sample();
  data.pairs[0].baseline.minutes = 'PRIVATE';
  fs.writeFileSync(file, JSON.stringify(data));
  const invalid = run(file);
  assert.match(invalid.stderr, /pairs\.0\.baseline\.minutes/);
  assert.doesNotMatch(invalid.stderr, /PRIVATE/);
  fs.writeFileSync(file, '{');
  assert.match(run(file).stderr, /template/);
  assert.equal(JSON.parse(run('schema').stdout).type, 'object');
  assert.deepEqual(fs.readdirSync(dir), ['form.json']);
});
