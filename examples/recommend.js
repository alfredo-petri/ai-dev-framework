const { withClient } = require('./client');
const { performance } = require('node:perf_hooks');
const cases = require('./recommend-cases.json');

const outcome = result => result.status === 'recommended' ? result.recommendations[0].name : result.status;
const accepts = item => [item.expect, ...(item.alsoAccept ?? [])];

// search_skills never ranks, so only a single hit counts as its first choice.
const literal = ({ matches }) => matches.length === 1 ? matches[0].name : matches.length ? 'ambiguous' : 'no-match';

async function evaluate(call, set) {
  const positives = set.filter(item => item.expect.startsWith('ai-df-'));
  const negatives = set.filter(item => !item.expect.startsWith('ai-df-'));
  const misses = [];
  const count = { recommend: [0, 0], sentence: [0, 0], keywords: [0, 0] };
  let abstentions = 0, ms = 0;
  for (const item of set) {
    const { request, context, technologies } = item;
    const start = performance.now();
    const result = outcome(await call('recommend_skills', { request, context, technologies }));
    ms += performance.now() - start;
    const answers = {
      recommend: result,
      sentence: literal(await call('search_skills', { query: request.slice(0, 160) })),
      keywords: literal(await call('search_skills', { query: item.keywords })),
    };
    const positive = positives.includes(item);
    if (positive && !result.startsWith('ai-df-')) abstentions++;
    for (const [name, answer] of Object.entries(answers)) {
      if (positive ? accepts(item).includes(answer) : answer.startsWith('ai-df-') && !accepts(item).includes(answer)) {
        count[name][positive ? 0 : 1]++;
      }
    }
    if (!accepts(item).includes(result)) misses.push({ request, expect: item.expect, result });
  }
  const report = Object.fromEntries(Object.entries(count).map(([name, [hits, wrong]]) => [name, {
    firstChoice: `${hits}/${positives.length}`, undueRecommendations: `${wrong}/${negatives.length}`,
  }]));
  return { ...report, abstentions: `${abstentions}/${positives.length}`, meanMs: Number((ms / set.length).toFixed(2)), misses };
}

if (require.main === module) withClient(async call => {
  for (const name of ['development', 'evaluation']) {
    console.log(JSON.stringify({ set: name, ...await evaluate(call, cases[name]) }, null, 2));
  }
});
module.exports = { evaluate, cases };
