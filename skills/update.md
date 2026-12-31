# update

**Skill**: Instalar uma versão confirmada do AI Dev Framework e reaplicar o catálogo e os vínculos gerenciados.

## Quando usar

Após `skills/search-update.md` ou quando o usuário solicitar uma atualização ou reparo. Nunca instalar sem aprovação explícita.

## Procedimento

### 1. Identificar o destino

Usar o resultado de `search_update` ou consultar a tool com `{}`. Mostrar versão em execução, pacote no destino, catálogo nativo, versão proposta, notas da versão e integrações afetadas. Sem novidade, encerrar. Em caso de reparo, preservar personalizações e explicar o conflito. Sem destino configurado, solicitar ao operador a configuração da manutenção.

### 2. Obter a decisão independente

No MCP com execução habilitada, chamar `request_approval` com `{"update":"X.Y.Z"}`, substituindo X.Y.Z pela versão exata de `latest`. Se a resposta for `installed`, conferir se basta reconectar. Se for `pending`, apresentar `approvalId` ao operador para revisão externa. Não solicitar chaves, assinar em nome dele ou interpretar uma mensagem do chat como autorização do executor.

### 3. Instalar e conferir

Após a decisão assinada, chamar `update_framework` com `{"approvalId":"…"}`. Se a versão, o destino ou os vínculos mudarem, consultar novamente e obter nova decisão. Se houver recusa ou revogação, parar.

- `passed`: informar a versão instalada, os vínculos reaplicados e o caminho `cli`. Atualizar a referência do cliente com autorização do titular e reconectar. Confirmar `running`, `global` e, se existir, `managed` com `search_update`.
- `failed` ou interrupção: informar a fase e conferir o estado atual. O pacote pode ter sido instalado antes de um conflito nos arquivos. Preservar arquivos personalizados; resolver o conflito e solicitar reparo. Não afirmar que houve reversão automática.
- Um cliente fixado em uma versão anterior pelo `npx` continua nela até que a configuração seja ajustada.

### 4. Alternativa para uso nativo

Fora do MCP, somente a pedido do titular e após confirmação explícita, seguir `tools/run-command.md` com `ai-dev-framework update`. Para reaplicar apenas o pacote já instalado e os vínculos existentes, usar `ai-dev-framework update --offline --linked-only`. Conferir com `ai-dev-framework status`. Não usar a CLI para contornar uma recusa do MCP.

## Saída esperada

Versões antes e depois, integrações atualizadas, conflitos preservados e eventuais passos para reconexão.
