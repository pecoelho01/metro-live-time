# Política de Git e worktrees

## Convenção de branches

As branches criadas por agentes nunca devem começar com o nome do agente que as criou, seja como nome completo ou como prefixo de caminho. Por exemplo, um agente chamado `claude` não pode criar branches chamadas `claude` ou com o prefixo `claude/`.

Os nomes das branches devem ser diretamente descritivos, por exemplo `fix/station-params` ou `refactor-repository-structure`.


## Git worktrees

Quando o ambiente de execução, como o T3 Code, fornecer ou criar automaticamente um worktree isolado para uma tarefa, o agente deve utilizá-lo e limitar todas as alterações a esse worktree.

Antes de alterar ficheiros, o agente deve confirmar:

* o worktree atual;
* a branch atual ou o estado de `detached HEAD`;
* o estado do repositório;
* se a branch pretendida está aberta noutro worktree.

O agente deve:

* trabalhar apenas no worktree atribuído à tarefa;
* preservar alterações locais e ficheiros não relacionados;
* criar uma branch descritiva quando estiver em `detached HEAD` e for necessário criar commits;
* respeitar a convenção de nomes de branches definida neste ficheiro;
* indicar claramente em que worktree e branch deixou as alterações.

O agente não deve, sem autorização explícita:

* modificar ficheiros noutro worktree, mesmo que a branch de destino esteja aberta nesse worktree;
* criar manualmente um worktree quando o ambiente já tiver fornecido um adequado;
* mover alterações entre worktrees;
* remover worktrees ou executar `git worktree prune`;
* apagar ou substituir alterações locais existentes;
* criar commits diretamente na `main`.

Quando a branch de destino estiver aberta noutro worktree, o agente deve manter as alterações no worktree atribuído e tratar a integração na branch de destino como um passo separado.


## Convenção de commits

Todos os commits devem seguir a especificação **Conventional Commits**.

### Formato

```text
<type>(<scope>): <descrição>
```

O `scope` é opcional e deve indicar a área do projeto afetada.

Exemplos:

```text
feat(auth): adicionar autenticação com Google
fix(api): corrigir validação de pedidos
docs: atualizar instruções de instalação
```

### Tipos permitidos

* `feat`: nova funcionalidade
* `fix`: correção de um erro ou comportamento incorreto
* `docs`: alterações exclusivamente relacionadas com documentação
* `style`: alterações de formatação que não afetam o comportamento do código
* `refactor`: alteração interna do código sem adicionar funcionalidades nem corrigir erros
* `perf`: melhoria de desempenho
* `test`: adição, alteração ou correção de testes
* `build`: alterações no sistema de build ou em dependências externas
* `ci`: alterações em pipelines ou configurações de integração contínua
* `chore`: tarefas de manutenção que não alteram o código funcional
* `revert`: reversão de um commit anterior

### Regras para a descrição

* Escrever a descrição em português.
* Começar com um verbo no infinitivo.
* Usar letras minúsculas.
* Não terminar com ponto final.
* Ser breve, específico e descrever claramente a alteração.
* Evitar mensagens vagas como `update`, `changes`, `fix stuff` ou `final`.
* Cada commit deve representar uma única alteração lógica.

Exemplos corretos:

```text
feat(profile): permitir alterar a fotografia de perfil
fix(database): impedir criação de utilizadores duplicados
refactor(auth): simplificar validação de tokens
test(api): adicionar testes para pedidos inválidos
chore: atualizar dependências do projeto
```

Exemplos incorretos:

```text
update files
fix stuff
feat: alterações
final commit
```

### Corpo do commit

Quando necessário, adicionar um corpo separado do título por uma linha em branco.

O corpo deve explicar:

* o motivo da alteração;
* decisões técnicas relevantes;
* possíveis efeitos secundários;
* contexto que não seja evidente através do código.

Exemplo:

```text
fix(auth): impedir reutilização de tokens expirados

A validação anterior verificava apenas a assinatura do token.
Foi adicionada a verificação explícita da data de expiração.
```

### Breaking changes

Uma alteração incompatível deve ser indicada com `!` depois do `type` ou do `scope`.

```text
feat(api)!: alterar formato da resposta de utilizadores
```

Também deve ser adicionada uma descrição no corpo:

```text
feat(api): alterar formato da resposta de utilizadores

BREAKING CHANGE: o campo `user_name` foi substituído por `username`.
```

### Instruções para agentes

Antes de criar um commit, o agente deve:

1. Verificar todas as alterações incluídas.
2. Garantir que o commit contém apenas uma alteração lógica.
3. Escolher o `type` e o `scope` adequados.
4. Escrever a descrição em português segundo estas regras.
5. Não criar commits sem autorização explícita do utilizador.
6. Não utilizar `git push`, `git rebase`, `git reset --hard` ou outros comandos destrutivos sem autorização explícita.
7. Nunca alterar commits existentes ou fazer force push sem autorização explícita.
8. Não incluir marcas, assinaturas, links de sessão nem coautoria de agentes na mensagem (por exemplo `Co-Authored-By` ou `Generated with`).
