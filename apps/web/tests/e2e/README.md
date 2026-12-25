# Testes e2e (Playwright)

As regras para manter estes testes atualizados estão em `.agents/policies/e2e-tests.md`.

Os testes e2e usam o build de produção (`next start` na porta 3100) e respondem a todos os pedidos `/api/*` com dados fixos (`fixtures/api-mocks.ts`). Não chamam a API do Metro nem precisam de segredos. O relógio fica fixo ao meio-dia de Lisboa (`fixtures/test.ts`).

## Organização

As pastas seguem as rotas da aplicação (`homepage/`, `network/`, `estacoes/`, `linhas/`, ...). O sufixo do ficheiro decide em que dispositivos o teste corre:

| Sufixo | O que testa | Projetos |
| --- | --- | --- |
| `*.interaction.spec.ts` | Cliques, toque, navegação, diálogos | `desktop` e `mobile` sempre; `desktop-safari`, `mobile-android` e `ipad` em PR e push na `main` só com a tag `@todos-dispositivos` (todos os testes no run noturno e localmente) |
| `*.visual.spec.ts` | Capturas de ecrã (tag `@captura`, só em `desktop` e `mobile`), scroll horizontal e tamanho dos alvos (44 px táteis, 24 px desktop) | `desktop`, `mobile`, `mobile-small`, `ipad` |
| `*.logic.spec.ts` | Dados e regras (favoritos, partidas, estados de erro) | `logic` (desktop Chromium) |
| `*.perf.spec.ts` | Fluidez: LCP, CLS, long tasks e frames por segundo | `perf-desktop`, `perf-mobile` (Chromium com CPU 4× mais lenta e rede 4G) |

Em cada PR e push na `main`, `desktop-safari`, `mobile-android` e `ipad` correm só os testes de interação marcados com a tag `@todos-dispositivos`; `desktop` (Chromium) e `mobile` (WebKit) correm todos. Marcar um teste quando cobre um fluxo crítico cujo comportamento depende do motor, do toque, do layout, do teclado, da geolocalização ou do armazenamento. A tag escreve-se por extenso em cada `test(...)`, nunca no `describe`:

```ts
test("abre a estação mais próxima", { tag: "@todos-dispositivos" }, async ({ page }) => {
```

O `pnpm test:e2e-scripts` falha se existir uma tag desconhecida (por exemplo, mal escrita).

Importar sempre `test` e `expect` de `fixtures/test.ts`, e não de `@playwright/test`, para ter os mocks, o relógio fixo e as verificações descritas abaixo.

Os testes que dependem de detalhes internos do router do Next (por exemplo, os cabeçalhos dos pedidos RSC no teste do ecrã de espera) vão para `*.logic.spec.ts`, para correrem num só projeto. Os helpers partilhados da navegação estão em `helpers/navigation.ts`.

## Esperas

`page.goto` e `page.reload` esperam pelo `load` (ou pelo `waitUntil` pedido) e depois pela hidratação: o React já ligou o `<body>` e todos os `a[href]`, `button`, `input`, `select` e `textarea` da página, e já não existe o ecrã de espera (`.page-loading`). Não esperam pelos dados pedidos pelo cliente nem por componentes carregados depois (por exemplo, o diagrama do mapa). Um teste que dependa deles tem de os esperar com uma asserção que repete (`toContainText`, `toHaveCount`, ...), sobretudo antes de medir o layout ou de comparar capturas.

A rede parada (`networkidle`) só se usa em dois casos:

- na fluidez, através de `openPageWhenIdle` (`helpers/perf.ts`), para não medir durante o carregamento;
- para provar que um pedido não acontece (por exemplo, o Porto não pede tempos reais).

Para testar o que muda com o tempo, como a atualização a cada 10 ou 30 segundos, chamar `page.clock.install({ time: SERVICE_HOURS_INSTANT })` antes do `goto` e avançar com `page.clock.runFor(...)`, como em `network/live-refresh.logic.spec.ts`. Nunca esperar em tempo real.

## Acessibilidade

Os testes de `acessibilidade/` cobrem várias rotas e correm só em `logic`:

- `axe.logic.spec.ts` procura violações das regras WCAG A e AA em cada ecrã de `APP_SCREENS`, em desktop com o tema claro e em mobile com o tema escuro. Um ecrã novo tem de ser acrescentado a essa lista.
- `keyboard.logic.spec.ts` verifica a ordem do Tab, o foco visível e os fluxos feitos só com o teclado.

O axe não consegue medir o contraste do texto sobre vidro ou gradientes: para isso existe o `pnpm check:contrast`. Também não substitui um teste com um leitor de ecrã.

Uma violação conhecida entra em `KNOWN_VIOLATIONS`, com a regra e o elemento; o resto do ecrã continua a ser verificado.

## Falhas automáticas

Além das asserções, um teste falha quando:

- a página faz um pedido `/api/*` sem mock: acrescentar o mock em `fixtures/api-mocks.ts`, ou registar uma rota com `page.route` no teste;
- há um erro de JavaScript não tratado, incluindo nos callbacks dos temporizadores: se for o próprio teste a provocá-lo, permitir só essa mensagem com `test.use({ allowedPageError: /mensagem/ })` no `describe` mais pequeno possível. Os prefetches do Next cancelados por uma navegação, que o WebKit comunica como erros, são ignorados.

Estas verificações têm testes próprios em `fixtures/unexpected-problems.logic.spec.ts`.

Isto também se aplica aos testes com `test.fail`: estes problemas não contam como a falha esperada. Chamar `test.fail` só depois de os dados aparecerem, junto da asserção que falha, para uma espera falhada não passar pela falha conhecida. Um pedido ou erro que aconteça depois da última asserção pode escapar, porque o teste pode terminar antes. Com `retries`, um problema intermitente num `test.fail` pode não ser assinalado se não se repetir na segunda tentativa.

## Casos raros

`casos-raros/resilience.logic.spec.ts` cobre o fim do serviço, a falta de rede, a página de erro e a preferência por menos movimento:

- **Falta de rede**: o service worker está bloqueado por defeito; ativar com `test.use({ serviceWorkers: "allow" })`. `context.setOffline(true)` não afeta os pedidos respondidos pelos mocks, por isso o `/api/**` também tem de ser cortado com `page.route`.
- **Outra hora do dia**: chamar `page.clock.setFixedTime(...)` antes do `goto`.

## Comandos

```sh
pnpm build                                     # os testes usam o build de produção
pnpm test:e2e                                  # todos os projetos
pnpm test:e2e --project=logic                  # um projeto
pnpm test:e2e tests/e2e/network                # uma rota
E2E_SUITE=functional pnpm test:e2e             # sem fluidez e com a matriz reduzida, como num PR
E2E_SUITE=functional-all-devices pnpm test:e2e # sem fluidez e com a matriz completa, como no run noturno
pnpm test:e2e -g "abre a estação mais próxima" --repeat-each=3 --retries=0  # repetir um teste
E2E_SUITE=perf pnpm test:e2e                   # só a fluidez, com 1 worker, como no job de fluidez do CI
```

Sem `E2E_SUITE`, corre a matriz completa, incluindo a fluidez.

## Capturas de referência

Para manter poucas capturas, só os testes com a tag `@captura` (`SCREENSHOT_TAG` em `helpers/visual.ts`) comparam imagens, e só nos projetos `desktop` e `mobile`, no tema claro. As verificações de layout ficam em testes separados, sem a tag, para correrem em todos os dispositivos. O tema escuro é coberto pelo `pnpm check:contrast` e pelo teste de troca de tema.

As capturas ficam em `__screenshots__/<ficheiro>/<projeto>/` ao lado de cada spec. A renderização de fontes muda entre sistemas operativos, por isso as capturas de referência são geradas em Linux, na imagem oficial do Playwright, e nunca no macOS.

Para as gerar ou atualizar depois de uma alteração visual intencional:

1. Fazer push da branch.
2. Em GitHub → Actions → **Testes e2e** → **Run workflow**, escolher a branch e marcar **update-snapshots**.
3. O job corre `pnpm test:e2e:update` na imagem do Playwright e faz commit das capturas na branch.
4. Os commits feitos pelo GitHub Actions não iniciam outros workflows: voltar a correr o check **Testes e2e** do PR (ou fazer um novo push) para validar com as capturas novas.

Rever sempre as capturas alteradas no diff do PR antes de aprovar.

## CI

O workflow `.github/workflows/e2e.yml` corre em cada PR (exceto drafts) e na `main`, dentro da imagem do Playwright, com os jobs em paralelo, cada um no seu runner:

| Job | `E2E_SUITE` | Projetos | Workers | Bloqueia o PR |
| --- | --- | --- | --- | --- |
| Playwright (lógica, desktop e Android, mobile 1/2, mobile 2/2, Safari e mobile pequeno, iPad) | `functional` | interação (matriz reduzida), lógica e aspeto | 4 em cada parte | Sim |
| Fluidez (não bloqueante) | `perf` | `perf-desktop`, `perf-mobile` | 1 | Não, enquanto os limites são calibrados |

A fluidez corre sozinha para as medições não competirem por CPU com outros testes. As medições de cada run aparecem no resumo do job e no artefacto `playwright-report-fluidez`. Os testes que bloqueiam o PR estão divididos em partes, na matriz do job `e2e`. Um projeto novo em `playwright.config.ts` tem de ser acrescentado a uma parte; o `pnpm test:e2e-scripts` falha se algum teste ficar de fora. Quando uma parte falha, o relatório HTML e os traces ficam no artefacto `playwright-report-<parte>`. A versão da imagem é lida de `@playwright/test` em `apps/web/package.json`, que tem de ser uma versão exata.

### Run noturno

O workflow `.github/workflows/e2e-noturno.yml` (**Testes e2e (noturno)**) corre todas as noites às 03:23 UTC, com `E2E_SUITE=functional-all-devices`: a matriz completa, sem fluidez. Cada teste corre 3 vezes e sem retries, para detetar instabilidade. Quando falha, o relatório e os traces ficam no artefacto `playwright-report-noturno` durante 14 dias.

Também se corre à mão em GitHub → Actions → **Testes e2e (noturno)** → **Run workflow**. O schedule e o botão só existem com o ficheiro na `main`, e o schedule corre sempre sobre a `main`. Em repositórios públicos, o GitHub desativa os schedules ao fim de 60 dias sem atividade.

## Falhas conhecidas

Alguns testes estão marcados com `test.fail` porque a interface ainda tem problemas conhecidos. Quando forem corrigidos, o teste passa e o Playwright falha para lembrar de remover o `test.fail`:

- Sem rede, uma página nunca visitada mostra "Qual rede?" ou a página de erro (`casos-raros/resilience.logic.spec.ts`, #148): nada diz que falta a ligação.
- Alvos de toque abaixo do mínimo (`network/home.visual.spec.ts`, #106): não cumprem `.agents/policies/responsive-ui.md` nem o critério 2.5.8 da WCAG 2.2 (44 px em ecrãs táteis, 24 px em desktop).
- "+ Adicionar estação atual" nunca fica visível (`network/favorites.logic.spec.ts`, #136): na página da estação o painel de favoritos está escondido e no início não há estação escolhida.
- Aviso de favoritos por guardar invisível na página da estação (`network/favorites.logic.spec.ts`, #137): o aviso só existe no painel de favoritos, escondido nessa página.
- Posição indisponível mostra "Permite a localização" (`network/station-search.interaction.spec.ts`, #138): qualquer erro de localização pede a permissão, mesmo quando já foi dada.
- Violações encontradas pelo axe (`acessibilidade/axe.logic.spec.ts`): o mapa esconde as estações e os comboios dos leitores de ecrã (#140), as linhas da estação podem não ser lidas (#141) e o link para mudar de rede não responde ao texto visível no controlo por voz (#142).
- Teclado (`acessibilidade/keyboard.logic.spec.ts`): o Escape não fecha o pop-up de guardar (#143), o foco perde-se ao fechar o pop-up e os detalhes do mapa (#144) e as setas não mudam de separador (#145).

## Dados de teste

As respostas fixas estão em `fixtures/data/` e os pedidos externos (Google Maps, mosaicos do OpenStreetMap) são bloqueados. As imagens externas (mosaicos do mapa) recebem um PNG transparente e os restantes pedidos externos são cancelados, por isso o iframe da localização e o fundo do mapa aparecem vazios nas capturas.

`fixtures/mock-data.test.ts` (Vitest) compara os ficheiros de `fixtures/data/` e as respostas construídas em `fixtures/` com os mappers e parsers da aplicação, para um mock desatualizado falhar sem browser. Corre com o `pnpm test` ou sozinho:

```sh
pnpm --filter @metrolivetime/web exec vitest run tests/e2e
```

Um JSON novo em `fixtures/data/` precisa de uma entrada em `CONTRACT_CHECKS`, com o caminho relativo a `data/` e a validação do seu contrato; sem ela, o teste falha. Os estados de erro e os cenários construídos em código têm um teste próprio no mesmo ficheiro.

A validação não garante que o fornecedor mantém o formato: o estado das linhas e os tempos de espera chegam do Metro sem transformação, e os campos que a aplicação não lê não são verificados.
