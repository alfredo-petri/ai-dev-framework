const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { SKILL_WRAPPERS } = require('../bin/cli');
const { loadEntry, support } = require('../bin/mcp');
const { withClient } = require('../examples/client');

test('catalog covers the shipped workflows and support files with stable relative references', () => {
  const root = path.resolve(__dirname, '..');
  const files = ['agents', 'sub-agents', 'skills', 'tools', 'templates'].flatMap(dir =>
    fs.readdirSync(path.join(root, dir)).filter(f => f.endsWith('.md')).map(f => `${dir}/${f}`));
  const catalog = [...support, ...SKILL_WRAPPERS.map(e => e.file)];
  for (const file of files) assert(catalog.includes(file), `Unmapped document: ${file}`);
  for (const { name, description } of SKILL_WRAPPERS) {
    assert.match(name, /^ai-df-[a-z0-9]+(?:-[a-z0-9]+)*$/);
    assert(name.length <= 64 && description.trim() && description.length <= 1024);
  }
});

test('selection fixtures distinguish exact hits, ambiguous queries and unrelated requests', () =>
  withClient(async (call, client) => {
    for (const [family, query, id] of [
      ['agents', 'feature module agent', 'ai-df-agent-feature-module'],
      ['sub-agents', 'scope mapper', 'ai-df-subagent-scope-mapper'],
      ['skills', 'classify change', 'ai-df-skill-classify-change'],
    ]) {
      const search = async query => (await call('search_skills', { query })).matches.filter(m => m.family === family);
      assert.deepEqual((await search(query)).map(m => m.name), [id]);
      assert((await search('ai-df')).length > 1);
      assert.deepEqual(await search('weather forecast'), []);
    }
    const { resources } = await client.listResources();
    assert.equal(resources.length, support.length);
    for (const { uri } of resources) {
      const { contents } = await client.readResource({ uri });
      assert(contents[0].text.trim());
    }
    await assert.rejects(client.readResource({ uri: 'adf://catalog/package.json' }));
    await assert.rejects(client.readResource({ uri: 'file:///private/not-in-catalog' }));
  }));

test('missing documents and symlinks fail closed and can be repaired', t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'adf-catalog-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  for (const dir of ['agents', 'sub-agents', 'skills', 'tools', 'templates']) {
    const entry = { name: `sample-${dir}`, file: `${dir}/sample.md` };
    const file = path.join(root, entry.file);
    fs.mkdirSync(path.dirname(file));
    const fails = () => assert.throws(() => loadEntry(entry, root),
      err => err.message.includes(entry.name) && err.message.includes('Reinstall') && !err.message.includes(root));
    fails();
    fs.symlinkSync(__filename, file);
    fails();
    fs.unlinkSync(file);
    fs.writeFileSync(file, '# Recovered');
    assert.equal(loadEntry(entry, root), '# Recovered');
  }
});
