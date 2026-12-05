# Política de code review

Estas regras orientam quem revê alterações no MetroLiveTime, seja o agente principal, seja um agente especializado.
A formatação, o TypeScript e o lint continuam a ser validados pelos comandos determinísticos do projeto.

## Fluxo de revisão

- Quando for pedida uma revisão de qualidade completa, aplicar `.claude/skills/metro-quality-review/SKILL.md`.
- Manter a revisão read-only e reportar apenas findings com localização e evidência verificável.

## Correção e regressões

- Preservar `apps/web/src/app/lib/metro/config.ts` como fonte das diferenças entre Lisboa e Porto.
- Não tratar os tempos estimados do Porto como dados em tempo real; verificar alterações comuns nas duas redes ou restringi-las explicitamente a uma delas.

## Desktop e mobile

- Em alterações de interface, verificar as regras e os breakpoints de `.agents/policies/responsive-ui.md` e confirmar que a validação nos viewports obrigatórios foi reportada.
- Em alterações visuais, verificar as superfícies, tokens e regras de contraste de `.agents/policies/design-system.md` e confirmar que `pnpm check:contrast` foi executado e reportado.

## Cobertura de comportamento

- Exigir testes para alterações de comportamento, incluindo o fluxo principal e os casos limite ou de erro relevantes.
- Não pedir testes para alterações exclusivamente documentais, de configuração interna ou já cobertas por testes equivalentes.
- Em alterações de interface ou de rotas, confirmar que os testes e2e foram atualizados no mesmo PR, segundo a secção "Revisão" de `.agents/policies/e2e-tests.md`.

## Integrações externas e segredos

- Nunca expor credenciais, sessões administrativas ou chaves Supabase em componentes cliente ou respostas públicas.
- Manter integrações externas em `apps/web/src/server/` ou nos Route Handlers apropriados, validar respostas antes de as usar e tratar explicitamente timeouts e falhas.
- Preservar a separação entre cache de dados públicos, erros e endpoints administrativos.

## Prioridades

- `P0`: risco crítico de segurança, perda de dados ou indisponibilidade generalizada.
- `P1`: bug provável, quebra de contrato ou regressão importante.
- `P2`: lacuna relevante de testes ou robustez.

Não elevar a prioridade apenas porque mais de um revisor reportou o mesmo problema.

## Idioma

- Escrever todos os findings, resumos e recomendações em português europeu.
- Manter nomes de ficheiros, símbolos, comandos e mensagens técnicas no idioma original.

## Formato da review

- Começar com um resumo curto e evitar parágrafos longos.
- Quando existirem vários findings, apresentar primeiro uma tabela com `Prioridade`, `Área`, `Localização` e `Problema`.
- Detalhar depois cada finding com prioridade, ficheiro e linha, comportamento atual, impacto, evidência ou reprodução e correção recomendada.
- Ordenar por prioridade, consolidar duplicados e terminar com as validações executadas e limitações relevantes.
- Quando não existirem problemas e for publicada uma resposta textual, escrever apenas `Sem findings`.

## Findings de agentes especializados

Os agentes de `.claude/agents/` devolvem findings ao agente principal, que os valida e consolida. Cada finding indica:

- prioridade e título curto;
- ficheiro e linha;
- comportamento atual;
- impacto;
- evidência ou passos de reprodução;
- correção recomendada, sem implementação.

Omitir suspeitas e riscos teóricos sem um caminho concreto no código. Se não existirem problemas, responder `Sem findings` e registar as limitações relevantes da análise.
