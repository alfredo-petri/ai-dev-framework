const { version } = require('../package.json');

function metadata({ name, description, file }) {
  return { name, description, family: file.split('/')[0], file };
}

// Index only explicit mentions. Headings and example commands inside fenced
// snippets stay in the original Markdown, not in the navigation metadata.
function inspect(markdown) {
  const sections = [];
  const mentions = new Set();
  let fence;
  for (const [i, line] of markdown.split(/\r?\n/).entries()) {
    const marker = line.match(/^ {0,3}(`{3,}|~{3,})/)?.[1];
    if (fence) {
      if (marker?.startsWith(fence) && line.trim() === marker) fence = undefined;
      continue;
    }
    if (marker) {
      fence = marker;
      continue;
    }
    const heading = line.match(/^(#{1,6})\s+(.+)$/);
    if (heading) sections.push({ title: heading[2], level: heading[1].length, line: i + 1 });
    for (const [, id] of line.matchAll(/`\/?([a-z][a-z0-9-]*)`/g)) mentions.add(id);
    for (const [, file] of line.matchAll(/(?:^|adf:\/\/catalog\/|[\s`(])((?:[\w-]+\/)?[\w-]+\.md)(?=$|[\s`),:;#]|\.(?:\s|$))/g)) {
      mentions.add(file);
    }
  }
  return { sections, mentions };
}

function createDetailsLookup(entries, support, loadEntry, uriFor) {
  const catalog = entries.map(entry => ({
    ...metadata(entry),
    shortName: entry.name.replace(/^ai-df-(?:skill|agent|subagent)-/, ''),
    stem: entry.file.split('/').pop().replace(/\.md$/, ''),
  }));
  const mentionsEntry = (mentions, entry) =>
    [entry.name, entry.file, entry.stem].some(key => mentions.has(key));
  // Build the reverse index only when details are requested. Cache identifiers,
  // not document bodies; a client-supplied string is never used as a path.
  let reverse;
  return ({ name }) => {
    const id = name.replace(/^\//, '');
    const matches = catalog.filter(e => e.name === id || e.shortName === id || e.stem === id);
    if (!matches.length) throw new Error('Unknown catalog name. Use search_skills to find the exact ID.');
    if (matches.length > 1) throw new Error(`Ambiguous name. Use one of: ${matches.map(e => e.name).join(', ')}`);
    const [entry] = matches;
    const markdown = loadEntry(entry);
    const { sections, mentions } = inspect(markdown);
    if (!reverse) {
      const index = new Map(catalog.map(e => [e.name, []]));
      for (const source of catalog) {
        const refs = source === entry ? mentions : inspect(loadEntry(source)).mentions;
        for (const target of catalog) {
          if (source !== target && mentionsEntry(refs, target)) index.get(target.name).push(metadata(source));
        }
      }
      reverse = index;
    }
    const resources = support.filter(file => mentions.has(file)).map(file => ({
      uri: uriFor(file), file, markdown: loadEntry({ file, name: file }),
    }));
    return {
      ...metadata(entry), shortName: entry.shortName, version, markdown, sections, resources,
      references: catalog.filter(e => e !== entry && mentionsEntry(mentions, e)).map(metadata),
      referencedBy: reverse.get(entry.name),
    };
  };
}

module.exports = { createDetailsLookup };
