# Changelog

## v2.4.0

- Name adapters in the policy (`adapters: {name: {family, executable, model, ...}}`) and select one explicitly per agent task with `task.adapter`. With a single adapter, or the legacy `opencode` block, the behavior is unchanged; with more than one, an agent task must declare its adapter. No adapter or account is ever switched automatically, and the adapter name, family, model, arguments, permissions and limits are part of the signed decision.
- Add the read-only `check_adapter` tool: it runs only `--version` for a policy-defined executable in a clean, disposable environment and reports the version, credential presence (never the value), permissions and limits. A missing adapter executable no longer prevents the server from starting; it is reported and re-checked immediately before any run.
- Ship the Codex CLI adapter as a contract-only family. Codex is not supported for real use: its isolation is not yet verified against a real client, so delegation to Codex is refused at workflow creation and at dispatch with guidance, and nothing re-routes the task to another adapter.
- Record each dispatch in the local `adapter/dispatch` metric with a fixed `family/result` label (verified, verifier-failed, contract, timeout, cancelled, auth, unavailable, refused, execution); no adapter name, model or path is stored. The supervised runtime now exposes 20 tools (6 read-only plus 14 runtime).

## v2.3.0

- **Privacy fix for OpenCode delegation.** Earlier adapters let OpenCode send the assignment a second time to generate a session title, in some cases to a model outside the policy. Each approved dispatch now makes no title request, and the exact OpenCode arguments are part of the signed decision.
- Read OpenCode's JSON events. Reject incomplete, repeated or tool-using answers, keep provider messages out of errors, and report tokens and known cost in the workflow status. Adapters that print a single JSON object still work but must accept the new arguments.
- Add the optional policy field `opencode.maxOutputTokens` and `examples/delegate.js`, an end-to-end delegation with a simulated adapter, a real OpenCode process with a fake local provider, or a provider you authorize.
- Add a local paired evaluation for tasks done with and without the framework: a machine-readable form, comparability checks and a report of accepted results, corrections, regressions, time, tokens and known cost. Failures count, missing values are never zero, and small or synthetic samples produce no claim. Includes a protocol and pilot guide.

## v2.2.0

- Add the read-only `recommend_skills` tool. Send a request in English or Portuguese, with optional context and technologies, to get ordered catalog entries with reasons and missing signals. Ambiguous or contradictory requests return a question; unrelated requests return no match. `search_skills` and all 27 IDs are unchanged. The default server now has six tools, 19 with the supervised runtime.
- Add a standalone offline reviewer for signed approvals, refusals and revocations. Inspect the exported decision in a terminal and confirm the exact action before generating a detached signature. The MCP server still receives only the public key.
- Diagnose interrupted 1.x updates without retrying native refresh. Add a read-only migration check for explicitly authorized legacy locations and a manual recovery path for edited, linked or uncertain files.

## v2.1.0

- Limit OpenCode input to the assignment's writable files and explicitly permitted read-only dependencies. The signed review shows the exact file scope, byte counts and input limit. Local verification still checks the complete candidate.
- Existing policies now send only each task's writable files. To share additional context, authorize it in the policy, declare it on the task and request a fresh decision.
- Add a guided MCP connection example for OpenCode 2 and `mcpServers` clients. Verify a local package or an explicit npm pin, discover and load a skill over stdio, then print a configuration snippet without editing the client.
- Check Git, SQLite and operator policy only for an explicitly requested supervised connection. Keep the existing MCP and independent review interfaces.
- Refresh the repository launch kit for the published 2.0.0 release, including accessible artwork, the MCP-only migration path, the CSV walkthrough and the limits of the available evidence.

## v2.0.0

- **Breaking:** use MCP for all catalog access. Node.js 22.12+ and the bundled dependency on the MCP SDK are required. Keep `mcp`, `mcp --runtime FILE` and the independent `review` command.
- Remove native installation, assistant adapters, the Claude plugin and `install`, `link`, `inject`, `status`, `check-update`, `check-update-if-needed`, `update` and `uninstall`. Follow the [migration guide](https://github.com/alfredo-petri/ai-dev-framework/blob/v2.0.0/docs/migration.md) for cleanup and rollback.
- Expose all 27 existing IDs as MCP prompts. Initialization instructions explain discovery and loading. Keep the 23 support resources and five default read-only tools.
- Supervised updates compare the running server, target package and npm. Remove native refresh, repair and integration fields. Reconnect after an approved upgrade.

## v1.12.1

- Release workflow: wait up to 15 minutes for npm to serve a new version and its tarball before verifying the source commit. Versions 1.10.0 and 1.12.0 needed a manual rerun to create the tag and GitHub Release. No change to the CLI or MCP tools.

## v1.12.0

- Add `get_skill_details`, a read-only MCP tool that returns a catalog entry's metadata, complete instructions, section index, direct and reverse references and bundled support documents in one call.
- Add an opt-in local MCP runtime with scoped inspection, literal search, structured reports, SQLite workflows and independently signed decisions.
- Verify command results in disposable Git worktrees. Dispatch bounded OpenCode assignments, preserve successful siblings and check combined output before human integration.
- Connect `search-update` and `update` to version discovery and approved, exact-version installation with native adapter refresh. See [runtime setup](https://github.com/alfredo-petri/ai-dev-framework/blob/v1.12.0/docs/runtime.md).
- Keep the 27 command IDs and the `search_skills`, `load_skill`, `plan_change` and `review_handoff` contracts. Plain `mcp` remains read-only.
- The OpenCode adapter is tested against a protocol fixture, not yet against a live model. v1.11.0 was not published; its changes ship here.

Start the read-only server with `npx -y @alfredo-petri/ai-dev-framework@1.12.0 mcp`.

## v1.10.0

- Add `ai-dev-framework mcp` for local discovery, on-demand guidance, dependency planning and evidence checks over stdio.
- Keep all 27 command IDs and generate native skill documents from the package catalog.
- Protect personalized files during CLI installation, linking and removal. Add isolated CLI and MCP integration tests.
- Load packaged reference material via MCP resources. Use Node 22.12+ for MCP; native CLI commands retain Node 18 support.
- Publish from GitHub Actions using npm trusted publishing (OIDC). Gate publication on the exact release subject and verify the source revision before creating missing tags and GitHub Releases.

Start the local server with `npx -y @alfredo-petri/ai-dev-framework@1.10.0 mcp`. See the [client configuration](https://github.com/alfredo-petri/ai-dev-framework/tree/v1.10.0#connect-an-mcp-client) and [native migration guide](https://github.com/alfredo-petri/ai-dev-framework/blob/v1.10.0/docs/migration.md).

## v1.9.1

### CLI

- `check-update` corrigido: comparava contra `github releases/latest`, que fica travado em `v1.0.0` (o publish workflow só cria git tags, nunca um Release) — reportava "up to date" mesmo com o npm muitas versões à frente. Agora consulta o registry do npm, a mesma fonte usada por `update`
- `update` corrigido: após `npm install -g @latest`, o processo continuava rodando com `SKILL_WRAPPERS`/`AGENTS` antigos já carregados em memória — sobrescrevia os arquivos de skill no disco corretamente, mas gerava os slash commands a partir da lista antiga, deixando skills novas (ex: `create-workflow`) sem comando registrado. Agora reexecuta um processo novo (`update --offline`) após o `npm install -g`, garantindo que o código recém-instalado seja o que gera os wrappers

## v1.9.0

### Skills

- Nova skill `create-workflow` para criar workflows padronizados (rules, skills e templates integrados) com anatomia correta e checkpoints de segurança, baseada no processo `/create-workflow`
- Slash command registrado: `/ai-df-skill-create-workflow` (total: 27 slash commands)

### CLI / Docs

- `SKILL_WRAPPERS` atualizado para distribuir `ai-df-skill-create-workflow` em Claude, Codex, Copilot, opencode e Antigravity
- README atualizado com contagem real de 27 skills/slash commands em todas as tabelas e listas

## v1.8.0

### CLI

- Novo agente `antigravity` — `link antigravity` injeta o framework em `~/.gemini/antigravity-cli/AGENTS.md` e cria 26 symlinks de skills em `~/.gemini/antigravity-cli/skills/`
- Novo IDE `antigravityide` — `inject antigravityide` injeta regras em `.agent/rules/ai-dev-framework.md` e cria 26 workflow wrappers em `.agent/workflows/`
- `inject --global antigravityide` injeta regras e workflows em `~/.gemini/antigravity-ide/global_workflows/`
- `link --all`, `inject --global`, `status`, `help` e `uninstall` agora reconhecem Antigravity quando detectado

### Docs

- Conteúdo do PR #2 de @ildopetrijunior adaptado ao estado atual do repo: contagem 26, release posterior a `v1.7.0` e padrão de symlinks pós `v1.6.5`
- Adicionada spec auditável em `specs/001-antigravity-support/`

## v1.7.0

### Skills

- Nova skill `create-flowchart` para criar diagramas Mermaid e viewers HTML interativos com pan/zoom, resize, tela cheia, alternância código/diagrama, cópia de fonte e link para Mermaid Live
- Slash command registrado: `/ai-df-skill-create-flowchart` (total: 26 slash commands)

### CLI / Docs

- `SKILL_WRAPPERS` atualizado para distribuir `ai-df-skill-create-flowchart` em Claude, Codex, Copilot e opencode
- README atualizado com contagem real de 26 skills/slash commands e inclusão de `project-init` nas listas públicas

## v1.6.5

### CLI

- `~/.agents/skills/` é agora a fonte de verdade para todas as skills; outros destinos (`~/.config/opencode/skills/`, `~/.codex/skills/`, `~/.copilot/skills/`) recebem symlinks apontando para este diretório em vez de cópias independentes
- Nova função `symlinkNativeSkillWrappers` que cria/recria symlinks atomicamente (remove stale antes de criar)
- `removeNativeSkillWrappers` atualizado para remover symlinks corretamente via `lstatSync`

## v1.6.4

### CLI

- `link opencode` agora instala as 24 skills também em `~/.config/opencode/skills/`, garantindo compatibilidade com o opencode que lê skills neste diretório nativo além de `~/.agents/skills/`
- `uninstall` agora remove skills de `~/.config/opencode/skills/` além dos demais diretórios

## v1.6.3

### CLI

- Novo agente `opencode` — `link opencode` instala 24 skills em `~/.agents/skills/`, diretório carregado automaticamente pelo opencode como external skills
- `link --all` agora detecta e linka o opencode quando `~/.config/opencode/` existe ou `opencode` está no PATH
- `uninstall` agora remove as skills instaladas em `~/.agents/skills/`
- `help` atualizado com `opencode` na lista de CLI agents

### Docs

- README: opencode adicionado na tabela de CLI agents suportados
- README: nova seção "Skills no opencode" com lista completa das 24 skills instaladas

## v1.6.2

### Docs

- `README.md`: nova seção "Princípio Interface/Adapter" explicando o padrão; pipeline anotado com responsabilidades de interface/adapter por etapa; descrições de agents, sub-agents e skills atualizadas; estrutura de arquivos expandida com `templates/` e `contracts-template.md`

## v1.6.1

### Constitution / Core

- `constitution.md`: novo Princípio VIII — Interface/Adapter; fluxo de documentação atualizado para incluir `contracts` antes de `planning`; estrutura de pastas expandida com `adapters/`
- `agents.md`: direção obrigatória atualizada com Princípio VIII; fluxo `constitution → specification → contracts → planning → tasks → implementation`

### Sub-agents / Skills

- `quality-guardian`: bloqueio agora inclui nova integração sem interface (violação Princípio VIII)
- `scope-mapper`: mapeia interfaces existentes e sinaliza integrações sem interface como débito; saída expandida
- `test-engineer`: nova seção "Padrão Interface/Adapter em testes" — injeção via interface, adapters in-memory preferíveis a mocks
- `run-audit-checklist`: novo bloco "Padrão Interface/Adapter" no checklist bloqueante; critério de bloqueio expandido
- `build-scope-map`: identifica interfaces existentes e integrações sem interface no mapeamento
- `document-aicontext`: formato de módulo expandido com seção `## Interfaces / Contratos`; tabela de regras atualizada

## v1.6.0

### Agents / Sub-agents / Skills

- **Padrão Interface/Adapter obrigatório** em todos os agents, sub-agents e skills
- `agent-base`: nova seção "Padrão Interface/Adapter" — regra transversal aplicada a todos os agents; define que toda funcionalidade nova define contrato/interface antes da implementação concreta
- `feature-module-agent`: novo artefato obrigatório `contracts.md` na pasta `specs/[###-slug]/`; workflow atualizado para aprovar `contracts.md` junto com `plan.md`
- `component-creation-agent`: workflow atualizado — step de definição de interface/contrato antes do código; "Não fazer" expandido
- `component-refactor-agent`: nova seção "Padrão Interface/Adapter na refatoração" — regras para extrair interfaces ao componentizar e refatorar integrações
- `improvement-agent`: regras obrigatórias expandidas — toda nova integração exige interface correspondente
- `bugfix-agent`: regras obrigatórias expandidas — fixes não bypassam contratos existentes
- `refactor-engineer`: nova seção "Padrão Interface/Adapter" + workflow atualizado para definir interfaces antes de extrações
- `write-tests`: nova regra — testar via interface/contrato, não via implementação concreta; sinalizar ausência de interface como débito

### Templates

- Novo template `contracts-template.md` — estrutura para definição de interfaces, adapters e componentes base em specs de feature

## v1.5.3

### Skills

- `project-init` e `collect-visual-references`: instalação do `ui-ux-pro-max` agora mencionada com comando para todos os agents (`claude codex copilot cursor windsurf gemini`)

## v1.5.2

### Skills / Agents

- `collect-visual-references`: integração opt-in com `ui-ux-pro-max` — se `skills/ui-ux-pro-max/` estiver presente no projeto, skill invoca o motor de busca para referências de estilo, cor e tipografia complementares
- `component-creation-agent`: menciona invocação opcional de `ui-ux-pro-max --design-system` antes do style-reference-scout
- `project-init`: saída final sugere instalação independente de `ui-ux-pro-max` para design intelligence completo

## v1.5.1

### Skills

- `project-init`: perguntas expandidas para 24 questões em 5 grupos, cada uma com sugestões guiadas (checkboxes/letras) + opção de descrever livremente; mapeamento explícito pergunta → seção da `constitution.md`; racional gerado automaticamente quando conteúdo for específico

## v1.5.0

### Skills

- `project-init` — nova skill que inicializa infraestrutura de contexto AI em qualquer projeto: cria `AGENTS.md`, `constitution.md`, `components-registry.md` e pasta `aicontext/` via entrevista guiada em 5 grupos de perguntas (identidade, stack, domínio, qualidade, convenções); detecta stack automaticamente e cria bridges para cada AI tool presente (Claude Code, Codex, Copilot, Cursor, Windsurf)
- Slash command registrado: `/ai-df-skill-project-init` (total: 25 slash commands)

### Templates

- `agents-template.md` — template base para `AGENTS.md` de projeto
- `constitution-template.md` — template base para `constitution.md` com 9 seções cobrindo tipagem, arquitetura, stack, domínio, segurança, qualidade e governança
- `components-registry-template.md` — template base para `components-registry.md` com tabela estruturada e tipos de componente
- `aicontext-index-template.md` — template base para `aicontext/README.md` com índice e convenções de manutenção

### Agents

- `bugfix-agent`: invoca `document-aicontext` quando fix altera comportamento observável
- `improvement-agent`: invoca `document-aicontext` quando melhoria altera comportamento público
- `component-creation-agent`: invoca `document-aicontext` após registro em `components-registry.md`
- `component-refactor-agent`: invoca `document-aicontext` quando mudança altera interface pública do módulo

### Skills (updates)

- `build-scope-map`: handoff agora inclui lista de candidatos para `components-registry.md` identificados durante mapeamento
- `run-audit-checklist`: checklist agora verifica se novo componente reutilizável foi registrado em `components-registry.md`

## v1.4.0

### CLI

- Novo canal de distribuição: `.claude-plugin/` manifest adicionado — framework agora installável via `claude plugin marketplace add alfredo-petri/ai-dev-framework && claude plugin install ai-dev-framework@ai-dev-framework` sem precisar de `npm install -g` + `link`
- `.claude-plugin/skills/` com 24 wrappers usando `${CLAUDE_PLUGIN_ROOT}` — slash commands disponíveis automaticamente após instalação como plugin
- `skill.json` adicionado na raiz — compatibilidade com ferramentas que usam formato universal de skill (uipro-cli, skills.sh, etc.)
- `update --offline` e `check-update --offline` — re-aplica arquivos locais e re-linka agentes sem acesso à rede
- Output colorido via ANSI codes (zero dependências adicionais): ✓ verde, ✗ vermelho, avisos amarelos, itens não detectados em dim
- Spinner animado durante `update` (npm install)
- CI `npm-publish.yml`: cria e faz push de tag `vX.Y.Z` no GitHub após publicação no npm

## v1.3.4

### CLI

- `link codex` e `link gemini` agora embute o conteúdo de `constitution.md` e `agents.md` diretamente no arquivo de instruções global (`AGENTS.md` / `GEMINI.md`), garantindo que o agente tenha as regras em contexto sem depender de leituras adicionais de arquivo
- `link codex` remove automaticamente `~/.codex/instructions.md` caso exista (arquivo obsoleto criado por versões < 1.3.2)
- `uninstall` também remove `~/.codex/instructions.md` obsoleto se presente
- `update` agora instala via npm registry (`@alfredo-petri/ai-dev-framework@latest`) em vez do GitHub diretamente, evitando divergência entre `npm install -g` e `update`
- Skill wrappers nativos (Codex, Copilot) incluem instrução de fallback indicando `ai-dev-framework install && link` caso o arquivo referenciado não exista

## v1.3.3

### CLI

- `link codex` agora também cria 24 skills nativas em `~/.codex/skills/<name>/SKILL.md`, além de injetar `~/.codex/AGENTS.md`
- `uninstall` remove os wrappers de skills criados para Codex e Copilot

## v1.3.2

### CLI

- Corrigido `link codex`: agora injeta o AI Dev Framework em `~/.codex/AGENTS.md`, arquivo carregado pelo Codex CLI atual, em vez de `~/.codex/instructions.md`

## v1.3.1

### Docs

- `CLAUDE.md` criado na raiz do repo com regras de release flow para Claude Code
- Regras de release adicionadas em `agents.md`, `.github/copilot-instructions.md`, `.cursor/rules/ai-dev-framework.mdc` e `.windsurfrules` — cobre Claude Code, Codex, Copilot IDE, Cursor e Windsurf neste repositório

## v1.3.0

### CLI

- Novo comando `inject` — injeta o framework em projetos e configurações globais de IDEs
  - `inject` (sem flags): cria arquivos de instrução no diretório atual para todas as IDEs
  - `inject --global`: injeta na config global das IDEs detectadas
  - `inject [ide...]`: filtra IDEs específicas (`copilot`, `cursor`, `windsurf`)
  - IDEs suportadas: VS Code + Copilot, Cursor, Windsurf
- `link --all` agora injeta config global nas IDEs detectadas (Cursor, Windsurf) além dos CLI agents
- `update` também re-linka IDEs globais após atualização
- `status` exibe seção **IDEs (global)** com detecção por IDE

### Skills

- `open-framework-issue` — guia o usuário por perguntas estruturadas (categoria, título, descrição, contexto, evidências, critérios de aceite) e abre issue no repositório `alfredo-petri/ai-dev-framework` via `gh issue create`
- Slash command registrado: `/ai-df-skill-open-framework-issue` (total: 24 slash commands)

### GitHub Actions

- `auto-label-issues` — aplica label automaticamente em issues recém-abertas com base no prefixo do título (`feat:`, `fix:`, etc.) ou no corpo da issue; cria a label no repositório se não existir
- `npm-publish` — publica automaticamente no npm a cada push na `master`; verifica versão, entrada no CHANGELOG e README antes de publicar; requer secret `NPM_TOKEN`

## v1.2.4

### Docs

- README atualizado com seção de IDE plugins e tabela de comandos `inject`

## v1.2.3

### CLI

- Detecção e link do GitHub Copilot CLI corrigidos para binário `copilot` e formato nativo de skills (`~/.copilot/skills/`)
- Adicionado `createCopilotSkillWrappers` — cria `SKILL.md` + `README.md` por skill em `~/.copilot/skills/<name>/`
- `uninstall` remove skills do Copilot via `removeCopilotSkillWrappers`

## v1.2.2

### CLI

- Corrigido: detecção do GitHub Copilot CLI agora checa binário `copilot` ou diretório `~/.copilot/` — antes exigia `github-copilot-cli` (binário npm descontinuado)
- `link copilot` cria skills em `~/.copilot/skills/<name>/{SKILL.md,README.md}` no formato nativo do Copilot CLI — antes escrevia em `~/.config/gh-copilot/instructions.md` (inexistente)
- `uninstall` agora remove skills do Copilot CLI em `~/.copilot/skills/`

## v1.2.1

### Docs

- README reescrito com exemplos de uso para cada agent, sub-agent, skill e tool
- Seção de slash commands com lista completa dos 23 comandos disponíveis

## v1.2.0

### Skills

- `open-github-issue` — abre issue GitHub com label correlata antes de implementar (bug/enhancement/refactor/documentation/chore)
- `close-github-issue` — comenta resumo da implementação e fecha issue após commit-changes

### Agents

- `agent-base`: pipeline atualizado — open-github-issue antes de implementar, close-github-issue como último passo

### CLI

- 2 novos slash commands: `ai-df-skill-open-github-issue`, `ai-df-skill-close-github-issue`

## v1.1.1

### CLI

- Corrigido: slash commands agora criados em `~/.claude/commands/<name>.md` (formato correto do Claude Code)
- Era: `~/.claude/skills/<name>/SKILL.md` (não existe no Claude Code)

## v1.1.0

### CLI

- `link claude` agora cria 21 skill wrappers em `~/.claude/skills/` — agents, sub-agents e skills disponíveis como slash commands no Claude Code
- Nomenclatura: `ai-df-agent-*`, `ai-df-subagent-*`, `ai-df-skill-*`
- `uninstall` remove wrappers de `~/.claude/skills/` automaticamente
- `update` recria wrappers após atualização de arquivos

## v1.0.0

### Arquitetura

- Conversão completa para Convenção 1 da indústria (agents usam sub-agents, skills e tools)
- `agents/` — orchestrators com goal de alto nível (eram skills/orchestrators)
- `sub-agents/` — especialistas com missão única (eram agents/)
- `skills/` — capabilities compostas e reutilizáveis (nova camada)
- `tools/` — operações atômicas (nova camada)

### Agents

- `bugfix-agent` — corrigir comportamento incorreto com mudança mínima segura
- `component-creation-agent` — criar novo componente preservando padrão do projeto
- `component-refactor-agent` — refatorar com componentização e separação lógica-UI
- `feature-module-agent` — criar feature/módulo com disciplina de spec e relatório
- `improvement-agent` — melhorar código existente sem regressão

### Sub-agents

- `scope-mapper` — mapear escopo e contratos antes de refatorar
- `style-reference-scout` — coletar referências visuais antes de criar UI
- `refactor-engineer` — refatorar de forma conservadora
- `test-engineer` — criar cobertura por matriz de risco
- `quality-guardian` — gate final bloqueante de auditoria

### Skills

- `read-project-context` — leitura obrigatória de constitution + agents.md
- `classify-change` — classificar mudança como feature, fix, improvement ou component
- `build-scope-map` — mapeamento de escopo e contratos
- `collect-visual-references` — coleta de referências visuais
- `build-risk-matrix` — matriz de risco para decisão de testes
- `write-tests` — escrita de testes no framework do projeto
- `run-audit-checklist` — checklist bloqueante de auditoria final
- `document-aicontext` — documentar mudanças em aicontext/
- `commit-changes` — agrupar e executar commits semânticos por funcionalidade
- `search-update` — verificar atualizações disponíveis (uma vez por sessão)
- `update` — atualizar framework para a versão mais recente

### Tools

- `inspect-files` — leitura sistemática de arquivos e estrutura
- `search-codebase` — busca de símbolos e padrões
- `run-command` — execução de comandos e interpretação de saída
- `emit-structured-output` — formato canônico de output

### CLI

- `ai-dev-framework install` — instala framework em `~/.ai-dev-framework/`
- `ai-dev-framework link [agent|--all]` — injeta referência em agents CLI
- `ai-dev-framework check-update` — verifica atualizações no GitHub
- `ai-dev-framework update` — atualiza para a versão mais recente
- `ai-dev-framework status` — estado da instalação e agents detectados
- `ai-dev-framework uninstall` — remove `~/.ai-dev-framework/`

Agents CLI suportados: Claude Code, OpenAI Codex CLI, GitHub Copilot CLI, Gemini CLI
