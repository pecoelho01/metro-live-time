# Redes de Metro: Lisboa e Porto

O MetroLiveTime serve duas redes com fontes de dados diferentes. Código comum tem de preservar os dois comportamentos.

## Fonte das diferenças

- `apps/web/src/app/lib/metro/config.ts` define cada rede (`NetworkConfig`) e é a única fonte das diferenças entre Lisboa e Porto.
- O campo `dataMode` decide o comportamento: `"live"` em Lisboa e `"estimated"` no Porto.
- Decidir comportamento por `network.dataMode` ou por outros campos da configuração, e não por comparações soltas com `"lisbon"`, `"porto"` ou com os slugs.
- Os URLs usam slugs em português (`lisboa`, `porto`); o código usa ids (`lisbon`, `porto`). Converter com `getNetworkBySlug` e `getNetworkById`.

## Lisboa (`dataMode: "live"`)

- Os tempos de espera vêm da API do Metro de Lisboa, através de `apps/web/src/server/shared/metro-api` e de `/api/waiting/[station]`.
- O estado das linhas tem duas fontes, ambas em `apps/web/src/server/features/line-status`: `getLinhas.php` (principal) e `estadoLinha/todos` da API do Metro (alternativa, quando a principal falha). O texto da alternativa durante uma perturbação ou um fecho ainda não foi observado.
- O estado das linhas, as interrupções, os elevadores e as notificações web push existem apenas para Lisboa.
- Quando a API falha ou não devolve tempos, a interface recorre a estimativas e tem de as identificar como estimadas, não como tempo real.
- Com o metro fechado, a API de tempos pode responder com o texto "Circulação encerrada". O servidor (`stations.mapper.ts`) reconhece só essa frase (ignorando maiúsculas, acentos, espaços nas pontas e um ponto final) e devolve `200` com `{ "resposta": [], "isClosed": true }`, sem segunda tentativa. A estação, os favoritos, o mapa, a viagem e o MCP indicam então que o metro está fechado, sem estimativas nem comboios. Qualquer outro texto continua a ser uma falha, tal como a frase vinda de uma só estação quando a rede tem registos de outras.
- Sem esse sinal, o fecho continua a ser deduzido do horário fixo (`isMetroClosed`). A frase ainda não foi observada por nós.

## Porto (`dataMode: "estimated"`)

- Não existe fonte de tempos reais. Os tempos são estimados a partir dos dados estáticos de `apps/web/src/app/lib/metro/porto/data.ts`, como `lineHeadwayMinutes`.
- Não fazer pedidos à API do Metro de Lisboa para o Porto nem apresentar estimativas como tempo real.
- Funcionalidades que dependem de dados em tempo real, como notificações, ficam indisponíveis e a interface deve explicá-lo.
- No servidor MCP (`/mcp`), os tempos do Porto são sempre estimados, sem pedidos aos serviços de Lisboa, e não há estado das linhas nem interrupções.

## Ao alterar código comum

- Verificar o efeito da alteração nas duas redes ou restringi-la explicitamente a uma delas através da configuração.
- Manter a origem de cada tempo (`source: "live" | "estimated"`) até à interface.
- Ao acrescentar uma diferença entre redes, adicioná-la a `NetworkConfig` e a `config.ts` em vez de criar condições espalhadas.
- Cobrir com testes os dois modos quando a alteração tocar em lógica partilhada.
