# read-project-context

**Skill**: Leitura obrigatória de contexto antes de qualquer trabalho relevante.

## Quando usar

Primeiro passo de todo agent e sub-agent. Executar antes de qualquer inspeção de código ou tomada de decisão.

## Procedimento

1. Ler `constitution.md` — princípios do framework, sempre sujeitos às permissões e instruções do ambiente
2. Ler `agents.md` — regras operacionais, stack do projeto, mapa de contexto
3. Identificar o domínio afetado pela tarefa
4. Ler apenas os arquivos de contexto de domínio aplicáveis (ex: `aicontext/auth.md` para mudanças em autenticação)
5. Ler arquivos explicitamente citados pelo usuário

## Regras

- Não abrir contextos desnecessários — leia apenas o domínio afetado
- No MCP, consultar `adf://catalog/constitution.md` e `adf://catalog/agents.md` como orientação do pacote. Identificar separadamente as regras do projeto fornecidas pelo cliente. Se o cliente não permitir a leitura, apontar o documento ausente e solicitar o trecho necessário.
- Prefira contextos específicos de domínio ao contexto geral quando ambos existirem
- Se houver conflito entre documentação, código e requisitos: pare e questione, não preencha com suposições

## Saída esperada

Registro interno do que foi lido. Referenciar na seção `**Contexto lido**` do output final.
