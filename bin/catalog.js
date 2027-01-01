const SKILL_WRAPPERS = [
  // Agents
  { name: 'ai-df-agent-bugfix',              file: 'agents/bugfix-agent.md',              description: 'Bugfix agent — corrects incorrect behavior with minimal safe change. Use to fix a confirmed bug.' },
  { name: 'ai-df-agent-component-creation',  file: 'agents/component-creation-agent.md',  description: 'Component creation agent — creates new components preserving project patterns. Use when creating a new component.' },
  { name: 'ai-df-agent-component-refactor',  file: 'agents/component-refactor-agent.md',  description: 'Component refactor agent — refactors with componentization and logic-UI separation. Use when refactoring a component.' },
  { name: 'ai-df-agent-feature-module',      file: 'agents/feature-module-agent.md',      description: 'Feature module agent — creates new features/modules with spec, plan and report discipline. Use when starting a new feature.' },
  { name: 'ai-df-agent-improvement',         file: 'agents/improvement-agent.md',         description: 'Improvement agent — improves existing code without regression or pattern deviation. Use for incremental improvements.' },
  // Sub-agents
  { name: 'ai-df-subagent-scope-mapper',           file: 'sub-agents/scope-mapper.md',           description: 'Scope mapper sub-agent — maps scope, contracts and candidate files before refactoring or testing.' },
  { name: 'ai-df-subagent-style-reference-scout',  file: 'sub-agents/style-reference-scout.md',  description: 'Style reference scout sub-agent — collects visual references before creating new UI components.' },
  { name: 'ai-df-subagent-refactor-engineer',      file: 'sub-agents/refactor-engineer.md',      description: 'Refactor engineer sub-agent — refactors code conservatively with componentization and logic extraction.' },
  { name: 'ai-df-subagent-test-engineer',          file: 'sub-agents/test-engineer.md',          description: 'Test engineer sub-agent — creates test coverage by risk matrix using the project test framework.' },
  { name: 'ai-df-subagent-quality-guardian',       file: 'sub-agents/quality-guardian.md',       description: 'Quality guardian sub-agent — blocking auditor for regressions, edge cases and rule violations. Final gate.' },
  // Skills
  { name: 'ai-df-skill-read-project-context',       file: 'skills/read-project-context.md',       description: 'Read project context skill — mandatory first step reading constitution, agents.md and domain context.' },
  { name: 'ai-df-skill-classify-change',            file: 'skills/classify-change.md',            description: 'Classify change skill — classifies a change as feature, fix, improvement or component.' },
  { name: 'ai-df-skill-build-scope-map',            file: 'skills/build-scope-map.md',            description: 'Build scope map skill — maps in-scope files, contracts and ambiguities before a change.' },
  { name: 'ai-df-skill-collect-visual-references',  file: 'skills/collect-visual-references.md',  description: 'Collect visual references skill — inspects existing components to extract visual patterns and tokens.' },
  { name: 'ai-df-skill-build-risk-matrix',          file: 'skills/build-risk-matrix.md',          description: 'Build risk matrix skill — builds unit/component/integration test coverage plan by risk.' },
  { name: 'ai-df-skill-write-tests',                file: 'skills/write-tests.md',                description: 'Write tests skill — writes tests using the project test framework following existing patterns.' },
  { name: 'ai-df-skill-run-audit-checklist',        file: 'skills/run-audit-checklist.md',        description: 'Run audit checklist skill — blocking final audit checklist for regressions, contracts and rule compliance.' },
  { name: 'ai-df-skill-document-aicontext',         file: 'skills/document-aicontext.md',         description: 'Document aicontext skill — creates or updates aicontext/<module>.md after a feature or fix.' },
  { name: 'ai-df-skill-commit-changes',             file: 'skills/commit-changes.md',             description: 'Commit changes skill — groups and executes semantic commits by functionality.' },
  { name: 'ai-df-skill-open-github-issue',           file: 'skills/open-github-issue.md',           description: 'Open GitHub issue skill — opens an issue with a correlated label before starting any implementation.' },
  { name: 'ai-df-skill-close-github-issue',          file: 'skills/close-github-issue.md',          description: 'Close GitHub issue skill — comments implementation summary and closes the issue after commit-changes.' },
  { name: 'ai-df-skill-open-framework-issue',        file: 'skills/open-framework-issue.md',        description: 'Open framework issue skill — guides user through structured questions and opens an issue in the ai-dev-framework repository.' },
  { name: 'ai-df-skill-search-update',              file: 'skills/search-update.md',              description: 'Search update skill — checks for available framework updates once per session.' },
  { name: 'ai-df-skill-update',                     file: 'skills/update.md',                     description: 'Update skill — upgrades the MCP server package after independent signed approval.' },
  { name: 'ai-df-skill-project-init',               file: 'skills/project-init.md',               description: 'Project init skill — bootstraps AI context infrastructure (AGENTS.md, constitution.md, components-registry.md, aicontext/) by interviewing the user about the project.' },
  { name: 'ai-df-skill-create-flowchart',           file: 'skills/create-flowchart.md',           description: 'Create flowchart skill — creates Mermaid flowcharts, architecture diagrams, sequence diagrams and optional interactive HTML viewers.' },
  { name: 'ai-df-skill-create-workflow',            file: 'skills/create-workflow.md',            description: 'Create workflow skill — creates standardized workflows with rules, skills and templates, correct anatomy and safety checkpoints.' },
];

module.exports = { SKILL_WRAPPERS };
