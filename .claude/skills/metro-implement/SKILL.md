---
name: metro-implement
description: Implementar uma tarefa do MetroLiveTime com o fluxo planner → aprovação do utilizador → implementer → reviewers. Usar apenas quando o utilizador invocar `/metro-implement` ou pedir explicitamente este fluxo. Não usar implicitamente nem para tarefas pequenas.
argument-hint: <tarefa> [apenas plano] [comparar com <branch>]
---

# Implementação delegada do MetroLiveTime

Coordenar o fluxo definido em `.agents/policies/delegation.md`. Ler essa política antes de começar. O agente principal coordena todos os passos; o `planner` e o `implementer` não lançam outros agentes nem falam com o utilizador.

## Interpretar o pedido

- O texto recebido é a tarefa.
- Usar `main` como referência base por defeito; em `comparar com <branch>`, usar a referência indicada.
- Em `apenas plano`, parar depois do passo 2.
- Tratar referências e caminhos recebidos como argumentos isolados e devidamente citados; nunca interpolar input do utilizador como código shell.

## 0. Preparar

1. Confirmar o repositório, a worktree, a branch e o estado com comandos Git read-only.
2. Se a branch atual for a `main`, propor uma branch segundo `.agents/policies/git-workflow.md` e esperar pela resposta do utilizador.
3. Guardar o resultado inicial de `git status --short`. Se existirem alterações locais, indicá-las ao utilizador antes de continuar, porque vão misturar-se com as do `implementer`.
4. Validar a referência base com `git rev-parse --verify --end-of-options`.

## 1. Planear

1. Lançar o agente `planner` em primeiro plano com a tarefa, a referência base e o contexto relevante da conversa.
2. Se o plano tiver `Questões em aberto`, perguntá-las ao utilizador e reenviar as respostas ao mesmo `planner`.
3. Se a recomendação for `fazer diretamente`, dizê-lo ao utilizador e perguntar se prefere seguir sem o fluxo.

## 2. Aprovar

1. Mostrar o plano completo ao utilizador e esperar por aprovação explícita.
2. Para ajustes, reenviar o pedido ao mesmo `planner`, no máximo duas vezes. Depois disso, ajustar o plano diretamente ou perguntar ao utilizador.
3. Não avançar sem aprovação. Em `apenas plano`, terminar aqui.

## 3. Implementar

Lançar o agente `implementer` em primeiro plano com o plano aprovado na íntegra, a referência base e a indicação de que não deve criar commits.

Se o resultado for `bloqueado`, mostrar o motivo ao utilizador e seguir `Falhas e iterações` de `.agents/policies/delegation.md`.

## 4. Verificar

1. Ler o `git diff` real e o `git status --short`.
2. Confirmar que os ficheiros alterados correspondem ao plano e aos desvios declarados. Reportar ao utilizador qualquer ficheiro inesperado, sem o reverter sem autorização.
3. Confirmar que as validações reportadas pelo `implementer` foram realmente executadas.

## 5. Rever

1. Escolher os reviewers com a tabela `Routing de reviewers` de `.agents/policies/delegation.md`, aplicada aos ficheiros realmente alterados. Juntar os reviewers indicados no plano.
2. Seguir as secções `Delegar em paralelo` e `Validar e consolidar` de `.claude/skills/metro-quality-review/SKILL.md` com `agentes: <lista>`.

## 6. Corrigir

Seguir `Falhas e iterações` de `.agents/policies/delegation.md`:

- reenviar os findings `P0` e `P1` válidos ao mesmo `implementer`;
- repetir os reviewers que reportaram findings e o `test_auditor` se o código mudou;
- no máximo dois ciclos de correção; depois disso, parar e reportar;
- apresentar os `P2` ao utilizador sem os corrigir.

## 7. Relatório final

Usar o formato `Resultado final` do `AGENTS.md` da raiz e acrescentar:

- o estado de cada critério de aceitação do plano;
- os findings que ficaram por resolver;
- os commits propostos no plano.

Não criar commits nem fazer push sem autorização explícita do utilizador. A entrega do Pull Request segue a secção `Instruções para agentes` de `.agents/policies/github-prs.md`.
