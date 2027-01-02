// Standalone paired comparison of work done with and without the framework.
// Reads one form. Writes nothing, contacts nothing and never prints task text.
const fs = require('node:fs');
const { z } = require('zod');

const usage = `Usage:
  node examples/evaluate.js template           Print a blank form (null marks what to fill in)
  node examples/evaluate.js schema             Print the form's JSON Schema
  node examples/evaluate.js FORM.json [--json] Compare the recorded pairs
Protocol: docs/evaluation.md`;

// A floor chosen for this protocol, not a statistical power calculation.
const MINIMUM_PAIRS = 10;
const METRICS = ['minutes', 'humanMinutes', 'inputTokens', 'outputTokens', 'cost', 'corrections', 'regressions'];

const text = z.string().trim().min(1).max(500);
const label = z.string().regex(/^[\w.-]{1,40}$/);
const amount = z.number().nonnegative().max(1e12);
const count = z.number().int().nonnegative().max(1e12);
const arm = z.strictObject({
  task: text, revision: z.string().regex(/^[\w.-]{1,64}$/), client: text, model: text,
  limits: z.strictObject({ minutes: amount.positive(), corrections: count }),
  operator: label, reviewer: label, reviewerKnewArm: z.boolean(),
  outcome: z.enum(['accepted', 'rejected', 'failed', 'cancelled']),
  rubric: z.record(label, z.enum(['pass', 'fail', 'not-checked'])),
  // null means unavailable. It is never counted as zero.
  minutes: amount.nullable(), humanMinutes: amount.nullable(),
  inputTokens: count.nullable(), outputTokens: count.nullable(), cost: amount.nullable(),
  corrections: count.nullable(), regressions: count.nullable(),
});
const unique = (items, name) => items.length === new Set(items.map(item => item[name])).size;
const form = z.strictObject({
  format: z.literal('adf-evaluation/1'),
  source: z.enum(['synthetic', 'field']),
  frameworkVersion: z.string().regex(/^\d+\.\d+\.\d+$/),
  currency: z.string().regex(/^[A-Z]{3}$/),
  rubric: z.array(z.strictObject({ id: label, criterion: text })).min(1).max(30)
    .refine(items => unique(items, 'id'), 'Rubric IDs must be unique'),
  pairs: z.array(z.strictObject({
    id: label, objective: text,
    design: z.enum(['matched-tasks', 'separate-operators', 'repeated-task']),
    first: z.enum(['baseline', 'framework']),
    differences: z.array(text).max(20),
    baseline: arm.nullable(), framework: arm.nullable(),
  })).min(1).max(500).refine(items => unique(items, 'id'), 'Pair IDs must be unique'),
});

function template() {
  const blank = Object.fromEntries(Object.keys(arm.shape).map(key => [key, null]));
  blank.limits = { minutes: null, corrections: null };
  blank.rubric = { 'existing-tests': null };
  return {
    format: 'adf-evaluation/1', source: 'field', frameworkVersion: null, currency: 'USD',
    rubric: [{ id: 'existing-tests', criterion: 'Existing tests still pass' }],
    pairs: [{ id: 'pair-01', objective: null, design: 'matched-tasks', first: 'baseline', differences: [],
      baseline: blank, framework: blank }],
  };
}

// Reasons are fixed codes so the report stays free of project content.
function refusals(pair, rubric) {
  const { baseline, framework, design } = pair;
  if (!baseline || !framework) return ['missing-arm'];
  const reasons = [];
  for (const key of ['revision', 'client', 'model']) {
    if (baseline[key] !== framework[key]) reasons.push(`different-${key}`);
  }
  if (baseline.limits.minutes !== framework.limits.minutes ||
      baseline.limits.corrections !== framework.limits.corrections) reasons.push('different-limits');
  if ((baseline.operator === framework.operator) === (design === 'separate-operators')) reasons.push('operator-design-mismatch');
  if ((baseline.task === framework.task) === (design === 'matched-tasks')) reasons.push('task-design-mismatch');
  for (const side of [baseline, framework]) {
    const ids = Object.keys(side.rubric);
    if (ids.length !== rubric.length || rubric.some(({ id }) => !Object.hasOwn(side.rubric, id))) reasons.push('different-rubric');
    if (side.outcome !== 'accepted') continue;
    if (Object.values(side.rubric).some(result => result !== 'pass')) reasons.push('accepted-without-passing-rubric');
    if (side.minutes > side.limits.minutes || side.corrections > side.limits.corrections) reasons.push('accepted-over-limit');
  }
  return [...new Set(reasons)];
}

const round = value => Number(value.toFixed(4));
function median(values) {
  const sorted = [...values].sort((a, b) => a - b);
  const middle = sorted.length >> 1;
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
}

function measure(pairs, metric) {
  const usable = pairs.filter(p => p.baseline[metric] !== null && p.framework[metric] !== null);
  const side = name => {
    const total = usable.reduce((sum, p) => sum + p[name][metric], 0);
    const accepted = usable.filter(p => p[name].outcome === 'accepted').length;
    // Effort spent on failures stays in the numerator.
    return { total: usable.length ? round(total) : null, perAccepted: accepted ? round(total / accepted) : null };
  };
  const differences = usable.map(p => p.framework[metric] - p.baseline[metric]);
  return {
    pairs: usable.length, missing: pairs.length - usable.length,
    baseline: side('baseline'), framework: side('framework'),
    medianDifference: differences.length ? round(median(differences)) : null,
    lower: differences.filter(d => d < 0).length, equal: differences.filter(d => d === 0).length,
    higher: differences.filter(d => d > 0).length,
  };
}

function compare(input) {
  const data = form.parse(input);
  const refused = [], comparable = [];
  for (const pair of data.pairs) {
    const reasons = refusals(pair, data.rubric);
    if (reasons.length) refused.push({ id: pair.id, reasons });
    else comparable.push(pair);
  }
  const arms = comparable.flatMap(p => [p.baseline, p.framework]);
  const first = name => comparable.filter(p => p.first === name).length;
  const order = { baselineFirst: first('baseline'), frameworkFirst: first('framework') };
  const metrics = Object.fromEntries(METRICS.map(name => [name, measure(comparable, name)]));
  const missing = METRICS.filter(name => metrics[name].missing);

  const bias = [];
  const flag = (n, message) => { if (n) bias.push(`${message}: ${n}`); };
  flag(refused.length, 'Pairs refused and left out of the results');
  flag(comparable.filter(p => p.design === 'repeated-task').length, 'Pairs repeating one task, where the second attempt benefits from the first');
  flag(comparable.filter(p => p.design === 'separate-operators').length, 'Pairs with different operators, whose skill may differ');
  flag(comparable.filter(p => p.differences.length).length, 'Pairs with declared differences');
  flag(comparable.filter(p => p.baseline.reviewer !== p.framework.reviewer).length, 'Pairs reviewed by different people');
  flag(arms.filter(a => a.reviewerKnewArm).length, 'Reviews where the reviewer knew which arm was used');
  flag(arms.filter(a => a.reviewer === a.operator).length, 'Attempts reviewed by their own operator');

  const insufficient = [];
  if (data.source === 'synthetic') insufficient.push('The data is synthetic.');
  if (comparable.length < MINIMUM_PAIRS) insufficient.push(`${comparable.length} comparable pairs; the protocol asks for at least ${MINIMUM_PAIRS}.`);
  if (Math.abs(order.baselineFirst - order.frameworkFirst) > 1) insufficient.push('The starting arm was not alternated.');
  if (missing.length) insufficient.push(`Some pairs have no value for: ${missing.join(', ')}.`);
  return {
    format: 'adf-evaluation-report/1', source: data.source, frameworkVersion: data.frameworkVersion, currency: data.currency,
    'evaluation/compare': { comparable: comparable.length, received: data.pairs.length }, refused, order,
    accepted: Object.fromEntries(['baseline', 'framework'].map(name =>
      [name, { accepted: comparable.filter(p => p[name].outcome === 'accepted').length, attempts: comparable.length }])),
    metrics, bias,
    conclusion: insufficient.length ? {
      status: 'insufficient', reasons: insufficient, statement: 'Do not claim a gain or a loss from this data.',
    } : {
      status: 'descriptive', reasons: [],
      statement: 'These differences describe the recorded pairs only. They do not prove what caused them or predict other projects.',
    },
  };
}

function render(report) {
  const show = value => value ?? 'n/a';
  const { comparable, received } = report['evaluation/compare'];
  const { baseline, framework } = report.accepted;
  const lines = [
    '# Paired evaluation', '',
    `Framework ${report.frameworkVersion} · ${report.source} data · cost in ${report.currency}`, '',
    `evaluation/compare: ${comparable}/${received} comparable pairs`,
    ...report.refused.map(({ id, reasons }) => `- refused ${id}: ${reasons.join(', ')}`),
    `Order: baseline first ${report.order.baselineFirst}, framework first ${report.order.frameworkFirst}`, '',
    `Accepted: baseline ${baseline.accepted}/${baseline.attempts}, framework ${framework.accepted}/${framework.attempts}`, '',
    '| Metric | Pairs with data | Baseline per accepted | Framework per accepted | Median paired difference | Lower / equal / higher |',
    '| --- | ---: | ---: | ---: | ---: | ---: |',
    ...Object.entries(report.metrics).map(([name, m]) =>
      `| ${name} | ${m.pairs}/${comparable} | ${show(m.baseline.perAccepted)} | ${show(m.framework.perAccepted)} | ${show(m.medianDifference)} | ${m.lower} / ${m.equal} / ${m.higher} |`), '',
    'Differences are framework minus baseline. Failed attempts count toward the effort per accepted result.', '',
    ...(report.bias.length ? ['Known bias:', ...report.bias.map(item => `- ${item}`), ''] : []),
    `Conclusion: ${report.conclusion.status}. ${report.conclusion.statement}`,
    ...report.conclusion.reasons.map(reason => `- ${reason}`),
  ];
  return lines.join('\n');
}

function main([command, option, ...rest]) {
  if (!command || command === '--help') return console.log(usage);
  if (rest.length || (option && option !== '--json')) throw new Error(usage);
  if (command === 'template') return console.log(JSON.stringify(template(), null, 2));
  if (command === 'schema') return console.log(JSON.stringify(z.toJSONSchema(form, { io: 'input' }), null, 2));
  let data;
  try {
    if (fs.statSync(command).size > 4194304) throw new Error();
    data = JSON.parse(fs.readFileSync(command, 'utf8'));
  } catch {
    throw new Error('Cannot read the form. Expected a JSON file up to 4 MB. Start from: node examples/evaluate.js template');
  }
  const report = compare(data);
  console.log(option ? JSON.stringify(report, null, 2) : render(report));
}

if (require.main === module) {
  try { main(process.argv.slice(2)); } catch (error) {
    if (error instanceof z.ZodError) {
      console.error('The form is incomplete or invalid. Nothing was compared. Fix these fields and run again:');
      // Paths and codes only; the values may describe private work.
      for (const { path, code } of error.issues.slice(0, 20)) console.error(`- ${path.join('.') || 'form'}: ${code}`);
      if (error.issues.length > 20) console.error(`- and ${error.issues.length - 20} more`);
    } else console.error(error.message);
    process.exitCode = 1;
  }
}
module.exports = { compare, render, template };
