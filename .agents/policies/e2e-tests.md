# Política de testes e2e

Os testes e2e (Playwright, em `apps/web/tests/e2e/`) descrevem o que o utilizador vê e faz em cada rota. Só têm valor se acompanharem a aplicação: um teste desatualizado falha sem motivo ou, pior, passa sem testar nada. Esta política aplica-se a quem implementa e a quem revê qualquer alteração que possa mudar o que o utilizador vê ou faz. A organização, os comandos e as capturas de referência estão em `apps/web/tests/e2e/README.md`.

## Quando se aplica

- Alterações a páginas, layouts, componentes, hooks de cliente ou CSS em `apps/web/src/app/`.
- Rotas novas, removidas ou renomeadas.
- Alterações ao formato das respostas de `/api/*` usadas pelo cliente.
- Alterações a `apps/web/public/`, `apps/web/next.config.ts`, às dependências da app, ao Playwright ou aos próprios testes e2e.
- Não se aplica a alterações exclusivamente de servidor sem efeito no cliente, de Supabase, de documentação ou de scripts sem relação com os e2e. Em caso de dúvida, aplica-se. O CI não corre os workflows **Correção** e **Testes e2e** quando a alteração só toca em ficheiros `.md`.

## Como acompanhar uma alteração

1. **Antes de implementar:** identificar em `Impacto das alterações` os testes afetados e indicá-los ao utilizador ou no plano. Procurar também em `apps/web/tests/e2e/` os textos, nomes acessíveis, classes CSS, endereços e chaves de armazenamento que vão mudar.
2. **Durante:** atualizar os testes juntamente com o código, seguindo as `Regras`.
3. **No fim:** fazer a `Verificação final`, que é uma leitura do código de todos os e2e em comparação com o projeto.

Se um teste falhar, decidir primeiro quem está errado. Se o novo comportamento foi pedido, atualiza-se o teste; se não foi, é uma regressão e corrige-se o código. Quando não for claro, perguntar ao utilizador.

## Impacto das alterações

Ponto de partida para encontrar os testes afetados; os caminhos são relativos a `apps/web/tests/e2e/`. A tabela não substitui a pesquisa nos testes nem a verificação final.

| O que muda | O que verificar nos e2e |
| --- | --- |
| Página ou componente de uma rota | A pasta da rota e os ecrãs dessa rota em `acessibilidade/` |
| Texto, nome acessível, papel ARIA ou classe CSS | Os seletores nos specs e em `helpers/`; um `toHaveCount(0)` ou `toBeHidden` com o nome antigo passa sem testar nada |
| Rota nova, removida ou renomeada | A pasta da rota, `navigation/`, `helpers/navigation.ts`, `APP_SCREENS` e `pnpm check:e2e-routes` |
| Navegação, layout comum, `loading.tsx`, `error.tsx` ou `not-found.tsx` | `navigation/`, `static/`, `acessibilidade/keyboard.logic.spec.ts` e `casos-raros/` |
| CSS partilhado, tokens, tema ou vidro | `*.visual.spec.ts` de todas as rotas, as capturas, `definicoes/`, `helpers/glass.ts`, `acessibilidade/axe.logic.spec.ts`, a fluidez e `pnpm check:contrast` |
| Animações | `casos-raros/` (menos movimento) e a fluidez |
| Diálogos, separadores, foco ou teclado | `acessibilidade/keyboard.logic.spec.ts` e os testes de interação da rota |
| Resposta ou endpoint de `/api/*` | `fixtures/data/`, `fixtures/api-mocks.ts`, `fixtures/mock-data.test.ts` e os `*.logic.spec.ts` que usam esses dados |
| Atualização automática, intervalos de tempo ou pedidos de tempos partilhados entre páginas | `network/live-refresh.logic.spec.ts` |
| Horários, estimativas ou partidas | `network/departures.logic.spec.ts`, `estacoes/`, `viagem/`, `mapa/` e `casos-raros/` (fim do serviço) |
| Configuração ou dados das redes (`apps/web/src/app/lib/metro/`) | Lisboa e Porto em todas as rotas que usam esses dados |
| Favoritos, preferências ou chaves do armazenamento | `fixtures/storage.ts`, `network/favorites.*.spec.ts` e `definicoes/` |
| Notificações Web Push (ativação, perda da subscrição ou da permissão) | `helpers/web-push.ts`, `network/push-loss-notice.*.spec.ts`, `definicoes/` e os alertas em `linhas/` |
| Service worker (incluindo o clique nas notificações) ou cache no browser | `network/service-worker.logic.spec.ts` e `casos-raros/` (sem rede) |
| Imagem de partilha (`og.jpg`) ou o seu redirecionamento | `static/share-image.logic.spec.ts` |
| Ícone do ecrã principal do iOS (`apple-touch-icon.png`) | `static/apple-touch-icon.logic.spec.ts` |
| Outros redirecionamentos em `next.config.ts` ou manifest | Ainda não têm testes e2e: acrescentar um para o comportamento alterado |
| Componentes do mapa ou listas longas | `mapa/`, `helpers/map.ts` e a fluidez |
| Next.js, React, Playwright ou outra dependência da app | Todos os testes, a hidratação e os prefetches em `fixtures/test.ts` e, com uma versão nova do Playwright, as capturas |
| Correção de um bug com issue | O `test.fail` ou a entrada em `KNOWN_VIOLATIONS`, e a linha em `Falhas conhecidas` do README |

Um tipo de alteração que não esteja na tabela é acrescentado no mesmo PR.

## Regras

- **Mesmo PR.** Os testes e2e afetados são atualizados no mesmo PR que muda o comportamento, e não num PR posterior.
- **Rotas novas.** Cada rota nova tem uma pasta em `apps/web/tests/e2e/` com, pelo menos, um `*.interaction.spec.ts` e um `*.visual.spec.ts`. Fluxos de dados ou estados de erro vão para `*.logic.spec.ts`. O CI corre `pnpm check:e2e-routes` e falha quando uma rota não é visitada por nenhum teste.
- **Acessibilidade.** Um ecrã novo é acrescentado a `APP_SCREENS` em `apps/web/tests/e2e/acessibilidade/axe.logic.spec.ts`. Uma violação nova corrige-se; `KNOWN_VIOLATIONS` segue as regras das falhas conhecidas.
- **Rotas removidas ou renomeadas.** Remover ou atualizar os testes, as capturas e os dados de teste correspondentes. Não deixar testes de funcionalidades que já não existem.
- **Comportamento alterado.** Atualizar as asserções para o novo comportamento esperado, incluindo os casos de erro. Não enfraquecer um teste (remover asserções, trocar por `toBeAttached`, aumentar timeouts) só para o fazer passar.
- **Contratos de API.** Quando muda o formato de uma resposta, atualizar os ficheiros em `apps/web/tests/e2e/fixtures/data/` para o formato real, no mesmo PR, e a validação correspondente em `apps/web/tests/e2e/fixtures/mock-data.test.ts`.
- **Endpoints novos.** Um endpoint novo usado pelo cliente implica um mock em `apps/web/tests/e2e/fixtures/api-mocks.ts`; um pedido `/api/*` sem mock faz o teste falhar. A resposta do mock é validada em `apps/web/tests/e2e/fixtures/mock-data.test.ts`.
- **Erros de JavaScript.** `allowedPageError` só para erros provocados pelo próprio teste, no menor `describe` possível e com um comentário que indique o motivo.
- **Esperar pelos dados.** `goto` e `reload` só garantem a hidratação. Antes de medir o layout ou capturar, esperar pelos dados com uma asserção.
- **`networkidle`.** Só na fluidez (`openPageWhenIdle`) e para provar que um pedido não acontece.
- **Capturas de ecrã.** Só os cenários principais de cada rota comparam imagens, com a tag `@captura` e no tema claro. Não juntar capturas e verificações de layout no mesmo teste: as verificações de layout têm de correr em todos os dispositivos.
- **Alterações visuais intencionais.** Gerar de novo as capturas de referência pelo workflow **Testes e2e** com `update-snapshots` e rever o diff das imagens no PR. Nunca gerar capturas de referência no macOS.
- **Lisboa e Porto.** Quando a alteração toca numa funcionalidade das duas redes, cobrir o modo `live` (Lisboa) e o modo `estimated` (Porto), como descrito em `.agents/domain/metro-networks.md`.
- **Dispositivos.** Em PR e push na `main`, `desktop-safari`, `mobile-android` e `ipad` correm só os testes de interação com a tag `@todos-dispositivos`. Marcar só fluxos críticos cujo comportamento dependa do motor, do toque, do layout, do teclado, da geolocalização ou do armazenamento, e indicar o motivo no PR. Não retirar a tag para fazer um PR passar.
- **Run noturno.** Uma falha do run noturno é investigada. Um teste instável corrige-se; não se resolve com mais retries.
- **Seletores.** Preferir papéis e nomes acessíveis (`getByRole`, `getByLabel`). Usar classes CSS apenas quando não houver nome acessível, e mantê-las nos helpers quando forem partilhadas.

## Falhas conhecidas e testes ignorados

- `test.fail` só para bugs reais ainda por corrigir, com um comentário que explique o problema e indique a issue (`#123`).
- Quando o bug é corrigido, o teste passa a passar e o Playwright falha: remover o `test.fail` no PR da correção.
- `test.skip` só quando o teste não faz sentido num contexto (por exemplo, um elemento que o CSS esconde de propósito em mobile), sempre com o motivo.
- Não usar `test.only`; o CI falha com `forbidOnly`.

## Limites de fluidez

Os limites dos `*.perf.spec.ts` só são alterados com justificação no PR (valores medidos antes e depois). Uma regressão de fluidez corrige-se no código, não no limite.

No CI, a fluidez corre num job próprio, com 1 worker, e ainda não bloqueia o PR enquanto os limites são calibrados com os valores do runner (resumo do job **Fluidez**). Mesmo sem bloquear, um valor muito abaixo do habitual num PR tem de ser investigado e explicado.

## Validação

### Verificação final

Obrigatória no fim de cada alteração a que esta política se aplica, seja qual for o tamanho da tarefa. É uma leitura do código, sem correr os testes: ler os e2e no conjunto, e não só os que foram alterados, e confirmar que batem certo com o projeto:

- cada comportamento novo ou alterado tem uma asserção que falharia sem a alteração;
- os textos, nomes acessíveis, classes CSS, endereços e chaves de armazenamento usados nos testes existem no código atual;
- não ficaram testes, seletores, mocks ou capturas de algo que já não existe;
- os mocks têm o formato atual das respostas;
- cada `test.fail` e cada entrada em `KNOWN_VIOLATIONS` corresponde a um bug que o código ainda tem e a uma issue aberta;
- o README dos e2e e a tabela `Impacto das alterações` continuam corretos.

Corrigir o que não bater certo. Na resposta final, indicar os testes alterados, o que foi confirmado e que os testes não foram executados, se for o caso.

### Execução

- Não correr a suite completa localmente por defeito: o CI corre-a em cada PR. Correr só a pedido do utilizador.
- Um teste novo ou alterado é executado sozinho, para confirmar que funciona (por exemplo, `pnpm test:e2e tests/e2e/mapa --project=logic`, depois de `pnpm build`). Se não for executado, dizê-lo.
- Localmente, as capturas falham por diferenças de renderização do sistema operativo; são validadas no CI.

### No PR

- Reportar na tabela de validação a verificação final e os testes acrescentados ou alterados, e só os testes que foram realmente executados. Quando nenhum teste mudar, explicar porquê.
- Em cada PR e push na `main`, o CI (`.github/workflows/e2e.yml`) corre a interação completa em `desktop` e `mobile` e só os testes `@todos-dispositivos` em `desktop-safari`, `mobile-android` e `ipad`; a lógica, o aspeto e a fluidez não são reduzidos. A matriz completa corre todas as noites (`.github/workflows/e2e-noturno.yml`). Um PR com um job **Playwright (…)** a falhar não é integrado.

## Revisão

Quem revê confirma que:

- cada alteração de comportamento visível tem os testes e2e correspondentes atualizados, segundo `Impacto das alterações`;
- a `Verificação final` foi feita e o resultado foi reportado;
- os testes de interação novos estão bem classificados (com ou sem `@todos-dispositivos`);
- não foram removidas asserções nem acrescentados `test.skip` ou `test.fail` sem motivo e sem issue;
- as capturas alteradas correspondem a uma alteração visual intencional;
- os dados de teste continuam a refletir o formato real das APIs.
