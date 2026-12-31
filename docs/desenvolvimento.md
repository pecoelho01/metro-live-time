# Desenvolvimento

Organização do código, checks dos pull requests e manutenção de worktrees. Os
comandos do dia a dia estão no [README](../README.md#comandos) e os testes e2e em
[`apps/web/tests/e2e/README.md`](../apps/web/tests/e2e/README.md).

## Estrutura

```text
.
├── apps/
│   └── web/                        # Aplicação Next.js e backend
│       ├── public/                 # PWA, imagens e assets estáticos
│       ├── src/
│       │   ├── app/                # App Router e código junto das rotas
│       │   │   ├── (homepage)/     # Escolha da rede
│       │   │   ├── (metro)/[network]/ # Rotas comuns a Lisboa e Porto
│       │   │   ├── admin/status/   # Diagnóstico administrativo
│       │   │   ├── status/         # Estado público das fontes de dados
│       │   │   ├── lib/            # Configuração global das redes
│       │   │   ├── styles/         # Fundação visual global
│       │   │   ├── ui/             # Componentes globais
│       │   │   ├── api/            # Route Handlers web
│       │   │   └── mcp/            # Servidor MCP público
│       │   └── server/             # Integrações, autenticação e serviços
│       ├── tests/                  # Testes Vitest, espelhando src/
│       ├── next.config.ts
│       ├── tsconfig.json
│       └── vitest.config.mts
├── supabase/                       # Migrações e monitor de interrupções
├── package.json                    # Coordenação do workspace
├── pnpm-workspace.yaml             # Workspaces e builds permitidos
└── pnpm-lock.yaml                  # Dependências do projeto
```

## Convenções de organização

- Cada segmento de rota é responsável pela sua interface, hooks, regras
  e estilos.
- Os testes ficam em `apps/web/tests/`, espelhando a árvore de `src/`.
- Os ficheiros `page.tsx` tratam apenas da rota, metadados, parâmetros e
  composição dos componentes da página.
- Pastas de apoio como `ui`, `hooks` e `lib` colocam a implementação junto
  da página. Sem um `page.tsx` ou `route.ts`, não expõem uma rota pública.
- Código usado por várias páginas sobe apenas até ao ancestral comum mais
  próximo; apenas código transversal a toda a aplicação web fica em
  `apps/web/src/app/ui` ou `apps/web/src/app/lib`.
- Os componentes de ecrã coordenam o estado; componentes menores tratam apenas
  de apresentar uma secção da interface.
- Os hooks com prefixo `use` concentram efeitos, atualizações periódicas e
  persistência no browser.
- `apps/web/src/server/` contém código que nunca deve ser importado diretamente
  por um componente cliente.
- `apps/web/src/app/lib/metro` é a fonte única para diferenças entre Lisboa e
  Porto.
- Funções globais reutilizáveis e sem dependências de React ficam em
  `apps/web/src/app/lib`.
- `apps/web/src/app/globals.css` contém apenas a fundação e o layout
  partilhado.
- Funcionalidades pesadas que não são necessárias no primeiro ecrã, como o
  diagrama do mapa, os resultados do planeador e a acessibilidade das estações,
  são carregadas dinamicamente.
- O registo do service worker e o carregamento de analytics são iniciados
  quando o browser entra em período ocioso.

## Checks dos pull requests

Alguns checks funcionam em duas partes: a parte 1 corre a análise e a parte 2,
criada pelo GitHub com esses resultados, indica se o PR introduz problemas
novos. A parte 2 só aparece depois de a parte 1 terminar.

| Check | Parte | O que indica | Obrigatório |
| --- | --- | --- | --- |
| `Correção / Tipos, lint, testes e build` | — | Erros de TypeScript, lint, testes e build | Sim |
| `Segurança / Dependências` | — | Vulnerabilidades altas ou críticas em dependências de produção | Sim |
| `Segurança / CodeQL (análise)` | 1 | A análise CodeQL correu; passa mesmo que encontre vulnerabilidades | Não |
| `CodeQL` | 2 | Vulnerabilidades novas no código alterado | Não, por agora |
| `SonarCloud Code Analysis` | 1 | Quality gate do SonarQube Cloud: duplicação, manutenibilidade e fiabilidade | Não, por agora |
| `SonarCloud` | 2 | Alertas de segurança novos encontrados pelo Sonar | Não |

Os nomes `CodeQL`, `SonarCloud Code Analysis` e `SonarCloud` são definidos pelo
GitHub e pelo SonarQube Cloud e não podem ser alterados. O SonarQube Cloud usa
Automatic Analysis, por isso não tem workflow nem configuração no repositório.

## Auditoria de worktrees

Para identificar worktrees T3 antigas que podem estar a ocupar espaço:

```bash
pnpm worktrees:audit
```

O comando apenas gera um relatório. Uma worktree só é considerada candidata
quando está limpa, o respetivo commit já pertence a `main` e o último commit
tem pelo menos 30 dias. A worktree atual, worktrees bloqueadas, branches não
integradas e diretórios com alterações locais são preservados.

Uma worktree com ficheiros ignorados pelo Git, como `apps/web/.env.local`, também
é preservada, e o relatório indica os nomes desses ficheiros. As exceções são os
ficheiros e pastas que se voltam a gerar, como `node_modules`, `.next` e os
resultados de testes, definidos em `scripts/worktree-cleanup.mjs`.

Para instalar no macOS uma auditoria semanal ao domingo às 10:00:

```bash
pnpm worktrees:audit:install
```

O agendamento nunca ativa a remoção. Os relatórios ficam em
`~/Library/Logs/MetroLiveTime/worktree-audit.log`. Depois de rever uma
simulação, a remoção das candidatas pode ser iniciada explicitamente com:

```bash
pnpm worktrees:audit --apply
```

Este comando não usa `--force` nem elimina as branches associadas.
