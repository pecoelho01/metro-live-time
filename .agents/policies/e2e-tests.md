# Política de testes e2e

Os testes e2e (Playwright, em `apps/web/tests/e2e/`) descrevem o que o utilizador vê e faz em cada rota. Só têm valor se acompanharem a aplicação: um teste desatualizado falha sem motivo ou, pior, passa sem testar nada. Esta política aplica-se a quem implementa e a quem revê alterações em `apps/web/src/app/`. A organização, os comandos e as capturas de referência estão em `apps/web/tests/e2e/README.md`.

## Quando se aplica

- Alterações a páginas, layouts, componentes, hooks de cliente ou CSS em `apps/web/src/app/`.
- Rotas novas, removidas ou renomeadas.
- Alterações ao formato das respostas de `/api/*` usadas pelo cliente.
- Não se aplica a alterações exclusivamente de servidor sem efeito no cliente, de Supabase, de documentação ou de scripts.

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

- Correr `pnpm build` e `pnpm test:e2e` antes de abrir o PR. Localmente, os testes visuais falham por diferenças de renderização do sistema operativo; os restantes projetos têm de passar.
- Reportar no PR, na tabela de validação, o resultado de `pnpm test:e2e` e os testes acrescentados ou alterados.
- Em cada PR e push na `main`, o CI (`.github/workflows/e2e.yml`) corre a interação completa em `desktop` e `mobile` e só os testes `@todos-dispositivos` em `desktop-safari`, `mobile-android` e `ipad`; a lógica, o aspeto e a fluidez não são reduzidos. A matriz completa corre todas as noites (`.github/workflows/e2e-noturno.yml`). Um PR com o job **Playwright (desktop, mobile e iPad)** a falhar não é integrado.

## Revisão

Quem revê confirma que:

- cada alteração de comportamento visível tem os testes e2e correspondentes atualizados;
- os testes de interação novos estão bem classificados (com ou sem `@todos-dispositivos`);
- não foram removidas asserções nem acrescentados `test.skip` ou `test.fail` sem motivo e sem issue;
- as capturas alteradas correspondem a uma alteração visual intencional;
- os dados de teste continuam a refletir o formato real das APIs.
