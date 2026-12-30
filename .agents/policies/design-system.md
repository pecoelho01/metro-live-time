# Política de design (liquid glass)

A interface do MetroLiveTime tem duas camadas. O vidro translúcido ("liquid glass": translucidez e desfoque) existe **só na camada flutuante**: navegação, controlos do mapa, menus e diálogos. O conteúdo (painéis, cartões, campos, cabeçalho mobile) usa superfícies **opacas**, sobre uma grelha com brilhos nas cores das linhas. O estilo só se mantém coerente se todas as alterações usarem as mesmas peças. Esta política aplica-se a quem implementa e a quem revê alterações visuais em `apps/web/src/app/` e complementa `.agents/policies/responsive-ui.md`.

## Quando se aplica

- Alterações a ficheiros `.css`, a classes usadas para estilo ou a componentes com impacto visual.
- Novos componentes, páginas ou estados (erro, vazio, carregamento).
- Não se aplica a alterações exclusivamente de servidor, Route Handlers, Supabase, testes ou documentação.

## Onde vive o estilo

| Ficheiro | Conteúdo |
| --- | --- |
| `apps/web/src/app/styles/foundation.css` | Tokens base (cores, tipografia) e elementos HTML |
| `apps/web/src/app/styles/layout.css` | Estrutura, navegação e componentes partilhados |
| `apps/web/src/app/styles/glass.css` | Camada `glass`: tokens, vidro dos controlos, superfícies do conteúdo, brilhos, foco e preferências de acessibilidade |
| `apps/web/src/app/styles/layers.css` | Ordem da cascata: `foundation, components, features, responsive, refinements, glass` |
| CSS de cada página | Layout específico da página |

- Mudanças visuais transversais (superfícies, raios, sombras, controlos) vão para a camada `glass`. Esta camada é a última da cascata, por isso não é preciso aumentar a especificidade nem usar `!important`.
- Layout específico de uma página continua no CSS dessa página.
- Não usar `!important` em código novo.

## Superfícies

Antes de criar um fundo, contorno ou sombra, escolher a superfície correspondente. Não inventar fundos novos.

### Camada flutuante (vidro)

| Uso | Fundo | Raio | Desfoque |
| --- | --- | --- | --- |
| Barra de navegação desktop (`.main-menu`) | `--glass-bg` | `--glass-radius-bar` (22 px) | `--glass-filter` (e refração em Chromium) |
| Tab bar mobile (`.main-menu`) | `--glass-bg` | Cápsula (`999px`) | `--glass-filter` (e refração em Chromium) |
| Filtros do mapa (`.network-map__filters`) | `--glass-bg` | `--glass-radius-bar` | `--glass-filter` |
| Zoom do mapa (`.network-map__zoom`) | `--glass-bg` | Cápsula (`999px`) | `--glass-filter` |
| Diálogos de favoritos (guardar estação e editar grupo), sugestões de destino, resumo e detalhes no mapa | `--glass-bg-thick` | `--glass-radius-card` (18 px) | `--glass-filter` |

Todas levam `--glass-border`, `--glass-highlight` e `--glass-shadow`.

### Conteúdo (opaco)

| Uso | Fundo | Contorno | Raio |
| --- | --- | --- | --- |
| Painel principal (`.results`, picker) | `--content-bg` | `--content-border` | `--glass-radius-panel` (24 px; 18 px em mobile) |
| Cabeçalho mobile | `--content-bg` | `--content-border` | `--glass-radius-bar` |
| Cartão dentro de um painel | `--content-bg-soft` | `--content-border` | `--glass-radius-card` |
| Campo de formulário | `--content-bg-soft` + `--content-input-shadow` | `--content-border` | `--radius` (14 px) |
| Botão secundário e ícone | `--content-bg` | `--content-border` | Cápsula |
| Controlo segmentado (separadores da estação e dos assistentes, escolha do tema) | `--content-bg-soft` + `--content-input-shadow` | `--content-border` | Cápsula |
| Ação principal e estado ativo | `--glass-active-bg` (sólido) + `--glass-active-shadow` | `--glass-active-border` | Cápsula |
| Estado e atribuição do mapa | `--chrome` | `--line` | `--radius` |
| Avisos (`.notice`) | `--notice-bg` | `--notice-border` | `--radius` |

### Regras

- `backdrop-filter` só nos elementos da tabela da camada flutuante. Um controlo novo por cima de conteúdo entra nessa tabela; um painel ou cartão nunca.
- **Nunca vidro sobre vidro.** Dentro de uma superfície de vidro, os botões são transparentes (navegação e controlos do mapa) ou opacos com `--content-bg` (diálogos). Controlos agrupados partilham uma única cápsula. Vale também para superfícies irmãs: o resumo, o zoom e os detalhes do mapa não se sobrepõem (num ecrã baixo, os detalhes passam para uma coluna à direita e os controlos encostam-se a ela), e o conteúdo dentro do resumo é transparente ou opaco.
- **Raios concêntricos:** o raio interior é `calc(raio exterior - espaçamento)`, ou cápsula dentro de cápsula. Os contentores do mapa usam `--glass-padding` (4 px).
- **Só `--glass-ink` sobre vidro** (preto puro no tema claro, branco puro no escuro). As superfícies de vidro redefinem `--ink`, `--muted`, `--subtle` e `--live-ink` para `var(--glass-ink)`; uma superfície nova tem de entrar nessa regra. Pontos de estado mantêm a cor.
- Um elemento com `backdrop-filter` (ou `filter`, `transform`) passa a ser a referência dos descendentes `position: fixed`. Não o aplicar a um elemento que contenha diálogos ou menus fixos, e não o aplicar a nenhum antepassado de uma superfície de vidro (o desfoque deixaria de ver a página).
- Um estado ativo (`.active`) tem de redefinir o fundo com `--glass-active-bg`; caso contrário, a regra da superfície apaga-o.
- Transições só em cor de fundo, cor, contorno, opacidade e `transform` (160–200 ms, `ease-out`); nunca em `filter` ou `backdrop-filter`. Uma animação de entrada não pode deixar `transform` no fim.
- O item ativo da navegação é uma única cápsula (`.main-menu__indicator`) que desliza por cima dos ícones, com um toque ou ao arrastar, e leva uma cópia deles na cor ativa. Os `.menu-item` não mudam de fundo nem de cor. Exceção à duração das transições: durante o arrasto, a posição é escrita a cada fotograma, sem transição; num toque ou ao largar, a cápsula assenta com uma mola de 450 ms, só em `transform`. Com `prefers-reduced-motion`, não cresce, não estica nem anima.
- O foco por teclado é uma regra global (`outline` de 2 px em `--ink`). Não usar `outline` para outros efeitos; num contentor que corte o contorno, usar `outline-offset` negativo.
- `--surface` é opaco, porque também é usado em traços e preenchimentos de SVG no mapa.
- Não usar fontes da Apple (`SF Mono`, `SFMono-Regular`).
- O brilho de fundo (`body::before`) usa as cores da rede atual através de `data-network` no `<main>`. Uma rede nova tem de definir as suas `--glow-*` em `glass.css`.

### Preferências e suporte

- Sem `backdrop-filter` ou com `prefers-reduced-transparency: reduce`, o vidro fica opaco e sem filtro, seja qual for o nível escolhido (as Definições explicam-no à pessoa).
- Com `prefers-contrast: more`, fica também opaco, com contornos e texto secundário em `--ink`.
- A refração (`GlassRefraction.tsx`) só existe em Chromium e só na barra de navegação (no mapa prejudicaria o arrastamento). Fica desligada nos casos acima. Safari e Firefox mostram o desfoque normal.

### Cores dos grupos de favoritos

A pessoa escolhe a cor de cada grupo numa lista fechada (`favorite-group-appearance.ts`; os hex estão em `stations.css`). A cor pinta só o quadrado do ícone, com o ícone branco, e nunca o cartão nem o texto. Uma cor nova tem de dar pelo menos 4.5:1 com branco e distinguir-se das cores das linhas de Lisboa e do Porto.

## Cor do texto

| Token | Uso |
| --- | --- |
| `--ink` | Texto principal e títulos |
| `--muted` | Texto secundário e descrições |
| `--subtle` | Rótulos pequenos (eyebrows, legendas de dados) |
| `--live-ink` | Texto verde de estado ("ao vivo", "tempo real", tempos a chegar) |
| `--notice-ink` | Texto de aviso, incluindo tempos laranja ("em breve") em tamanho pequeno |

- `--ok`, `--warn`, `--blue`, `--yellow`, `--green`, `--red` e as cores `.porto-*` servem para pontos, barras, ícones e texto grande. Não usar em texto pequeno sem medir o contraste.
- Tempos próximos sobre um fundo com a cor da linha (favoritos): "em breve" usa `--notice-ink` e "agora" usa `color-mix(in srgb, var(--live-ink) 80%, var(--ink))`, porque `--live-ink` sozinho não chega a 4.5:1 no tema claro. Os dois têm ainda um sublinhado de 2 px (`dotted` e `solid`), para se distinguirem sem depender da cor.
- Não criar cinzentos novos: escolher entre `--ink`, `--muted` e `--subtle`.
- Uma cor fixa (hex) em CSS novo precisa de um comentário com o motivo. Preferir sempre um token com versão para os dois temas.

## Contraste

- Mínimo WCAG AA: **4.5:1** para texto normal e **3:1** para texto grande (≥ 24 px, ou ≥ 18.66 px em negrito).
- Um texto que encolhe num breakpoint pode deixar de ser "grande" e passar a precisar de 4.5:1. Exemplo real: os tempos de partida a 17 px em mobile.
- Texto em controlos desativados está isento.
- Sobre vidro, o pior caso com `--glass-ink` chega a 4.5:1 a partir de 46% de opacidade (claro, sobre preto) e 61% (escuro, sobre branco). `--muted`, `--subtle` e `--live-ink` precisariam de cerca de 93%, por isso não se usam sobre vidro.
- A opacidade do vidro é escolhida nas Definições (cartão "Aparência"). `--glass-level` vai de 0 a 1 (0.25 por omissão) e `--glass-opacity` e `--glass-opacity-thick` são calculadas entre o mínimo e 100%:
  - `--glass-opacity-min`: 48% no tema claro e 62% no escuro;
  - `--glass-opacity-thick-min`: 82% (menus e diálogos).
- Os mínimos não podem descer: com o nível 0, um mínimo abaixo de 46% (claro) ou 61% (escuro) deixa o texto sobre vidro abaixo de 4.5:1. O nível é guardado em `metro-glass-level` (0 a 100) e aplicado antes da pintura por `layout.tsx`; a omissão de `apps/web/src/app/lib/appearance.ts` e a de `glass.css` têm de coincidir.
- Abaixo do nível por omissão, o desfoque também diminui (de 20 px até 12 px; na barra com refração, de 10 px até 6 px), para se ver melhor o que está por trás. Não altera o pior caso de contraste.
- Estes valores foram afinados em conjunto e não se alteram isoladamente. Se algum mudar, medir de novo os dois temas:
  - `--glass-opacity-min`, `--glass-opacity-thick-min` e o valor por omissão de `--glass-level`;
  - `--glass-shadow` (a sombra escurece o texto junto à barra);
  - `--content-bg` e `--content-bg-soft`;
  - `--glow-strength` (intensidade dos brilhos);
  - `--subtle` (claro e escuro).

### Medir

Com o servidor de desenvolvimento ligado (`pnpm dev`), correr a partir da raiz:

```sh
pnpm check:contrast
```

O script abre cada página nos viewports obrigatórios e nos dois temas, percorre a página inteira, lê a cor real por trás de cada texto (já com vidro, brilhos, sombras e grelha) e falha se algum texto ficar abaixo do mínimo. Opções em `node scripts/check-contrast.mjs --help`; por exemplo, `--pages /lisboa/mapa --themes dark` para medir só uma página.

As páginas `/lisboa#favoritos` e `/porto#favoritos`, medidas por defeito, têm favoritos guardados, hora fixa e tempos simulados, sem usar a API real (`scripts/contrast-favorites.mjs`). A execução falha se nelas não for medido um tempo "em breve" e um "agora", ou se Lisboa mostrar estimativas em vez dos tempos simulados.

Antes da primeira utilização numa máquina, instalar o browser: `pnpm exec playwright install chromium`.

Limitações a ter em conta:

- Mede o que está no ecrã ao carregar a página. Separadores fechados (por exemplo, Localização e Acessibilidade da estação), menus e estados de erro ou vazio não são medidos; verificar à mão quando a alteração os tocar.
- Fora das páginas `#favoritos`, os tempos de partida mudam a cada minuto. Um estado (por exemplo, um tempo "em breve") pode não aparecer numa execução; quando a alteração tocar nesses estados, correr de novo ou confirmar à mão.
- Textos tapados por outro elemento (como a navegação fixa durante o scroll) são ignorados, porque não é o texto que se vê.

## Checklist para qualquer alteração visual

1. Usar a superfície e os tokens desta política; nada de fundos, raios ou cinzentos novos.
2. Pôr regras transversais na camada `glass` e regras de página no CSS da página.
3. Respeitar os breakpoints e viewports de `.agents/policies/responsive-ui.md`.
4. Verificar Lisboa e Porto, nos temas claro e escuro.
5. Correr `pnpm check:contrast` e reportar o resultado. Se não foi possível correr, dizê-lo explicitamente.
6. Em desenvolvimento, o service worker pode servir CSS antigo. Se uma alteração não aparecer, remover o registo do service worker nas ferramentas do browser.

## Revisão

O revisor confirma que a alteração respeita esta política. São findings, por exemplo:

- `P1`: texto abaixo do contraste mínimo, diálogo ou menu onde o conteúdo de baixo torne o texto ilegível, ou foco de teclado invisível.
- `P2`: fundo, raio, sombra ou cinzento novo fora dos tokens; `!important` em código novo; `backdrop-filter` fora da camada flutuante ou vidro sobre vidro; cor fixa sem justificação; `pnpm check:contrast` não executado ou não reportado.
