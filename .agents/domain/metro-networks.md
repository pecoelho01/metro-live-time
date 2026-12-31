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
- Sem esse sinal, o fecho continua a ser deduzido do horário (`isMetroClosed`): antes das 06:30 ou depois do último comboio de cada estação. A frase ainda não foi observada por nós.

### Horário oficial

- As estimativas de Lisboa (estação, favoritos, viagem, mapa e MCP) seguem o horário do GTFS do Metro, guardado em `apps/web/src/app/lib/metro/lisbon/timetable-data.ts` e lido por `lib/metro/timetable.ts`. A aplicação não descarrega o horário.
- O ficheiro é gerado, não se edita. Para o gerar, extrair o GTFS (`https://files.mobilitydatabase.org/tld-716/latest.zip`, cópia da Mobility Database, que não indica a licença; o site do Metro recusa descargas automáticas) e correr `pnpm generate:lisbon-timetable <pasta>`.
- O dia de serviço muda às 03:00. Os fins de semana, os feriados nacionais obrigatórios e o 13 de junho usam o horário de fim de semana. As exceções do `calendar_dates.txt` prevalecem. Não há greves nem dias especiais.
- Há comboios que só percorrem parte da linha (por exemplo, do Rato ao Campo Grande): têm o destino real, mas pertencem ao sentido do terminal. A viagem só propõe os que chegam ao fim do troço.
- A "Frequência esperada" do mapa é a média, na hora atual, dos intervalos entre comboios em todas as estações e sentidos da linha.
- A tabela tem o período atual e, quando o Metro já o publicou, o seguinte; a aplicação muda no próprio dia. Depois do fim da validade, continua a usar o último.
- O script confirma todas as partidas da tabela com o GTFS, lidas como a aplicação as lê. Os testes de lógica usam um horário fictício (`tests/helpers/regular-timetable.ts`), por isso não mudam com o horário.
- O workflow `.github/workflows/horario-lisboa.yml` verifica o GTFS todas as semanas e abre um PR na branch `chore/horario-lisboa` quando a tabela muda. Falha se a descarga ou a validação falharem, ou se faltarem menos de 30 dias para o fim do último período publicado. Precisa da opção do repositório "Allow GitHub Actions to create and approve pull requests".
- Nesse PR: fechar e reabrir para o CI arrancar e, se for preciso, gerar de novo as capturas que mostram a frequência ou estimativas. Depois de uma mudança de horário, há outro PR só para retirar o período que acabou.
- Se o script falhar, o GTFS mudou de formato ou está incompleto: corrigir o script ou esperar por uma versão nova; a tabela anterior mantém-se.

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
