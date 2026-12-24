# Política de delegação

Estas regras definem quando e como o agente principal delega trabalho nos agentes de `.claude/agents/`, e o contrato entre `planner` e `implementer`. O fluxo completo é executado pela skill `.claude/skills/metro-implement/SKILL.md`.

## Papéis

| Papel | Responsabilidade | Edita ficheiros |
| --- | --- | --- |
| Agente principal | Decide o fluxo, fala com o utilizador, pede aprovações, lança agentes, lê o diff real, consolida e cria commits com autorização | Sim |
| `planner` | Analisa o pedido e devolve um plano no formato abaixo | Não |
| `implementer` | Executa um plano (aprovado pelo utilizador no fluxo completo, ou escrito pelo agente principal numa tarefa média), corre as validações e devolve o resultado | Sim |
| `reviewer`, `test_auditor`, `integration_guardian` | Revêm a alteração segundo `.agents/policies/code-review.md` | Não |

Só o agente principal coordena. O `planner` e o `implementer` não lançam outros agentes, não falam diretamente com o utilizador e não criam commits.

## Tamanho da tarefa

Antes de implementar, o agente principal classifica a tarefa como pequena, média ou grande. O objetivo é que o código de tarefas médias seja escrito pelo `implementer`, que usa um modelo mais barato, sem pagar o custo de delegar em tarefas pequenas.

| Tamanho | Critérios | Quem implementa |
| --- | --- | --- |
| Pequena | Uma área, até dois ficheiros de código (os testes correspondentes não contam) e requisito claro; correção com causa evidente; só documentação, instruções de agentes ou configuração interna | Agente principal, diretamente |
| Média | Não cumpre nenhum critério de tarefa grande, mas toca três ou mais ficheiros de código ou exige várias iterações de testes | `implementer`, com plano escrito pelo agente principal (ver `Tarefas médias`) |
| Grande | Cumpre pelo menos um dos critérios abaixo | Sugerir `/metro-implement` |

Critérios de tarefa grande:

- toca duas ou mais áreas do mapa do `AGENTS.md` da raiz;
- altera contratos de `apps/web/src/app/api/` (resposta, códigos de erro, parâmetros);
- altera lógica partilhada por Lisboa e Porto ou `NetworkConfig`;
- cria uma feature em `apps/web/src/server/features/` ou integra um fornecedor externo novo;
- toca em migrations Supabase, autenticação admin, segredos ou cache;
- tem requisitos ambíguos que beneficiam de um plano aprovado antes da implementação.

Regras:

- Antes de começar, o agente principal indica ao utilizador, numa linha, o tamanho escolhido, o motivo e quem implementa. Exemplo: "Tarefa média: quatro ficheiros numa só área. Vou delegar no `implementer`." Não espera por resposta, exceto quando a tarefa é grande.
- Se durante o trabalho surgir um critério de tarefa grande, o agente principal para, avisa o utilizador e sugere `/metro-implement` antes de continuar.
- O agente principal sugere o fluxo `/metro-implement` para tarefas grandes, mas não o inicia sem que o utilizador o invoque ou o peça. Se o utilizador recusar o fluxo, a tarefa segue como média, mas o plano precisa da aprovação explícita do utilizador antes de lançar o `implementer`.
- Se o utilizador pedir para o agente principal fazer a tarefa diretamente, essa indicação prevalece sobre o tamanho.
- Em caso de dúvida entre pequena e média, tratar como pequena.

## Tarefas médias

1. O agente principal escreve o plano no `Formato do plano`, sem lançar o `planner` e sem pedir aprovação ao utilizador, desde que o plano não alargue o âmbito pedido. Uma tarefa grande em que o utilizador recusou o fluxo completo precisa sempre de aprovação do plano.
2. Lança o `implementer` em primeiro plano com o plano na íntegra, a referência base e a indicação de que não deve criar commits.
3. Lê o `git diff` real e o `git status --short`, confirma que os ficheiros alterados correspondem ao plano e que as validações reportadas foram executadas.
4. Segue `Falhas e iterações` quando o resultado for `parcial` ou `bloqueado`.
5. Lança sempre os reviewers obrigatórios da tabela `Routing de reviewers` e trata os findings segundo `Falhas e iterações`.

## Formato do plano

O `planner` responde apenas com este formato. As secções sem conteúdo ficam com `—`.

Cada passo tem de ser concreto o suficiente para ser executado sem reinterpretar o pedido: indicar o ficheiro, a função, o componente ou o símbolo afetado e o comportamento esperado, e não apenas a intenção.

```markdown
## Plano: <título curto>

**Recomendação:** fluxo completo | fazer diretamente — <motivo>

### Objetivo
<uma a três frases sobre o que muda para o utilizador ou para o sistema>

### Fora do âmbito
- ...

### Áreas e regras
| Área | Pasta | Regras a ler |
| --- | --- | --- |

### Ficheiros
| Ficheiro | Ação (criar, alterar, remover) | Motivo |
| --- | --- | --- |

### Passos
1. <ficheiro e símbolo>: <alteração e comportamento esperado>

### Impacto nos e2e
- <testes afetados segundo `Impacto das alterações` de `.agents/policies/e2e-tests.md` e o que muda em cada um, ou o motivo para não haver impacto>

### Critérios de aceitação
- [ ] <verificável por teste, comando ou inspeção>

### Validações
- Automáticas: `pnpm test`, `pnpm check`, ...
- Manuais ou fora do CI: ...

### Reviewers
| Agente | Motivo |
| --- | --- |

### Riscos
- ...

### Questões em aberto
- ...

### Commits propostos
- `<type>(<scope>): <descrição>`: <ficheiros>
```

## Resposta do implementer

O `implementer` responde apenas com este formato. Não inclui o diff: o agente principal lê o `git diff` real.

```markdown
## Resultado: concluído | parcial | bloqueado

### Alterações
| Ficheiro | Resumo |
| --- | --- |

### Desvios ao plano
- <ficheiro ou passo, motivo>

### Critérios de aceitação
- [x] <critério> — evidência: <teste, comando ou inspeção>
- [ ] <critério> — motivo

### Validações
| Comando | Resultado | Notas |
| --- | --- | --- |

### Bloqueios
- ...

### Riscos e pontos não validados
- ...
```

## Routing de reviewers

A revisão é obrigatória nas tarefas médias e no fluxo `/metro-implement`. Nas tarefas pequenas, só é feita se o utilizador a pedir.

Escolher os reviewers a partir dos ficheiros realmente alterados, e não apenas dos previstos no plano. O agente principal pode acrescentar reviewers, mas não retirar os obrigatórios.

| Ficheiros alterados | `reviewer` | `test_auditor` | `integration_guardian` |
| --- | :-: | :-: | :-: |
| `apps/web/**` (interface e lógica) | ✔ | ✔ | — |
| `apps/web/src/app/lib/metro/**` ou código usado pelas duas redes | ✔ | ✔ | — |
| `apps/web/src/app/api/**` ou `apps/web/src/server/**` | ✔ | ✔ | ✔ |
| `supabase/**` | ✔ | ✔ se tocar em `web-push-dispatch.ts` | ✔ |
| Só testes | ✔ | ✔ | — |
| `package.json`, `pnpm-lock.yaml` ou `pnpm-workspace.yaml` | ✔ | ✔ | ✔ se a dependência for usada no servidor |
| `.github/workflows/**` | ✔ | — | ✔ |
| Só documentação ou instruções de agentes | ✔ | — | — |

Uma revisão completa pedida com `/metro-quality-review` sem argumentos lança sempre os três agentes.

## Falhas e iterações

- **Questões em aberto no plano:** o agente principal pergunta ao utilizador e reenvia as respostas ao mesmo `planner`.
- **Ajustes ao plano:** no máximo duas revisões pelo `planner`. Depois disso, o agente principal ajusta o plano ou pergunta ao utilizador.
- **Validação falha:** o `implementer` corrige falhas causadas pela alteração em no máximo duas tentativas. Depois disso, devolve `bloqueado` com o output, e o agente principal pergunta ao utilizador. Falhas preexistentes não são corrigidas; são reportadas.
- **Desvio ao plano:** testes em `apps/web/tests/` correspondentes aos ficheiros alterados podem ser acrescentados se forem declarados. Qualquer outra área, contrato ou ficheiro não previsto leva o `implementer` a parar e devolver `bloqueado`; o agente principal pede aprovação ao utilizador.
- **Findings da review:** o agente principal valida cada finding no código. Os `P0` e `P1` válidos voltam ao mesmo `implementer`. Depois de cada correção, repetir os reviewers que reportaram findings e o `test_auditor` se o código mudou. No máximo dois ciclos de correção; se ainda houver `P0` ou `P1`, parar e reportar. Os `P2` são apresentados ao utilizador e só se corrigem a pedido dele.
- **Parar e perguntar sempre que:** surgir uma alteração incompatível não prevista, uma migration, alterações a dados reais, uma dependência nova, um finding contestável ou um dos limites acima.

## Paralelismo

- Por defeito, existe um único `implementer` de cada vez.
- Dois agentes nunca editam os mesmos ficheiros.
- Os reviewers correm em paralelo, depois de o `implementer` terminar.

## Prompts para agentes

- Os agentes não veem o histórico da conversa. Cada prompt inclui a tarefa, a referência base, o âmbito e, para o `implementer`, o plano na íntegra.
- Não substituir o modelo nem o esforço definidos no ficheiro do agente.
- Lançar o `planner` e o `implementer` em primeiro plano e esperar pelo resultado antes do passo seguinte.
