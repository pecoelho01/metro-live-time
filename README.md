# MetroLiveTime

MetroLiveTime é uma aplicação web Next.js para consultar os próximos metros,
acompanhar o estado das linhas e planear viagens nas redes de Lisboa e do Porto.

## Funcionalidades

- Tempos em tempo real no Metro de Lisboa.
- Horários estimados no Metro do Porto.
- Pesquisa de estações, favoritos agrupados e estação mais próxima.
- Estado das linhas e histórico global de interrupções.
- Alertas Web Push por linha no site/PWA, mesmo quando o site está fechado.
- Planeador de viagens com Google Places Autocomplete, fallback local de
  estações e acessos recomendados.
- Mapa da rede com comboios em circulação.
- Informação de localização, acessibilidade e elevadores.
- Tema claro/escuro e instalação como PWA.
- Diagnóstico administrativo protegido por PIN.

## Tecnologias

- Next.js com App Router.
- React e TypeScript.
- Route Handlers para as APIs web.
- Vitest para testes unitários.
- Supabase para o histórico global de interrupções.
- Deploy preparado para Vercel.

## Favoritos

Os favoritos são guardados localmente no browser e podem pertencer a vários
grupos. O formato antigo de lista plana é migrado automaticamente para
“Os meus favoritos”. A pesquisa continua disponível mesmo quando existem
favoritos. A reordenação manual de grupos e estações fica preparada para uma
segunda fase; nesta versão é preservada a ordem de criação.

## Requisitos

- Node.js 22.13 ou superior.
- pnpm 11 (versão fixada no campo `packageManager` do `package.json`).
- Credenciais da API do Metropolitano de Lisboa para os tempos reais.

## Instalação

```bash
pnpm run setup
```

Este comando instala as dependências e cria `apps/web/.env.local` a partir do
exemplo, caso ainda não exista. A configuração existente não é substituída.

Preenche apenas as variáveis necessárias no ficheiro criado.

## Desenvolvimento

```bash
pnpm dev
```

A aplicação fica disponível em `http://localhost:3000`.

### Auditoria de worktrees

Para identificar worktrees T3 antigas que podem estar a ocupar espaço:

```bash
pnpm worktrees:audit
```

O comando apenas gera um relatório. Uma worktree só é considerada candidata
quando está limpa, o respetivo commit já pertence a `main` e o último commit
tem pelo menos 30 dias. A worktree atual, worktrees bloqueadas, branches não
integradas e diretórios com alterações locais são preservados.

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

## Produção

```bash
pnpm build
pnpm start
```

## Verificação

```bash
pnpm check
pnpm test
```

`check` gera os tipos das rotas do Next.js, executa a validação TypeScript e
o ESLint. Os testes cobrem dados das redes, rotas de estação, sentidos dos
comboios, planeamento de viagens, sessões administrativas e normalização das
integrações.

`pnpm test:coverage` mostra a cobertura dos testes localmente.

### Checks dos pull requests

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

## Variáveis de ambiente

### Metro de Lisboa

```bash
METRO_CONSUMER_KEY=
METRO_CONSUMER_SECRET=
```

Para testes também pode ser usado um token temporário:

```bash
METRO_API_TOKEN=
```

### Histórico de interrupções

```bash
SUPABASE_URL=
SUPABASE_SECRET_KEY=
```

### Notificações Web Push

Gera uma única vez um par VAPID e mantém-no estável enquanto existirem
subscrições ativas:

```bash
pnpm dlx web-push generate-vapid-keys --json
```

Configura a chave pública no build do site e os três valores nos segredos da
Edge Function `monitor-interruptions`:

```bash
NEXT_PUBLIC_WEB_PUSH_VAPID_PUBLIC_KEY=
WEB_PUSH_VAPID_PUBLIC_KEY=
WEB_PUSH_VAPID_PRIVATE_KEY=
WEB_PUSH_VAPID_SUBJECT=mailto:contacto@example.com
```

`NEXT_PUBLIC_WEB_PUSH_VAPID_PUBLIC_KEY` e `WEB_PUSH_VAPID_PUBLIC_KEY` devem ter
o mesmo valor. A chave privada e o contacto VAPID nunca podem usar o prefixo
`NEXT_PUBLIC_`. Depois de alterar a chave pública, as subscrições existentes
têm de ser criadas novamente.

Web Push requer HTTPS, exceto em `localhost`, e um browser moderno com Push API,
Notifications API e service workers. No iPhone e iPad, o site tem de ser
adicionado ao ecrã principal e as notificações ativadas a partir da PWA
instalada; uma aba normal do browser não é suficiente. Os alertas de circulação
estão disponíveis apenas para Lisboa enquanto o Porto não fornecer estado em
tempo real. Por segurança, o backend aceita apenas endpoints dos serviços Push
da Google/FCM, Mozilla, Apple e Microsoft/WNS; outros serviços exigem uma
alteração explícita da allowlist e dos respetivos testes.

Para validar manualmente:

1. Abre `/lisboa/definicoes` através de HTTPS sem uma permissão anterior.
2. Confirma que a página não pede permissão ao carregar e ativa o controlo de
   notificações por ação explícita.
3. Seleciona uma linha e confirma que o sino correspondente em
   `/lisboa/linhas` fica ativo.
4. Num ambiente de teste, regista transições `problem_started` e
   `problem_resolved` e confirma a receção com o site fechado.
5. Clica na notificação e confirma que uma janela existente é focada ou que é
   aberta `/lisboa/linhas`.
6. Remove a subscrição nas Definições e confirma que o browser deixa de receber
   eventos.

### Pesquisa de destinos

```bash
GOOGLE_MAPS_API_KEY=
# Apenas em self-hosting atrás de um proxy confiável:
RATE_LIMIT_TRUSTED_IP_HEADER=x-real-ip
```

Ativa a **Places API (New)** no projeto Google Cloud e associa uma conta de
faturação. A chave é utilizada exclusivamente nos Route Handlers do servidor e
nunca deve ter o prefixo `NEXT_PUBLIC_`.

Na Vercel, os limites por cliente usam automaticamente o header protegido
`x-vercel-forwarded-for`. Em self-hosting, configura
`RATE_LIMIT_TRUSTED_IP_HEADER` apenas quando a aplicação estiver atrás de um
proxy confiável que substitua esse header e impeça acesso direto ao servidor.
Sem essa garantia, os pedidos usam o identificador conservador `unknown` e
partilham o mesmo limite.

Antes de publicar:

- restringe a chave à Places API (New);
- aplica uma restrição de IP quando a infraestrutura possuir endereços de saída
  estáveis;
- define quotas e alertas de orçamento no Google Cloud;
- mantém os limites por minuto dos endpoints da aplicação;
- consulta os termos específicos do Google Maps Platform aplicáveis ao Espaço
  Económico Europeu.

O autocomplete começa aos três caracteres, espera 450 ms entre alterações e
usa um token UUID por sessão. A confirmação pede apenas `id`, morada,
coordenadas e tipos, evitando campos de níveis de preço superiores. O conteúdo
Google Places não é guardado em cache. Sem esta variável, a pesquisa de
estações continua disponível localmente e a interface explica que a pesquisa
de outros locais não está configurada.

### Administração

```bash
ADMIN_STATUS_PIN=
ADMIN_SESSION_SECRET=
```

O PIN tem quatro dígitos. O segredo de sessão deve ter pelo menos 32 caracteres.

### Metadados

```bash
NEXT_PUBLIC_SITE_URL=https://dominio.example
```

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
│       │   │   ├── lib/            # Configuração global das redes
│       │   │   ├── styles/         # Fundação visual global
│       │   │   ├── ui/             # Componentes globais
│       │   │   └── api/            # Route Handlers web
│       │   └── server/             # Integrações, autenticação e serviços
│       ├── tests/                  # Testes Vitest, espelhando src/
│       ├── next.config.ts
│       ├── tsconfig.json
│       └── vitest.config.ts
├── supabase/                       # Migrações e monitor de interrupções
├── package.json                    # Coordenação do workspace
├── pnpm-workspace.yaml             # Workspaces e builds permitidos
└── pnpm-lock.yaml                  # Dependências do projeto
```

### Convenções de organização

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

## Rotas

- `/` — escolha da rede.
- `/lisboa` e `/porto` — estações e próximos metros.
- `/{rede}/estacoes/{slug}` — detalhe de estação; `{slug}` vem do nome (`marques-de-pombal`) e o código da estação (`MP`) devolve 404.
- `/{rede}/viagem` — planeador.
- `/{rede}/linhas` — estado das linhas.
- `/{rede}/mapa` — mapa da rede.
- `/{rede}/sobre` — informação do projeto.
- `/{rede}/definicoes` — preferências locais e alertas Web Push por linha.
- `/admin/status` — diagnóstico protegido.

### API web

- `POST /api/web/notifications` — regista ou sincroniza uma subscrição Web Push.
- `DELETE /api/web/notifications` — remove a subscrição anónima deste browser.

## Supabase

Os ficheiros em `supabase/` mantêm o histórico global de interrupções, as
subscrições Web Push e a fila de alertas da Edge Function que monitoriza
interrupções. Subscrições Web Push que devolvam HTTP 404 ou 410 são
desativadas; falhas temporárias são repetidas com leases e um limite de
tentativas. A função reutiliza `SUPABASE_URL`, a chave de servidor e
`CRON_SECRET`. O canal Web requer ainda os três segredos VAPID documentados
acima.

```bash
pnpm dlx --allow-build=supabase supabase login
pnpm dlx --allow-build=supabase supabase link --project-ref yqjizvzqpzkrxvlowpnq
pnpm dlx --allow-build=supabase supabase db push
pnpm dlx --allow-build=supabase supabase functions deploy monitor-interruptions
```

## Deploy

O projeto da Vercel usa `apps/web` como Root Directory, com a configuração em
`apps/web/vercel.json`. A Vercel instala as dependências do workspace pnpm a
partir da raiz do repositório, com base no `pnpm-lock.yaml`. Configura as
variáveis de ambiente no projeto e publica através do repositório GitHub ou da
Vercel CLI.

O `ignoreCommand` desse ficheiro salta o build quando, desde o último deploy com
sucesso da mesma branch, só mudaram ficheiros que não chegam à aplicação: tudo o
que está fora de `apps/web` (exceto o `package.json` e os `pnpm-*.yaml` da raiz)
e, dentro de `apps/web`, os testes, os `.md` e as configurações do Playwright, do
Vitest e do ESLint. O primeiro deploy de cada branch é sempre construído.

- Depois de alterar variáveis de ambiente na Vercel, faz Redeploy com a opção
  "Use project's Ignore Build Step" desmarcada; caso contrário, o build é saltado.
- Um novo ficheiro fora de `apps/web` que afete o build, como um `.npmrc` na raiz,
  tem de ser acrescentado ao comando.

## Nota

MetroLiveTime é um projeto independente. Não é uma aplicação oficial do
Metropolitano de Lisboa, do Metro do Porto ou de qualquer operador de
transporte.

A utilização da pesquisa de destinos está também sujeita aos Termos do Google
Maps Platform. O tratamento de dados das subscrições Web Push está descrito na
política de privacidade publicada em `/privacidade`.
