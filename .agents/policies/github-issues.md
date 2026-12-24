# Política de Issues

As issues devem ser claras, específicas, reproduzíveis e suficientemente completas para permitir compreender o problema ou pedido sem depender de contexto externo.

Cada issue representa um único problema, funcionalidade, melhoria ou tarefa lógica.

## Título

- Formato recomendado: `<type>(<scope>): <descrição>`. O `type` e o `scope` são escritos em inglês e a descrição em português.
- O `scope` é opcional e identifica a área principal afetada.
- O título é curto, específico, em minúsculas e sem ponto final, com um verbo no infinitivo quando representar uma ação.
- Evitar títulos vagos como `problema`, `não funciona`, `fazer melhorias` ou `vários erros na aplicação`, e não juntar vários pedidos.

Tipos recomendados: `bug`, `feature`, `enhancement`, `docs`, `task`, `refactor`, `performance`, `security`, `accessibility`, `testing`, `build`, `ci`, `dependency` e `question`. Respeitar os tipos já usados no repositório quando a convenção for diferente.

## Âmbito

Não criar uma única issue para vários bugs sem relação, funcionalidades independentes, alterações em áreas sem dependência entre si, tarefas que possam ser validadas separadamente, listas genéricas de melhorias ou trabalho futuro sem definição clara.

Quando existirem vários problemas independentes, criar issues separadas e relacioná-las quando necessário.

## Descrição

Usar o modelo adequado de `.github/ISSUE_TEMPLATE/`:

| Modelo | Quando usar |
| --- | --- |
| `bug.md` | Comportamento incorreto ou inesperado |
| `funcionalidade.md` | Nova funcionalidade para os utilizadores |
| `melhoria.md` | Melhoria de uma funcionalidade existente, documentação ou outro pedido |
| `tecnica.md` | Refatoração, dependências, desempenho, migrações, testes ou CI |

As secções sem conteúdo relevante podem ser removidas. A descrição não se limita a repetir o título e deve permitir compreender a necessidade, avaliar o impacto, estimar o trabalho e validar a conclusão.

Regras para as secções:

- **Passos para reproduzir:** numerados, completos, com dados concretos e executáveis por outra pessoa sem conhecimento implícito. Não usar passos como "fazer algumas coisas".
- **Comportamento atual e esperado:** descritos separadamente e de forma concreta (por exemplo, "a API devolve `500`" e "a API deve devolver `400` com uma mensagem clara"). Não usar "não funciona como devia".
- **Critérios de aceitação:** concretos, verificáveis e centrados no comportamento final, não em tarefas internas. Evitar critérios como "ficar melhor" ou "código limpo".
- **Funcionalidades:** descrever o problema, o objetivo, o comportamento, as restrições e os critérios de conclusão, sem impor detalhes de implementação sem necessidade.
- **Issues técnicas:** explicar por que motivo o trabalho é necessário.
- **Fora do âmbito:** usar quando existir risco de a issue ser interpretada como um pedido mais amplo.
- **Ambiente:** incluir quando o problema puder depender dele, como a rede (Lisboa ou Porto), o browser, o dispositivo, a branch ou o commit. Não inventar dados; deixar por preencher o que não for conhecido.

## Logs, screenshots e informação sensível

- Apresentar logs e mensagens de erro em blocos de código, apenas com a parte relevante.
- Antes de publicar logs ou imagens, remover tokens, chaves, palavras-passe, cookies, dados pessoais, endereços privados e outros identificadores sensíveis.
- Usar screenshots ou vídeos quando ajudarem a mostrar erros visuais, fluxos difíceis de descrever, problemas de responsividade ou acessibilidade e comportamento intermitente.
- Não publicar vulnerabilidades numa issue pública quando isso puder facilitar a exploração. Usar o processo privado de reporte ou os security advisories, evitar detalhes de exploração e tratar como privado em caso de dúvida.

## Duplicados e relações

- Antes de criar uma issue, procurar issues abertas e fechadas com títulos, mensagens de erro, componentes ou funcionalidades semelhantes.
- Não criar uma issue nova quando uma existente representar o mesmo problema; preparar a informação a acrescentar à existente e entregá-la ao utilizador.
- Indicar dependências com `Blocked by #123`, `Depends on #123`, `Related to #123` ou `Follow-up to #123`.
- Não usar `Closes`, `Fixes` ou `Resolves` dentro de uma issue e não inventar números de issues.

## Labels, prioridade e estimativas

- Usar apenas labels que já existem no repositório (consultar com `gh label list`) e que reflitam o conteúdo real da issue.
- Não criar, adicionar ou remover labels sem autorização explícita.
- Usar `good first issue` apenas em tarefas bem definidas, de baixo risco e que exijam pouco contexto.
- A severidade representa o impacto; a prioridade representa a urgência. Sugerir uma classificação com justificação, mas não a aplicar sem autorização nem sem contexto suficiente.
- Não apresentar estimativas como garantias e indicar explicitamente a falta de contexto.

## Conclusão e fecho

Uma issue está concluída quando os critérios de aceitação foram cumpridos, a implementação foi integrada, os testes relevantes passaram, a documentação foi atualizada, os riscos foram registados e o resultado foi validado.

- Não fechar uma issue apenas porque foi criado um Pull Request.
- Não fechar, reabrir ou alterar o estado de uma issue sem autorização explícita.
- Ao fechar, indicar o motivo: resolvida, duplicada, não reproduzível, fora do âmbito, comportamento esperado, substituída ou não planeada.

## Comentários e atualizações

- Os comentários acrescentam informação útil, como novos passos de reprodução, logs, confirmação noutro ambiente, decisões, bloqueios, progresso ou ligação a Pull Requests.
- Não publicar comentários como "alguma novidade?", "+1" ou "continua a acontecer" sem contexto adicional.
- Atualizar a descrição principal quando mudarem o âmbito ou os critérios, sem deixar decisões essenciais apenas em comentários e sem apagar contexto histórico relevante.

## Triagem

Verificar se a issue é compreensível, reproduzível, não duplicada, com âmbito claro, critérios verificáveis, dependências identificadas, sem informação sensível e com o tipo adequado, e se pode ser dividida em issues menores.

Não assumir que a descrição inicial está correta e distinguir entre sintomas, causa provável, causa confirmada, solução proposta e solução validada.

## Instruções para agentes

O agente pode preparar o título, a descrição, os passos para reproduzir, os critérios de aceitação, o ambiente, a proposta de labels, a relação com outras issues e uma sugestão de prioridade ou severidade.

O agente não deve, sem autorização explícita: publicar, editar, fechar ou reabrir issues, alterar labels, responsáveis ou milestones, criar relações, transformar discussões em issues ou publicar informação sensível.

O agente não comenta no GitHub, mesmo com autorização para criar ou editar issues: entrega o texto do comentário ao utilizador. As issues não têm marcas, assinaturas, links de sessão nem coautoria de agentes.

Antes de publicar uma issue, apresentar ao utilizador o título, a descrição completa, o repositório de destino, as labels sugeridas, a prioridade ou severidade quando aplicável, possíveis duplicados, informação em falta e riscos de privacidade ou segurança.

O agente nunca deve afirmar que uma issue foi criada, atualizada, fechada ou relacionada sem ter executado e confirmado essa ação.
