# Servidor e integrações externas

Regras para `apps/web/src/server/`. Complementam `apps/web/AGENTS.md`.
Código desta pasta corre apenas no servidor e é o único sítio onde podem existir segredos e chamadas a fornecedores externos.

## Estrutura

- `features/<feature>/`: uma pasta por funcionalidade, com `*.service.ts` → `*.gateway.ts` e, quando necessário, `*.mapper.ts` e `*.types.ts`.
  - O tratamento HTTP (`Request`, validação de parâmetros, `Response`) fica no Route Handler em `src/app/api/`, que chama o service.
  - O service contém a lógica de negócio.
  - O gateway fala com o fornecedor externo.
  - O mapper converte a resposta externa em tipos da aplicação.
  - Features atuais: `elevators`, `line-status`, `stations`, `interruptions`, `places`, `web-push`, `station-exits`, `admin`, `mcp` e `service-status`.
  - `mcp` define as tools do servidor MCP (`src/app/mcp/`) e reutiliza os services das outras features, sem gateway próprio.
  - `service-status` mede as fontes de dados com os gateways, e não com os services, para não medir respostas em cache nem de uma fonte alternativa.
- `shared/`: clientes partilhados de fornecedores.
  - `metro-api`: autenticação e token da API do Metro de Lisboa.
  - `supabase`: `callSupabaseRpc`, que faz as chamadas RPC ao Supabase; o erro de configuração em falta é definido por cada feature.
- Ficheiros na raiz da pasta: apenas infraestrutura transversal (`http.ts` e `request-rate-limit.ts`, que inclui `rateLimitedResponse` para respostas `429`).
- Ao criar uma funcionalidade nova, seguir a estrutura de `features/` em vez de acrescentar ficheiros soltos.

## Pedidos a fornecedores externos

- Usar `requestText` e `fetchJson` de `http.ts`, ou os clientes de `shared/`, em vez de `fetch` ou clientes novos. As chamadas RPC ao Supabase usam `shared/supabase`.
- Definir sempre um timeout adequado e tratar timeouts, erros HTTP, JSON inválido, HTML inesperado e campos ausentes.
- Validar e mapear a resposta antes de a usar ou devolver; não reenviar ao cliente payloads externos sem filtrar.
- Lançar erros com `createHttpError`, com uma mensagem útil e o estado HTTP adequado.
- Não desativar a validação TLS (`rejectUnauthorized: false`) em pedidos a fornecedores externos, incluindo a API do Metro.
- Nos testes, simular os fornecedores; os testes não podem fazer pedidos de rede reais.

## Respostas e cache

- Construir respostas com `jsonResponse` e `errorResponse` de `http.ts`.
- `errorResponse` e `jsonResponse` usam `no-store` por defeito; manter esse valor em erros, endpoints administrativos e respostas com dados de utilizadores.
- Aplicar `cacheControl` público apenas a dados públicos e com tempos curtos, alinhados com a frequência de atualização dos dados.
- Exceção: estatísticas agregadas sobre janelas longas, como o histórico de interrupções de 24 h, 7 e 30 dias (`/api/interruptions`), podem usar um `stale-while-revalidate` longo (até 45 min) para evitar arranques a frio da função. O `s-maxage` mantém-se curto, para que, com tráfego, os dados não fiquem mais antigos do que isso; só o primeiro pedido depois de um período sem acessos recebe a versão antiga. Não aplicar esta exceção a estado em tempo real.
- Exceção: dados de catálogo quase estáticos, como as saídas das estações vindas da sinalética (`/api/station-exits`), podem usar `s-maxage` de um dia e `stale-while-revalidate` de uma semana. Listas vazias e dados de uma fonte alternativa, como o OpenStreetMap, mantêm `no-store`, porque podem resultar de uma falha temporária do catálogo.

## Segredos e dados sensíveis

- Ler segredos apenas de variáveis de ambiente (`METRO_*`, `SUPABASE_*`, chaves VAPID, configuração admin, `SERVICE_STATUS_CRON_SECRET`).
- Nunca incluir segredos, tokens, cookies, PINs, subscrições push ou payloads sensíveis em logs, mensagens de erro ou respostas.
- Variáveis `NEXT_PUBLIC_*` são enviadas para o browser; nunca usar este prefixo para segredos.
- Manter validação de origem, rate limit e limites de tamanho de pedido (`request-rate-limit.ts`, `requestJsonRecord`) nos endpoints que escrevem dados.
