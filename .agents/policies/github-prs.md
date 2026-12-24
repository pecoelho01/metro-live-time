# Política de Pull Requests

Todos os Pull Requests devem ser pequenos, focados, fáceis de rever e diretamente relacionados com a tarefa pedida.

## Título

- Seguir o formato de Conventional Commits, com os tipos definidos em `.agents/policies/git-workflow.md`:

  ```text
  <type>(<scope>): <descrição>
  ```

- O `type` é escrito em inglês e a descrição em português, em minúsculas, com um verbo no infinitivo e sem ponto final.
- O `scope` é opcional e identifica a área principal afetada.
- O título deve representar a alteração principal e evitar termos genéricos como `update`, `changes`, `fix`, `improvements` ou `work in progress`.

## Dimensão e âmbito

Cada Pull Request deve conter apenas uma alteração lógica ou um conjunto pequeno de alterações diretamente relacionadas.

- Não misturar funcionalidades diferentes nem juntar correções de bugs com refatorações não relacionadas.
- Dividir em Pull Requests separados quando existirem alterações independentes.
- Não incluir ficheiros gerados ou temporários, código de debug, configuração local nem segredos.
- Uma refatoração necessária para suportar a alteração pode ser incluída, desde que seja pequena, localizada e explicada.

## Descrição

- Usar o modelo de `.github/pull_request_template.md`. `Resumo`, `Alterações` e `Validação` são obrigatórias; as restantes secções são removidas quando não tiverem conteúdo relevante.
- Evitar texto corrido: começar com um resumo curto e apresentar o resto em tabelas e listas curtas.
- O resumo tem no máximo três frases, é compreensível para quem não acompanhou a implementação e não repete o título.
- Cada linha da tabela de alterações indica uma alteração concreta. Na coluna `Área`, usar nomes como `API`, `UI`, `Lisboa`, `Porto`, `Testes`, `Docs` ou `Agentes`. Não usar linhas vagas como "Código atualizado" ou "Melhorias gerais".
- A tabela de validação indica exatamente o que foi executado e o resultado. Quando uma verificação não for executada, indicar `⏭️ Não executado` e o motivo.
- Não usar expressões ambíguas como "deve funcionar", "parece correto" ou "testes provavelmente passam".
- Quando a alteração de comportamento não incluir testes, explicar o motivo na descrição.

## Revisão antes da abertura

Além das verificações de `.agents/policies/code-quality.md`, confirmar antes de entregar o link do Pull Request ou de enviar novos commits que:

- o diff completo, o título e a descrição correspondem ao pedido original;
- não existem alterações acidentais, conflitos por resolver, ficheiros de cache ou artefactos de build;
- a cobertura de testes não diminui;
- a documentação afetada e os breaking changes estão identificados.

## Estado

O Pull Request é aberto como `draft` enquanto a implementação, os testes, as decisões ou a validação estiverem incompletos.

Não o marcar como pronto enquanto existirem testes relevantes a falhar, conflitos, comentários importantes por tratar, código temporário ou verificações obrigatórias pendentes ou com erro.

## Issues relacionadas

- Usar `Closes #123` para fechar a issue após o merge e `Relates to #123` para apenas indicar uma relação.
- Não inventar números de issues nem associar issues não relacionadas.

## Breaking changes

- Indicar alterações incompatíveis com `!` no título (por exemplo `feat(api)!: alterar estrutura da resposta`) e na secção `Breaking changes`.
- Indicar APIs, formatos e configurações afetados, migrações necessárias, impacto esperado e instruções de atualização.

## Dependências e migrações

- Ao adicionar ou atualizar dependências, explicar qual mudou, porquê, o impacto, os riscos, as alterações ao ficheiro de lock e as validações feitas.
- Ao incluir uma migração de base de dados, explicar o que altera, se é reversível, o impacto e o risco para dados existentes, se requer indisponibilidade e como fazer rollback.
- Migrações destrutivas ou irreversíveis não são executadas sem autorização explícita.

## Screenshots e evidências

- Alterações visuais incluem screenshots ou outra evidência sempre que possível: estado anterior quando relevante, novo comportamento, estados de erro e, quando aplicável, mobile e modo claro e escuro.
- As imagens não podem conter dados pessoais, credenciais ou informação sensível.

## Feedback de revisão

- Analisar cada comentário individualmente e distinguir pedidos obrigatórios de sugestões.
- Corrigir problemas válidos e preparar uma resposta objetiva quando uma sugestão não for aplicada, com base no comportamento esperado, na arquitetura ou nos requisitos.
- Não resolver conversas antes de a alteração estar concluída.
- Voltar a executar os testes relevantes depois das correções e não introduzir alterações não relacionadas.

## Atualizações

Ao adicionar commits, confirmar que o título, a descrição, as tabelas de alterações e validação, os riscos, os breaking changes e as evidências continuam corretos. A descrição representa o estado final da branch.

## Merge

- Não fazer merge sem autorização explícita do utilizador.
- Antes do merge, confirmar que as verificações obrigatórias passaram, as revisões necessárias foram aprovadas, não existem conflitos nem comentários importantes por resolver e o Pull Request não está em `draft`.
- Não ignorar proteções da branch, não fazer merge com testes a falhar e não fazer merge apenas para testar a alteração.
- Respeitar a estratégia de merge do repositório. Sem regra explícita, preferir `squash merge` para Pull Requests pequenos e `merge commit` quando a estrutura dos commits for importante.
- A mensagem final do merge segue a convenção de commits do projeto.

## Instruções para agentes

É o utilizador que abre os Pull Requests. Os agentes não criam Pull Requests, não editam títulos nem descrições e não comentam nem respondem no GitHub, mesmo que tenham ferramentas ou autorização para fazer push.

Com autorização para fazer push, o agente envia a branch e entrega ao utilizador:

- um link que abre o formulário do GitHub com o título e a descrição preenchidos segundo o modelo;
- as branches de origem e destino, um resumo dos commits, os testes executados e os riscos ou limitações conhecidos;
- a indicação para abrir como `draft`, quando a secção `Estado` o exigir.

Gerar o link com o título e a descrição codificados para URL, com a branch de destino em `base` (`main` por omissão) e o ficheiro da descrição fora do repositório:

```sh
jq -rn --arg base "$base" --arg branch "$branch" --arg title "$title" --rawfile body "$body_file" \
  '"https://github.com/pecoelho01/metro-live-time/compare/\($base)...\($branch)?quick_pull=1&title=\($title|@uri)&body=\($body|@uri)"'
```

Manter a descrição curta, para o link abrir sem falhas. Se o link passar de 6000 caracteres, entregar um link só com o `title` e a descrição num bloco de Markdown, para o utilizador colar.

O título e a descrição não têm marcas, assinaturas, links de sessão nem coautoria de agentes.

As correções seguem por commits novos na mesma branch, também com autorização para fazer push. O agente entrega ao utilizador o texto de respostas a comentários e de descrições a atualizar, em vez de os publicar.

O agente não deve, sem autorização explícita: alterar revisores, labels ou milestones, fechar issues, marcar o Pull Request como pronto, fazer merge, eliminar a branch, fazer force push ou ignorar verificações obrigatórias.
