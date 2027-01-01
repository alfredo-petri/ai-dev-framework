# create-workflow

**Skill**: Cria workflows padronizados de alto desempenho contendo rules, skills e templates integrados, com anatomia correta, checkpoints de segurança e composição coesa entre workflow → rules → skills.

## Quando usar

Invocar pelo prompt MCP `ai-df-skill-create-workflow` ou quando o usuário pedir para criar um novo workflow, comando composto ou automação de processo (setup, feature, deploy, auditoria, documentação, gestão) que precise orquestrar rules e skills próprias.

Pré-requisito: pasta `.context/workflows/` no projeto alvo (criar se não existir).

## Procedimento

### Etapa 1 — Levantar propósito

Perguntar, se ainda não estiver claro:

1. Qual processo o workflow automatiza (criação de feature, deploy, auditoria, onboarding etc.)?
2. Qual domínio (desenvolvimento, gestão, infraestrutura, qualidade)?
3. Quem invoca (dev, tech lead, PM, DevOps)?
4. Qual output esperado ao final (arquivos, configs, documentos, deploys)?
5. Quais rules/skills existentes já cobrem parte do processo?

### Etapa 2 — Classificar o workflow

| Categoria | Escopo | Exemplo |
|-----------|--------|---------|
| Setup & Scaffolding | inicialização, configs, estrutura de pastas | `/setup-project` |
| Feature Development | criação de features, CRUD, páginas | `/create-feature` |
| Quality & Testing | auditoria, testes, refatoração | `/run-audit` |
| Deploy & Release | build, deploy, versionamento | `/deploy-staging` |
| Documentation | PRDs, ADRs, runbooks | `/write-prd` |
| Management | sprints, backlog, riscos | `/plan-sprint` |
| Meta | criação de workflows/skills/rules | `/create-workflow` |

### Etapa 3 — Desenhar os steps

- Mínimo 3, máximo 15 steps
- Cada step: ação (verbo imperativo: Criar, Validar, Gerar, Configurar), validação, saída verificável
- Sequência estritamente sequencial — nenhum step pula etapa anterior
- Incluir condições (if/else) quando o workflow variar por contexto

### Etapa 4 — Posicionar checkpoints

- Obrigatório antes de: deploy, push, delete, envio de emails, publicação, criação de recurso externo
- Obrigatório após: geração de artefato complexo (`workflow.md`, `skill.md`, `rule.md`), para revisão
- Formato: `### 🔒 Checkpoint — <o que será revisado>`
- Máximo 3 checkpoints por workflow — acima disso, dividir o workflow

### Etapa 5 — Identificar rules necessárias

- Código → rule de qualidade de código
- Artefato de gestão → rule de padrão de artefato
- Cria skills → rule de qualidade de skills
- Cria workflows → rule de qualidade de workflows (recursivo)
- Cada rule segue anatomia: motivo, diretrizes, gatilho, exemplos (errado + correto), exceções
- Máximo 3 rules por workflow — acima, consolidar

### Etapa 6 — Identificar skills necessárias

- Envolve construção (código, docs, config) → skill de construção
- Envolve gestão → skill de gestão do domínio
- É meta (cria outros workflows/skills) → skill de meta-construção
- Cada skill segue anatomia: nome (verbo/gerúndio), descrição (≤240 chars), instruções (≤10 etapas), regras, ≥2 exemplos
- Uma skill = um domínio, nunca misturar
- Máximo 3 skills por workflow

### Etapa 7 — Nomear o workflow

- Padrão `/verbo-domínio`, lowercase, hífen, ≤30 caracteres sem a `/`
- Verbo imperativo: `create`, `setup`, `deploy`, `run`, `write`, `plan`
- Autoexplicativo — o usuário sabe o que acontece ao invocar

### Etapa 8 — Escrever descrição e pré-requisitos

- Descrição: 1-2 frases, ≤300 caracteres, responde "o que acontece ao invocar?"
- Pré-requisitos: pastas, docs de referência, rules/skills que devem estar ativas, estado do projeto — cada item verificável

### 🔒 Checkpoint — Revisão da arquitetura

Apresentar para aprovação antes de gerar arquivos: nome, descrição, steps (ação/validação/saída), checkpoints, rules identificadas, skills identificadas, pré-requisitos.

### Etapa 9 — Construir os arquivos

Estrutura final em `.context/workflows/<nome-do-workflow>/`:

```
<nome-do-workflow>/
├── workflow.md
├── rules/
│   └── rule-<domínio>.md
└── skills/
    └── <nome-da-skill>/
        ├── skill.md
        ├── templates/   (opcional)
        └── references/  (opcional)
```

`workflow.md` segue: `# Workflow: /nome` → `## Descrição` → `## Pré-requisitos` → `## Rules Ativas` → `## Skills Utilizadas` → `## Steps` → `## Checkpoints` → `## Output Final`.

`rule-<domínio>.md` segue: `# Rule: <nome>` → `## Motivo` → `## Diretrizes` → `## Gatilho` → `## Exemplos` (errado + correto) → `## Exceções`.

Cada `skill.md` segue o mesmo padrão deste documento (nome, quando usar, procedimento em etapas, saída esperada).

### 🔒 Checkpoint — Revisão dos artefatos completos

Apresentar todos os arquivos gerados (`workflow.md`, `rules/*.md`, `skills/*/skill.md` e opcionais) para aprovação final antes do registro.

### Etapa 10 — Validar consistência

Checar: rules/skills referenciadas no `workflow.md` existem em disco; nenhuma rule conflita com rules globais do projeto; nenhuma skill duplica skill global existente; templates/referências citados existem; progressive disclosure respeitado (nome + descrição ≤100 tokens por skill).

## Saída esperada

- Workflow completo em `.context/workflows/<nome-do-workflow>/`
- `workflow.md` com anatomia completa (nome, descrição, steps, checkpoints, output)
- Rules em `rules/` com anatomia completa
- Skills em `skills/` com anatomia completa e ≥2 exemplos cada
- Relatório de consistência: zero conflitos entre workflow ↔ rules ↔ skills
- Workflow pronto para invocação via `/comando`
