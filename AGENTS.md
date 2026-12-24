# Instruções do MetroLiveTime para agentes

Este ficheiro contém as regras globais do repositório. Cada área pode ter o seu próprio `AGENTS.md` com regras específicas, que prevalecem dentro dessa área.

## Mapa do repositório

| Área | Pasta | Regras específicas |
| --- | --- | --- |
| Aplicação web (Next.js) | `apps/web/` | `apps/web/AGENTS.md` |
| Servidor e integrações externas | `apps/web/src/server/` | `apps/web/src/server/AGENTS.md` |
| Route Handlers | `apps/web/src/app/api/` | `apps/web/src/app/api/AGENTS.md` |
| Configuração e dados das redes | `apps/web/src/app/lib/metro/` | `apps/web/src/app/lib/metro/AGENTS.md` |
| Base de dados e edge functions | `supabase/` | `supabase/AGENTS.md` |
| Scripts de setup e worktrees | `scripts/` | — |
| CI e automação do GitHub | `.github/` | — |
| Conhecimento de domínio | `.agents/domain/` | `.agents/domain/metro-networks.md` (Lisboa vs Porto) |
| Políticas transversais | `.agents/policies/` | ver abaixo |
| Agentes e skills | `.claude/agents/`, `.claude/skills/` | ver abaixo |

Cada `AGENTS.md` de área tem um `CLAUDE.md` ao lado com `@AGENTS.md`, para ser carregado também pelo Claude Code.

## Políticas transversais

Ler a política aplicável antes de executar a tarefa:

- Implementação e qualidade do código: `.agents/policies/code-quality.md`
- Interface responsiva (desktop e mobile, viewports e breakpoints): `.agents/policies/responsive-ui.md`
- Design e contraste (vidro nos controlos, conteúdo opaco, tokens, cor do texto, `pnpm check:contrast`): `.agents/policies/design-system.md`
- Testes e2e (que testes cada alteração afeta, como os manter atualizados e a verificação final pela leitura do código): `.agents/policies/e2e-tests.md`
- Code review: `.agents/policies/code-review.md`
- Delegação em agentes e routing de reviewers: `.agents/policies/delegation.md`
- Branches, worktrees e commits: `.agents/policies/git-workflow.md`
- Pull Requests: `.agents/policies/github-prs.md` (modelo em `.github/pull_request_template.md`)
- Issues: `.agents/policies/github-issues.md` (modelos em `.github/ISSUE_TEMPLATE/`)

As políticas referenciadas são obrigatórias quando aplicáveis. Em caso de conflito, prevalecem as regras mais específicas do diretório da alteração, como `apps/web/AGENTS.md`.

## Routing

Antes de implementar, classificar a tarefa como pequena, média ou grande segundo a secção `Tamanho da tarefa` de `.agents/policies/delegation.md`, e indicar ao utilizador, numa linha, o tamanho escolhido e o motivo:

- **Pequena** (uma área, até dois ficheiros de código, requisito claro, ou só documentação): o agente principal faz a tarefa diretamente.
- **Média** (três ou mais ficheiros de código, sem critérios de tarefa grande): o agente principal escreve o plano, delega a implementação no `implementer` e lança os reviewers obrigatórios.
- **Grande** (várias áreas, contratos de API, lógica partilhada entre redes, integrações externas, Supabase, segredos ou requisitos ambíguos): sugerir ao utilizador o fluxo `/metro-implement`, sem o iniciar por iniciativa própria. Se o utilizador recusar o fluxo, o plano precisa da sua aprovação.

Se a tarefa crescer e passar a cumprir um critério de tarefa grande, parar e avisar o utilizador antes de continuar.

Os reviewers a acionar dependem das áreas tocadas e estão definidos na mesma política.

## Testes e2e em cada alteração

Uma alteração que possa mudar o que o utilizador vê ou faz só está concluída quando os testes e2e a acompanham. Em tarefas de qualquer tamanho, seguir `.agents/policies/e2e-tests.md`:

1. antes de implementar, identificar os testes afetados com a tabela `Impacto das alterações`;
2. atualizar esses testes na mesma alteração;
3. no fim, ler o código dos testes e2e no conjunto e confirmar que corresponde ao projeto, sem correr a suite completa (`Verificação final`).

## Agentes especializados

Os agentes abaixo guardam conhecimento específico do MetroLiveTime:

- `planner`: planeamento read-only; devolve um plano no formato de `delegation.md`.
- `implementer`: executa um plano e corre as validações, sem criar commits. Usado em tarefas médias e no fluxo `/metro-implement`.
- `reviewer`: revisão read-only de correção, contratos, regressões, segurança e diferenças entre Lisboa e Porto.
- `integration_guardian`: revisão read-only de integrações externas, cache e segredos. Usar quando a alteração tocar em `apps/web/src/app/api`, `apps/web/src/server`, Supabase ou fornecedores externos.
- `test_auditor`: executa `pnpm test` e `pnpm check` e identifica lacunas de cobertura, sem alterar código.

Skills:

- `/metro-implement`: fluxo planner → aprovação do utilizador → implementer → reviewers.
- `/metro-quality-review`: revisão completa com os três reviewers em paralelo e consolidação dos findings.

Quando houver delegação, dar a cada agente uma tarefa delimitada, contexto suficiente e resultado esperado, e nunca permitir que agentes diferentes editem simultaneamente os mesmos ficheiros.

## Regras globais de segurança

- Nunca expor credenciais, tokens, chaves, sessões ou dados pessoais.
- Validar sempre dados provenientes de utilizadores, APIs, ficheiros ou serviços externos.
- Não executar comandos destrutivos, fazer deploy, fazer push, fazer merge ou alterar dados reais sem autorização explícita.
- Preservar alterações não relacionadas com a tarefa.
- Fazer apenas alterações necessárias, pequenas e fáceis de rever.
- Não criar commits diretamente na `main`.
- Não afirmar que uma tarefa foi validada, testada ou corrigida sem executar as verificações correspondentes.

## Resultado final

A resposta final deve ser curta e factual. Deve indicar:

- o que foi feito;
- que agentes foram utilizados e para quê, se algum;
- ficheiros principais alterados;
- validações executadas e respetivo resultado, incluindo a verificação final dos testes e2e quando for aplicável;
- o que não foi possível validar;
- limitações, riscos ou decisões importantes.

Quando não for possível concluir uma parte da tarefa, indicar claramente o motivo, sem esconder a limitação.
