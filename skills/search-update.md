# search-update

**Skill**: Verificação de atualizações disponíveis do ai-dev-framework.

## Quando usar

Usar sob solicitação do usuário ou quando ele habilitar a consulta. Não verificar automaticamente na inicialização. Não repetir consultas de rotina na mesma sessão.

## Procedimento

### 1. Preferir a tool MCP `search_update`

Se anunciada pelo cliente, chamar `search_update` com `{}`. Mostrar `running` (processo atual), `global` (pacote no destino configurado), `managed` (catálogo nativo), `latest` (npm), `releaseNotes`, `target` e `integrations`. Um campo ausente ou nulo não comprova instalação.

- `downgrade`: não instalar uma versão inferior.
- `repair`: informar que a aplicação anterior ficou incompleta. Preservar arquivos personalizados antes de solicitar reparo.
- `restartRequired` sem reparo, com pacote e catálogo em dia: conferir o comando e a versão fixada pelo cliente e reconectar, sem reinstalar.
- `available`: oferecer a versão exata e encaminhar para `skills/update.md` apenas se o usuário desejar.
- Erro de rede: informar que a consulta foi inconclusiva. Não interpretar como versão atualizada.

Encerrar aqui se a tool foi usada. Em MCP somente leitura, orientar a verificação manual. Não contornar uma recusa com outra ferramenta.

### 2. Alternativa para a CLI nativa

Invocar `tools/run-command.md`:

```bash
ai-dev-framework check-update-if-needed
```

Este comando verifica internamente se a última checagem foi há mais de 24 horas. Se não foi, encerra silenciosamente. Se foi, executa a checagem completa.

### 3. Interpretar o resultado

**Se output estiver vazio ou "up to date":**
- Nenhuma ação necessária
- Prosseguir com a tarefa normalmente

**Se houver atualização disponível:**
- Apresentar ao usuário as informações exibidas pelo comando:
  - Versão instalada vs. versão mais recente
  - Lista de mudanças (release notes)
- Perguntar ao usuário: **"Deseja atualizar o ai-dev-framework agora?"**
  - Se sim: invocar `skills/update.md`
  - Se não: prosseguir normalmente e não perguntar novamente na sessão

### 4. Registrar execução na sessão

Após executar (independentemente do resultado), marcar internamente que a verificação já ocorreu nesta sessão para não repetir.

## Regras

- Consultar novamente apenas por pedido explícito ou para conferir uma instalação
- Não bloquear a tarefa do usuário — a verificação é secundária
- Se o comando falhar, sinalizar a indisponibilidade e prosseguir
- Não perguntar sobre atualização se o framework já está na versão mais recente

## Saída esperada

- **Sem atualização**: nenhuma saída visível ao usuário
- **Com atualização**: apresentar versão disponível + mudanças + pergunta de confirmação
