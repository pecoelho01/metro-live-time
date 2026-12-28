# apps/web

Regras para a aplicação web do MetroLiveTime. Complementam o `AGENTS.md` da raiz e a política `.agents/policies/code-quality.md`, que já cobre regras gerais de código (naming, comentários, valores mágicos, abstrações, dependências, tratamento de erros e âmbito das alterações).
Em caso de conflito, prevalecem as instruções deste ficheiro para este âmbito.

## Stack e comandos

- Next.js (App Router), React, TypeScript estrito, Vitest com Testing Library e ESLint.
- Correr os comandos a partir da raiz do repositório:
  - `pnpm test`: testes Vitest;
  - `pnpm check`: `typecheck` e `lint`;
  - `pnpm dev`: servidor de desenvolvimento.
- Os testes ficam em `apps/web/tests/`, espelhando a árvore de `src/` (por exemplo, `src/server/http.ts` → `tests/server/http.test.ts`), com o sufixo `.test.ts` ou `.test.tsx` e imports pelo alias `@/`. Não colocar testes junto do código nem em `__tests__/`.
- Os testes e2e (Playwright) ficam em `apps/web/tests/e2e/`, organizados por rota, com o sufixo `.<tipo>.spec.ts`; correm com `pnpm test:e2e` sobre o build de produção. Cada alteração que afete os testes e2e atualiza-os no mesmo PR e termina com a verificação do conjunto pela leitura do código, segundo `.agents/policies/e2e-tests.md`; a organização e os comandos estão em `tests/e2e/README.md`.

## Organização

| Pasta | Responsabilidade |
| --- | --- |
| `src/app/(homepage)/` | Página inicial e escolha da rede |
| `src/app/(metro)/[network]/` | Páginas de cada rede (estações, linhas, mapa, viagem, definições) |
| `src/app/lib/metro/` | Dados e lógica partilhada das redes; `config.ts` é a fonte das diferenças entre Lisboa e Porto |
| `src/app/api/` | Route Handlers; tratam do HTTP e delegam a lógica nos services de `src/server/` |
| `src/app/mcp/` | Route Handler do servidor MCP público; segue as regras de `src/app/api/AGENTS.md` |
| `src/app/admin/` | Páginas administrativas |
| `src/server/features/<feature>/` | `service` → `gateway`, com `mapper` e `types` quando necessário |
| `src/server/shared/` | Clientes partilhados de fornecedores externos: `metro-api` e `supabase` |
| `tests/` | Testes Vitest, espelhando `src/`; `tests/e2e/` tem os testes Playwright por rota |
| `src/server/*.ts` | Infraestrutura transversal (`http.ts`, `request-rate-limit.ts`) |

- Código com segredos ou chamadas a fornecedores externos pertence a `src/server/` e nunca a componentes cliente.
- Ao criar uma feature de servidor, seguir a estrutura das features existentes.
- Usar o alias `@/` (mapeado para `src/`) em vez de caminhos relativos profundos.

## Type safety e TypeScript estrito

- Evitar `any`. Para valores externos de tipo desconhecido, usar `unknown` e fazer narrowing antes da utilização.
- Evitar type assertions (`as Type`) quando o tipo puder ser inferido ou validado corretamente. Não usar casts apenas para silenciar erros.
- Preferir tipos explícitos quando aumentarem a segurança ou compreensão e aproveitar a inferência quando o tipo for óbvio.
- Manter o modo estrito do TypeScript e não desativar opções de segurança apenas para fazer o código compilar.
- Tratar explicitamente valores que possam ser `null` ou `undefined` e evitar non-null assertions (`!`) sem uma garantia lógica clara.
- Preferir optional chaining quando for apropriado.

Evitar:

```ts
function parseUser(data: any): User {
  return data as User;
}
```

Preferir validação e narrowing:

```ts
function parseUser(data: unknown): User {
  // Validar e restringir o tipo antes de devolver o valor.
}
```

## Tipos, interfaces e unions

- Criar tipos reutilizáveis quando representarem conceitos reais da aplicação e evitar estruturas duplicadas em vários ficheiros.
- Usar `interface` principalmente para objetos extensíveis.
- Usar `type` para unions, intersections, aliases e tipos compostos.
- Evitar tipos desnecessários para valores triviais.
- Preferir unions a `string` quando existir um conjunto conhecido de possibilidades.
- Usar generics apenas quando preservarem informação de tipos ou proporcionarem reutilização real.
- Colocar tipos e interfaces partilhados num ficheiro `*.types.ts` próprio, separado dos ficheiros com funções.
  Um tipo usado apenas dentro de um ficheiro pode ficar nesse ficheiro.
- Usar utility types como `Partial`, `Required`, `Pick`, `Omit`, `Readonly`, `Record`, `ReturnType` e `Parameters` quando forem apropriados.

```ts
interface User {
  id: string;
  name: string;
  active: boolean;
}

type Status = "pending" | "active" | "disabled";
```

## Funções e fluxo de controlo

- Declarar funções com nome usando `function nome() {}` e não `const nome = () => {}`.
- Usar arrow functions apenas em callbacks curtos de uma linha, como `users.filter((user) => user.active)`.
  Quando um callback tiver lógica com várias linhas, extraí-lo para uma função com nome e passá-la ao callback.
- Evitar parâmetros booleanos cujo significado não seja claro.
- Não declarar explicitamente o retorno quando a inferência for clara, exceto em APIs públicas ou quando melhorar a segurança.
- Preferir `async/await` a cadeias extensas de `.then()` quando melhorar a legibilidade.
- Em conjuntos fechados de possibilidades, tratar todos os casos e usar exhaustive checking quando fizer sentido.

```ts
function handleStatus(status: Status) {
  switch (status) {
    case "pending":
      return handlePending();
    case "active":
      return handleActive();
    case "disabled":
      return handleDisabled();
    default: {
      const exhaustiveCheck: never = status;
      return exhaustiveCheck;
    }
  }
}
```

## Erros e dados externos

- Não assumir que um erro capturado é uma instância de `Error`.
- Tratar dados de APIs, pedidos HTTP, `localStorage`, cookies, formulários, bases de dados, ficheiros e variáveis de ambiente como potencialmente inválidos.
- Validar os dados externos com as ferramentas já existentes no projeto ou através de validação manual.
- Antes de adicionar Zod, Valibot, ArkType ou outra biblioteca de validação, confirmar se o projeto já possui uma solução equivalente.

```ts
catch (error: unknown) {
  if (error instanceof Error) {
    console.error(error.message);
  }
}
```

## Imutabilidade e coleções

- Preferir `const` a `let`; usar `let` apenas quando existir reatribuição real.
- Preferir `map`, `filter`, `find`, `some`, `every` e `reduce` quando tornarem a intenção mais clara.
- Não substituir loops imperativos quando a versão declarativa for menos legível ou adequada.

```ts
const activeUsers = users.filter((user) => user.active);
```

## Formatação

- Manter expressões simples numa só linha quando continuarem legíveis.
- Dividir expressões quando ultrapassarem significativamente a largura, tiverem muitos argumentos ou lógica complexa, ou quando a divisão melhorar claramente a leitura.
- Usar aproximadamente 100–120 caracteres por linha, sem sacrificar a legibilidade.
- Manter method chains curtas numa linha e dividir chains extensas ou complexas.
- Deixar o formatter controlar detalhes mecânicos e não reformatar ficheiros inteiros por causa de uma alteração pequena.
- Seguir a configuração efetiva do projeto e o estilo dos ficheiros vizinhos; não fazer alterações cosméticas de formatação.

Dividir apenas chains suficientemente complexas:

```ts
const users = response.data
  .filter((user) => user.active)
  .filter((user) => user.emailVerified)
  .sort((firstUser, secondUser) => firstUser.name.localeCompare(secondUser.name))
  .map((user) => ({
    id: user.id,
    name: user.name,
  }));
```

## Naming

- Usar `camelCase` em variáveis e funções, `PascalCase` em tipos, interfaces, classes e componentes React, e `UPPER_SNAKE_CASE` em constantes globais.
- Dar normalmente a booleanos nomes que indiquem pergunta ou estado, como `isActive`, `hasPermission`, `canEdit` e `shouldRefresh`.

## Imports e ESLint

- Remover imports não utilizados e preferir imports claros e diretos.
- Evitar imports excessivamente profundos quando existir uma API pública apropriada.
- Não desativar regras ESLint apenas para remover um warning; corrigir primeiro a causa.
- Uma desativação localizada requer uma razão concreta e compreensível.

```ts
import { stationsService } from "@/server/features/stations/stations.service";
```

## Interface responsiva

- Qualquer alteração visível na interface tem de funcionar em desktop e mobile.
- Seguir `.agents/policies/responsive-ui.md` para viewports obrigatórios (320, 390 e 1280 px de largura), breakpoints, regras e validação.
- Seguir `.agents/policies/design-system.md` para superfícies, tokens, cor do texto e contraste; correr `pnpm check:contrast` em alterações visuais.

## Framework

- Seguir primeiro as convenções de Next.js, React e das restantes ferramentas efetivamente utilizadas.
- Não aplicar uma preferência genérica de TypeScript quando contrariar uma convenção oficial do framework ou a configuração do projeto.

<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->
