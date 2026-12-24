# Política de interface responsiva (desktop e mobile)

O MetroLiveTime é usado sobretudo no telemóvel, em movimento, mas também em desktop. Qualquer alteração visível na interface tem de ficar correta nos dois contextos. Esta política aplica-se a quem implementa e a quem revê alterações em `apps/web/src/app/` (componentes, páginas e CSS).

## Quando se aplica

- Alterações a componentes React, páginas, layouts ou ficheiros `.css`.
- Alterações de texto ou dados que mudem o tamanho do conteúdo (nomes de estações longos, mensagens de erro, listas).
- Não se aplica a alterações exclusivamente de servidor, Route Handlers, Supabase, testes ou documentação.

## Viewports de referência

Validar sempre, no mínimo, os tamanhos marcados como obrigatórios.

| Contexto | Largura × altura (CSS px) | Exemplo | Obrigatório |
| --- | --- | --- | --- |
| Mobile pequeno | 320 × 568 | iPhone SE (1.ª geração) | Sim |
| Mobile | 390 × 844 | iPhone 13/14/15 | Sim |
| Mobile grande | 430 × 932 | iPhone Pro Max | Não |
| Tablet | 768 × 1024 | iPad (vertical) | Não |
| Desktop | 1280 × 800 | Portátil | Sim |
| Desktop largo | 1440 × 900 | Monitor | Não |

A largura mínima suportada é **320 px**. Abaixo disso não é exigido layout perfeito, mas o conteúdo continua acessível.

## Breakpoints

O CSS do projeto é escrito desktop-first com `max-width`. Usar estes breakpoints e não criar valores novos sem justificação:

| Breakpoint | Uso |
| --- | --- |
| `@media (max-width: 860px)` | Layouts de várias colunas passam a uma coluna; tablet |
| `@media (max-width: 760px)` | Mobile: navegação, espaçamentos e tipografia compactos |
| `@media (max-width: 520px)` | Mobile pequeno: ajustes finos de densidade e quebras de linha |
| `@media (min-width: 960px)` | Melhorias exclusivas de desktop largo |

Existem breakpoints antigos (`980px`, `820px`, `640px`, `620px`, `480px`). Não os replicar em código novo e não os migrar fora do âmbito da tarefa.

## Regras

- Sem scroll horizontal da página em nenhum viewport obrigatório. Tabelas ou conteúdos largos fazem scroll dentro do próprio contentor.
- Alvos de toque (botões, links, controlos) com pelo menos **44 × 44 px** em mobile e espaçamento suficiente entre eles.
- Texto de leitura com pelo menos **16 px** em mobile; inputs com `font-size` ≥ 16 px para evitar zoom automático no iOS.
- Nomes longos de estações e linhas quebram linha ou usam reticências de forma intencional; nunca sobrepõem outros elementos.
- Não depender de `hover` para mostrar informação ou ações; em mobile tem de existir alternativa por toque.
- Respeitar as safe areas (`env(safe-area-inset-*)`) em elementos fixos no topo ou no fundo do ecrã.
- Num iPhone, as barras do Safari reduzem a altura útil (por exemplo, 390 × 664 em vez de 390 × 844). Verificar também essa altura quando houver elementos fixos ou controlos sobrepostos.
- Menus, diálogos e controlos flutuantes seguem as regras de vidro de `.agents/policies/design-system.md`; se dois deles se puderem sobrepor num ecrã baixo, só um fica de vidro.
- Usar unidades relativas (`rem`, `%`, `fr`, `min()`, `clamp()`) em vez de larguras fixas em px para contentores principais; preferir `dvh` a `vh` em alturas de ecrã inteiro.
- Imagens, mapas e SVG escalam com o contentor (`max-width: 100%`) e mantêm a proporção.
- Manter os temas claro e escuro corretos em ambos os contextos.
- Respeitar `prefers-reduced-motion` em animações novas.
- Não esconder funcionalidades num dos contextos sem pedido explícito: o que existe em desktop tem de estar disponível em mobile e vice-versa.

## Validação

Antes de considerar uma alteração de interface concluída:

1. Abrir as páginas afetadas com `pnpm dev` e verificar cada viewport obrigatório (DevTools em modo dispositivo ou ferramenta de preview do agente).
2. Confirmar: sem scroll horizontal, sem sobreposição ou corte de texto, alvos de toque utilizáveis, navegação acessível.
3. Verificar as redes afetadas (Lisboa e Porto), porque os nomes e o número de linhas diferem.
4. Reportar na resposta final e no PR os viewports verificados. Se não foi possível abrir a aplicação, indicá-lo explicitamente como validação não executada; nunca afirmar que a interface está correta em mobile ou desktop sem a ter visto.

## Revisão

O revisor confirma que a alteração respeita os breakpoints e regras acima. São findings, por exemplo:

- `P1`: conteúdo ou ação inacessível num dos contextos, ou scroll horizontal da página num viewport obrigatório.
- `P2`: breakpoint novo sem justificação, largura fixa que parte em 320 px, alvo de toque abaixo de 44 px ou validação responsiva não reportada.
