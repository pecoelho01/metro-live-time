# Configuração e deploy

Detalhe das variáveis de ambiente, dos serviços externos e da publicação. O
resumo está no [README](../README.md#variáveis-de-ambiente) e a lista completa em
[`apps/web/.env.example`](../apps/web/.env.example).

O planeador de viagens está em manutenção: a pesquisa de destinos descrita abaixo
só volta a ser usada pela interface quando for reposto.

## Metro de Lisboa

```bash
METRO_CONSUMER_KEY=
METRO_CONSUMER_SECRET=
```

Para testes também pode ser usado um token temporário:

```bash
METRO_API_TOKEN=
```

As mesmas credenciais servem a fonte alternativa do estado das linhas
(`estadoLinha/todos`), usada quando a fonte principal, que não as exige, falha.

## Histórico de interrupções

```bash
SUPABASE_URL=
SUPABASE_SECRET_KEY=
```

## Estado das fontes de dados

A cada 5 minutos, um job do pg_cron chama `POST /api/service-status/check`, que
mede os tempos de espera, o estado das linhas e os elevadores do Metro de Lisboa
e guarda o resultado no Supabase durante 90 dias. `GET /api/service-status` lê só
esse histórico. Sem medições há mais de 15 minutos (mais 1 de folga para a
duração da medição), o estado atual passa a `no_data`. Precisa das variáveis do [histórico de interrupções](#histórico-de-interrupções)
e de um segredo próprio:

```bash
SERVICE_STATUS_CRON_SECRET=
```

Gera o segredo com `openssl rand -hex 32`. Com menos de 32 caracteres, a rota
responde sempre 401. Para ativar a recolha, segue esta ordem:

1. Define `SERVICE_STATUS_CRON_SECRET` nas variáveis de Production da Vercel.
2. Cria no Vault do Supabase o segredo `service_status_cron_secret`, com o mesmo
   valor, por exemplo no SQL Editor:
   `select vault.create_secret('<valor>', 'service_status_cron_secret');`
3. Aplica as migrations com `supabase db push` (ver [Supabase](#supabase)).
4. Faz o deploy da app.

Entre os passos 3 e 4, o job já corre mas a rota ainda não existe: os pedidos
recebem 404 e nada é gravado. Sem o segredo no Vault, o job não envia pedidos.
As respostas recebidas ficam em `net._http_response`.

O job aponta para `https://metro-live-time.vercel.app`; outro domínio exige uma
migration nova. Para desligar a recolha:

```sql
select cron.unschedule('check-service-status');
```

## Notificações Web Push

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

Com as notificações ativas, o browser só volta a sincronizar ao carregar a página
quando as linhas ou a subscrição mudam, ou passadas 6 horas. Para forçar uma
sincronização, apaga a chave `metrolivetime.web-push.sync.v1` do `localStorage`
e recarrega a página.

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

## Pesquisa de destinos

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

## Administração

```bash
ADMIN_STATUS_PIN=
ADMIN_SESSION_SECRET=
```

O PIN tem quatro dígitos. O segredo de sessão deve ter pelo menos 32 caracteres.

## Metadados

```bash
NEXT_PUBLIC_SITE_URL=https://dominio.example
```

## Supabase

Os ficheiros em `supabase/` mantêm o histórico global de interrupções, o
[histórico do estado das fontes de dados](#estado-das-fontes-de-dados), as
subscrições Web Push e a fila de alertas da Edge Function que monitoriza
interrupções. Subscrições Web Push que devolvam HTTP 404 ou 410 são
desativadas; falhas temporárias são repetidas com leases e um limite de
tentativas. A função reutiliza `SUPABASE_URL`, a chave de servidor e
`CRON_SECRET`. O canal Web requer ainda os três segredos VAPID documentados
em [Notificações Web Push](#notificações-web-push).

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
