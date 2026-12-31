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

`page.goto` e `page.reload` esperam pelo `load` (ou pelo `waitUntil` pedido) e depois pela hidratação: o React já ligou o `<body>` e todos os `a[href]`, `button`, `input`, `select` e `textarea` da página, e já não existe o ecrã de espera (`.page-loading`). Não esperam pelos dados pedidos pelo cliente nem por componentes carregados depois (por exemplo, o mapa 3D ou o diagrama que o substitui). Um teste que dependa deles tem de os esperar com uma asserção que repete (`toContainText`, `toHaveCount`, ...), sobretudo antes de medir o layout ou de comparar capturas.

A rede parada (`networkidle`) só se usa em dois casos:

- na fluidez, através de `openPageWhenIdle` (`helpers/perf.ts`), para não medir durante o carregamento;
- para provar que um pedido não acontece (por exemplo, o Porto não pede tempos reais).

Para testar o que muda com o tempo, como a atualização a cada 10 ou 30 segundos, chamar `page.clock.install({ time: SERVICE_HOURS_INSTANT })` antes do `goto` e avançar com `page.clock.runFor(...)`, como em `network/live-refresh.logic.spec.ts`. Nunca esperar em tempo real. No mapa 3D, usar `page.clock.fastForward`: o `runFor` desenharia todos os fotogramas desse tempo.

## Acessibilidade

Os testes de `acessibilidade/` cobrem várias rotas e correm só em `logic`:

- `axe.logic.spec.ts` procura violações das regras WCAG A e AA em cada ecrã de `APP_SCREENS`, em desktop com o tema claro e em mobile com o tema escuro. Um ecrã novo tem de ser acrescentado a essa lista.
- `keyboard.logic.spec.ts` verifica a ordem do Tab, o foco visível e os fluxos feitos só com o teclado.

O axe não consegue medir o contraste do texto sobre vidro ou gradientes: para isso existe o `pnpm check:contrast`. Também não substitui um teste com um leitor de ecrã.

Uma violação conhecida entra em `KNOWN_VIOLATIONS`, com a regra e o elemento; o resto do ecrã continua a ser verificado.

## Notificações Web Push

Os browsers dos testes não têm serviço Push. `helpers/web-push.ts` simula a permissão, o service worker e a subscrição, que se mantém entre carregamentos, e fornece uma chave VAPID de teste ao código do cliente. Essa chave só é usada quando o build não define `NEXT_PUBLIC_WEB_PUSH_VAPID_PUBLIC_KEY`, como no CI. Com a variável vazia no `.env.local` (como em `.env.example`), o valor vazio fica no build e os testes de reativação falham: retirar a linha ou dar-lhe uma chave válida antes do `pnpm build`.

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

A fluidez corre sozinha para as medições não competirem por CPU com outros testes. As medições de cada run aparecem no resumo do job e no artefacto `playwright-report-fluidez`. Os testes que bloqueiam o PR estão divididos em partes, na matriz do job `e2e`. Um projeto novo em `playwright.config.ts` tem de ser acrescentado a uma parte; o `pnpm test:e2e-scripts` falha se algum teste ficar de fora. O relatório HTML de cada parte fica no artefacto `playwright-report-<parte>`, mesmo com o job verde, para se poder ver um teste que só passou na segunda tentativa. A versão da imagem é lida de `@playwright/test` em `apps/web/package.json`, que tem de ser uma versão exata.

Nos PRs, o trace só é gravado na segunda tentativa de um teste que falhou, porque gravar todos os testes atrasa a suite. Da primeira tentativa fica a captura do ecrã. O run noturno, sem retries, e a fluidez continuam a guardar o trace de cada falha.

### Run noturno

O workflow `.github/workflows/e2e-noturno.yml` (**Testes e2e (noturno)**) corre todas as noites às 03:23 UTC, com `E2E_SUITE=functional-all-devices`: a matriz completa, sem fluidez. Cada teste corre 3 vezes e sem retries, para detetar instabilidade. Os testes são divididos por quatro runners (`--shard`). Quando uma parte falha, o relatório e os traces ficam no artefacto `playwright-report-noturno-<parte>` durante 14 dias.

Também se corre à mão em GitHub → Actions → **Testes e2e (noturno)** → **Run workflow**. O schedule e o botão só existem com o ficheiro na `main`, e o schedule corre sempre sobre a `main`. Em repositórios públicos, o GitHub desativa os schedules ao fim de 60 dias sem atividade.

## Falhas conhecidas

Um teste é marcado com `test.fail` quando a interface tem um problema conhecido, e fica nesta lista com o issue. Quando for corrigido, o teste passa e o Playwright falha para lembrar de remover o `test.fail`:

De momento não há falhas conhecidas.

### Planeador em manutenção

Enquanto o planeador está em manutenção, `/viagem` mostra o guia para ligar um assistente de IA (`viagem/assistant-guide.*.spec.ts`) e os testes que precisam do planeador são ignorados com `PLANNER_MAINTENANCE_REASON` (`helpers/journey.ts`). Ao repor o planeador, reverter a alteração que o pôs em manutenção: remove os `test.skip`, substitui os testes do guia e repõe o ecrã "viagem com transbordo" em `acessibilidade/axe.logic.spec.ts`.

## Dados de teste

As respostas fixas estão em `fixtures/data/` e os pedidos externos (Google Maps, mosaicos do OpenStreetMap) são bloqueados. O mapa 3D recebe um estilo mínimo local em vez do OpenFreeMap, com mosaicos vazios; os projetos Chromium ativam o WebGL por software, para correr sem GPU. As imagens externas (mosaicos do mapa) recebem um PNG transparente e os restantes pedidos externos são cancelados, por isso o iframe da localização e o fundo do mapa aparecem vazios nas capturas. No mapa 3D, `helpers/map.ts` espera que as linhas e os comboios estejam carregados no WebGL (`openMap3D`) e força o diagrama alternativo (`openDiagram`).

`fixtures/mock-data.test.ts` (Vitest) compara os ficheiros de `fixtures/data/` e as respostas construídas em `fixtures/` com os mappers e parsers da aplicação, para um mock desatualizado falhar sem browser. Corre com o `pnpm test` ou sozinho:

```sh
pnpm --filter @metrolivetime/web exec vitest run tests/e2e
```

Um JSON novo em `fixtures/data/` precisa de uma entrada em `CONTRACT_CHECKS`, com o caminho relativo a `data/` e a validação do seu contrato; sem ela, o teste falha. Os estados de erro e os cenários construídos em código têm um teste próprio no mesmo ficheiro.

A validação não garante que o fornecedor mantém o formato: os tempos de espera e o estado das linhas da fonte principal chegam sem transformação (o da fonte alternativa é filtrado por `mapAlternativeLineStatus`), e os campos que a aplicação não lê não são verificados.
