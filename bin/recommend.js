const { z } = require('zod');

const recommendInput = z.strictObject({
  request: z.string().trim().min(1).max(1000),
  context: z.string().trim().max(2000).default(''),
  technologies: z.array(z.string().trim().min(1).max(60)).max(16).default([]),
});

// English and Portuguese signals, matched against whole accent-free words.
// Weight reflects how specific a signal is. Signals below 1 never suggest
// an entry on their own.
const SIGNALS = {
  create: [0.5, 'create|creat(?:es|ing)|add|adding|build|new|implement|make|develop|cri(?:ar|e|a|ando|acao)|adicion(?:ar|e|a)|implement(?:ar|e|a)|nov[oa]s?|constru(?:ir|a)|desenvolv(?:er|a)|mont(?:ar|e)'],
  write: [0.5, 'write|writing|add|create|increase|improve|escrev(?:er|a)|cri(?:ar|e|a|ando|acao)|adicion(?:ar|e)|aument(?:ar|e)'],
  open: [0.5, 'open|create|file|report|register|abr(?:ir|a)|cri(?:ar|e)|registr(?:ar|e)|report(?:ar|e)'],
  check: [0.5, 'check|search|find|look|available|verifi(?:car|que)|procur(?:ar|e)|busc(?:ar|que)|disponivel'],
  update: [0.5, 'updat(?:e|es|ing)|upgrade|version|atualiz(?:ar|e|acao|acoes)|versao'],
  project: [0.5, 'project|repository|repo|projeto|repositorio'],
  read: [0.5, 'read|load|understand|ler|leia|carreg(?:ar|ue)|entend(?:er|a)'],
  fix: [1, 'fix(?:es|ing)?|correct|repair|resolve|solve|corrig(?:ir|e)|corrija|consert(?:ar|e)|arrum(?:ar|e)|resolv(?:er|a)'],
  bug: [1, 'bugs?|bugfix|defects?|errors?|crash(?:es|ing)?|broken|breaks|wrong|incorrect|fail(?:s|ed|ing|ure)?|notworking|erros?|defeitos?|quebr(?:a|ado|ada|ou)|falh(?:a|as|ando|ou)|incorret[oa]|errad[oa]'],
  component: [1, 'components?|button|modal|widget|componentes?|botao'],
  feature: [1, 'features?|modules?|endpoint|screen|page|funcionalidades?|modulos?|tela|pagina'],
  refactor: [1, 'refactor(?:s|ing)?|restructure|extract|split|simplify|refator(?:ar|e|acao)|reestrutur(?:ar|e)|extra(?:ir|ia)|separ(?:ar|e)|simplifi(?:car|que)'],
  improve: [1, 'improv(?:e|es|ing|ement)|enhance|optimi[sz]e|faster|melhor(?:ar|e|ia)|otimiz(?:ar|e)|aprimor(?:ar|e)'],
  test: [1, 'tests?|testing|coverage|testes?|cobertura'],
  scope: [1, 'scope|impact|affected|escopo|impacto|afetad[oa]s?'],
  visual: [1, 'visual|visuals|style|design|visua(?:l|is)|estilo'],
  quality: [1, 'quality|regressions?|qualidade|regress(?:ao|oes)'],
  issue: [1, 'issues?|ticket|chamado'],
  close: [1, 'clos(?:e|es|ing)|fech(?:ar|e)|encerr(?:ar|e)'],
  framework: [1, 'framework|adf'],
  context: [1, 'context|constitution|contexto|constituicao'],
  subagent: [1.5, 'subagents?|delegat(?:e|ing)|subagentes?|deleg(?:ar|ue)'],
  risk: [3, 'risks?|riscos?'],
  audit: [3, 'audit|checklist|auditoria|audit(?:ar|e)'],
  classify: [3, 'classify|classifi(?:car|que)|categorize'],
  commit: [3, 'commits?|commitar|comit(?:ar|e)'],
  document: [3, 'aicontext|document|documentation|document(?:ar|e|acao)'],
  diagram: [3, 'flowcharts?|diagrams?|mermaid|fluxogramas?|diagramas?'],
  workflow: [3, 'workflows?'],
  init: [3, 'initiali[sz]e|bootstrap|setup|inicializ(?:ar|e)'],
};
for (const [name, [weight, pattern]] of Object.entries(SIGNALS)) {
  SIGNALS[name] = { weight, pattern: new RegExp(`^(?:${pattern})$`) };
}

const RULES = {
  'agent-bugfix': [['fix', 'bug']],
  'agent-component-creation': [['create', 'component']],
  'agent-component-refactor': [['refactor', 'component']],
  'agent-feature-module': [['create', 'feature']],
  'agent-improvement': [['improve'], ['refactor']],
  'subagent-scope-mapper': [['subagent', 'scope']],
  'subagent-style-reference-scout': [['subagent', 'visual']],
  'subagent-refactor-engineer': [['subagent', 'refactor']],
  'subagent-test-engineer': [['subagent', 'test']],
  'subagent-quality-guardian': [['subagent', 'quality']],
  'skill-read-project-context': [['read', 'context']],
  'skill-classify-change': [['classify']],
  'skill-build-scope-map': [['scope']],
  'skill-collect-visual-references': [['visual']],
  'skill-build-risk-matrix': [['risk']],
  'skill-write-tests': [['write', 'test']],
  'skill-run-audit-checklist': [['audit']],
  'skill-document-aicontext': [['document']],
  'skill-commit-changes': [['commit']],
  'skill-open-github-issue': [['open', 'issue']],
  'skill-close-github-issue': [['close', 'issue']],
  'skill-open-framework-issue': [['open', 'framework', 'issue']],
  'skill-search-update': [['check', 'update', 'framework']],
  'skill-update': [['update', 'framework']],
  'skill-project-init': [['init', 'project']],
  'skill-create-flowchart': [['diagram']],
  'skill-create-workflow': [['create', 'workflow']],
};

const TECHNOLOGIES = [
  [/^(?:react|next|vue|nuxt|svelte|angular|tailwind|css)/, ['component', 'visual']],
  [/^(?:jest|vitest|playwright|cypress|pytest|junit|mocha)/, ['test']],
  [/^mermaid/, ['diagram']],
  [/^github/, ['issue']],
];

const NEGATION = /^(?:no|not|never|without|dont|doesnt|cannot|nao|sem|nunca|jamais)$/;
const plain = text => text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();

// Record each signal as wanted or excluded. A negation reaches the end of its
// clause, so "fix it, do not write tests" excludes only the tests.
function read(text) {
  const wanted = new Map();
  const excluded = new Set();
  let position = 0;
  const clauses = plain(text).replace(/['’]/g, '')
    .replace(/\b(?:(?:does|is|do) not work(?:ing)?|(?:doesnt|isnt|dont) work(?:ing)?|nao (?:esta )?funciona(?:ndo)?)\b/g, 'notworking')
    .replace(/\bsub[- ]agent/g, 'subagent').replace(/\bset up\b/g, 'setup').replace(/\btest framework\b/g, 'tests')
    .split(/[.,;:!?\n]+|\b(?:but|only|just|mas|apenas|somente)\b/);
  for (const clause of clauses) {
    let negated = false;
    for (const word of clause.match(/[a-z0-9]+/g) ?? []) {
      position++;
      if (NEGATION.test(word)) negated = true;
      for (const [name, { pattern }] of Object.entries(SIGNALS)) {
        if (!pattern.test(word)) continue;
        if (negated) excluded.add(name);
        else wanted.set(name, [...(wanted.get(name) ?? []), { word, position }]);
      }
    }
  }
  for (const name of wanted.keys()) excluded.delete(name);
  return { wanted, excluded };
}

function evaluate(rule, request, context) {
  const found = rule.filter(name => request.wanted.has(name));
  if (!found.some(name => SIGNALS[name].weight >= 1)) return null;
  if (rule.some(name => request.excluded.has(name))) return null;
  const supported = rule.filter(name => !found.includes(name) && context.wanted.has(name));
  const missing = rule.filter(name => !found.includes(name) && !supported.includes(name));
  // Nearby words describe the action better than a component named in passing.
  const close = found.length === rule.length && request.wanted.get(found[0]).some(({ position }) =>
    found.every(name => request.wanted.get(name).some(hit => Math.abs(hit.position - position) <= 3)));
  const weigh = names => names.reduce((sum, name) => sum + SIGNALS[name].weight, 0);
  return {
    score: weigh(found) + weigh(supported) / 2 - missing.length / 2 + (close ? 0.5 : 0),
    missing, rule,
    conflicts: found.filter(name => context.excluded.has(name)),
    reasons: [
      ...found.map(name => `request: ${name} ("${request.wanted.get(name)[0].word}")`),
      ...supported.map(name => `context: ${name} ("${context.wanted.get(name)[0].word}")`),
    ],
  };
}

function createRecommender(entries) {
  const catalog = entries.map(({ name, description, file }) => {
    const rules = RULES[name.replace(/^ai-df-/, '')];
    if (!rules) throw new Error(`Missing recommendation rule: ${name}`);
    return { name, description, family: file.split('/')[0], rules };
  });
  return ({ request, context, technologies }) => {
    const asked = read(request);
    const given = read(context);
    const known = technologies.map(label => ({
      label, signals: TECHNOLOGIES.find(([pattern]) => pattern.test(plain(label)))?.[1],
    }));
    const ranked = catalog.flatMap(({ rules, ...entry }) => {
      const [best] = rules.map(rule => evaluate(rule, asked, given)).filter(Boolean).sort((a, b) => b.score - a.score);
      if (!best) return [];
      const stack = known.filter(({ signals }) => signals?.some(name => best.rule.includes(name)));
      return [{ entry, ...best, stack }];
    // Technologies order equal candidates. They never create or confirm one.
    }).sort((a, b) => b.score - a.score || b.stack.length - a.stack.length);
    const [top, next] = ranked;
    const conflicts = top?.conflicts ?? [];
    const clear = top && !top.missing.length && !conflicts.length && (!next || top.score - next.score >= 0.5);
    const status = !top ? 'no-match' : clear ? 'recommended' : 'ambiguous';
    const names = ranked.slice(0, 3).map(({ entry }) => entry.name);
    const question = status === 'recommended' ? undefined
      : status === 'no-match' ? 'No catalog entry matches. What engineering outcome do you need, if any?'
      : conflicts.length ? `The context excludes what the request asks for (${conflicts.join(', ')}). Which one applies?`
      : names.length > 1 ? `Which outcome do you need: ${names.join(', ')}?`
      : `Please confirm the missing detail: ${top.missing.join(', ')}.`;
    return {
      status,
      recommendations: ranked.slice(0, 3).map(({ entry, reasons, missing, stack }) => ({
        ...entry, reasons: [...reasons, ...stack.map(({ label }) => `technology: ${label}`)], missing,
      })),
      conflicts, ...(question ? { question } : {}),
      unusedTechnologies: known.filter(({ signals }) => !signals).map(({ label }) => label),
      next: status === 'recommended' ? `Call load_skill with {"name":"${top.entry.name}"}. This does not authorize any action.`
        : 'Ask the user before loading a procedure.',
    };
  };
}

module.exports = { recommendInput, createRecommender };
