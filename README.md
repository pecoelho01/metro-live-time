<div align="center">

<img src="apps/web/public/assets/apple-touch-icon.png" alt="" width="88">

# MetroLiveTime

**Próximos metros, estado das linhas e mapa em tempo real do Metro de Lisboa.**

[![Testes e2e](https://github.com/pecoelho01/metro-live-time/actions/workflows/e2e.yml/badge.svg?branch=main)](https://github.com/pecoelho01/metro-live-time/actions/workflows/e2e.yml)

[Abrir a aplicação](https://metro-live-time.vercel.app) · [Começar](#começar) · [Documentação](#documentação)

**Português** · [English](README.en.md)

<picture><source media="(prefers-color-scheme: dark)" srcset="docs/images/station-dark.webp"><img src="docs/images/station-light.webp" alt="Estação Marquês de Pombal com os próximos comboios em tempo real" width="860"></picture>

</div>

O MetroLiveTime é uma aplicação web instalável (PWA) que mostra quando chega o
próximo metro, sem conta nem registo.

## Estado das redes

| | Lisboa | Porto |
| --- | --- | --- |
| Disponibilidade | ✅ Disponível | 🚧 Em manutenção na página inicial |
| Tempos de espera | Tempo real, com estimativa se a API falhar | Estimados a partir de dados GTFS |
| Estado das linhas e interrupções | ✅ | — |
| Elevadores | ✅ | — |
| Alertas Web Push | ✅ | — |
| Planeador de viagens | 🚧 Em manutenção | 🚧 Em manutenção |

## Funcionalidades

| Funcionalidade | O que faz |
| --- | --- |
| **Próximos metros** | Três próximos comboios por sentido, com indicação de tempo real ou estimado |
| **Estações** | Pesquisa, estação mais próxima, localização e acessibilidade |
| **Favoritos** | Estações organizadas em grupos com ícone, cor e ordem à escolha, guardadas apenas no browser |
| **Estado das linhas** | Estado atual e interrupções nas últimas 24 horas, 7 dias e 30 dias |
| **Alertas** | Notificações por linha, mesmo com o site fechado |
| **Mapa** | Comboios em circulação, filtro por linha e detalhes de cada comboio |
| **Assistentes de IA** | [Servidor MCP](docs/mcp.md) para consultar tempos, estações e estado das linhas |
| **Aparência** | Tema claro, escuro ou do sistema e opacidade do vidro |

### Mapa em tempo real

<div align="center">

<picture><source media="(prefers-color-scheme: dark)" srcset="docs/images/map-dark.webp"><img src="docs/images/map-light.webp" alt="Mapa da rede de Lisboa com os comboios em circulação" width="860"></picture>

</div>

### No telemóvel

| Favoritos | Estado das linhas | Definições |
| :---: | :---: | :---: |
| <picture><source media="(prefers-color-scheme: dark)" srcset="docs/images/favorites-mobile-dark.webp"><img src="docs/images/favorites-mobile-light.webp" alt="Grupos de estações favoritas com os próximos tempos" width="250"></picture> | <picture><source media="(prefers-color-scheme: dark)" srcset="docs/images/lines-mobile-dark.webp"><img src="docs/images/lines-mobile-light.webp" alt="Estado das linhas, com a Linha Azul interrompida" width="250"></picture> | <picture><source media="(prefers-color-scheme: dark)" srcset="docs/images/settings-mobile-dark.webp"><img src="docs/images/settings-mobile-light.webp" alt="Definições de tema, vidro e notificações" width="250"></picture> |

<sub>Capturas com dados de exemplo. Mapa © contribuidores do <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>.</sub>

## Tecnologias

| Área | Tecnologia |
| --- | --- |
| Aplicação web e API | Next.js 16 (App Router), React 19, TypeScript |
| Histórico e alertas | Supabase (Postgres e Edge Functions), Web Push |
| Testes | Vitest, Testing Library, Playwright, axe |
| Alojamento | Vercel |

## Começar

Requisitos: **Node.js 22.22.2** ou superior e **pnpm 11**.

```bash
git clone https://github.com/pecoelho01/metro-live-time.git
cd metro-live-time
pnpm run setup
pnpm dev
```

O `setup` instala as dependências e cria `apps/web/.env.local`, sem substituir um
ficheiro existente. A aplicação fica em `http://localhost:3000`.

### Variáveis de ambiente

Preenche apenas as das funcionalidades que vais usar. Sem as credenciais do Metro,
os tempos de Lisboa são estimados.

| Funcionalidade | Variáveis |
| --- | --- |
| Tempos reais de Lisboa | `METRO_CONSUMER_KEY` e `METRO_CONSUMER_SECRET`, ou `METRO_API_TOKEN` |
| Histórico de interrupções | `SUPABASE_URL`, `SUPABASE_SECRET_KEY` |
| Notificações Web Push | `NEXT_PUBLIC_WEB_PUSH_VAPID_PUBLIC_KEY`, `WEB_PUSH_VAPID_PUBLIC_KEY`, `WEB_PUSH_VAPID_PRIVATE_KEY`, `WEB_PUSH_VAPID_SUBJECT` |
| Pesquisa de destinos (planeador) | `GOOGLE_MAPS_API_KEY` |
| Diagnóstico administrativo | `ADMIN_STATUS_PIN`, `ADMIN_SESSION_SECRET` |
| Metadados | `NEXT_PUBLIC_SITE_URL` |
| Self-hosting atrás de um proxy | `RATE_LIMIT_TRUSTED_IP_HEADER` |

Formatos, restrições e segurança: [Configuração e deploy](docs/configuracao.md).

### Comandos

| Comando | O que faz |
| --- | --- |
| `pnpm dev` | Servidor de desenvolvimento |
| `pnpm build` e `pnpm start` | Build e servidor de produção |
| `pnpm check` | Tipos e lint |
| `pnpm test` | Testes unitários |
| `pnpm test:coverage` | Testes unitários com cobertura |
| `pnpm test:e2e` | Testes e2e, depois de `pnpm build` |
| `pnpm check:contrast` | Contraste das cores da interface |

## Rotas

`{rede}` é `lisboa` ou `porto`.

| Rota | Página |
| --- | --- |
| `/` | Escolha da rede |
| `/{rede}` | Pesquisa, favoritos e próximos metros |
| `/{rede}/estacoes/{slug}` | Detalhe da estação, por exemplo `/lisboa/estacoes/marques-de-pombal` |
| `/{rede}/linhas` | Estado das linhas |
| `/{rede}/mapa` | Mapa da rede |
| `/{rede}/viagem` | Como ligar o ChatGPT ou o Claude para perguntar percursos (planeador em manutenção) |
| `/{rede}/definicoes` | Aparência e notificações |
| `/{rede}/sobre` | Informação do projeto |
| `/status` | Estado das fontes de dados do Metro de Lisboa |
| `/privacidade` e `/termos` | Informação legal |
| `/admin/status` | Diagnóstico protegido por PIN |
| `/mcp` | Servidor MCP, apenas `POST` |

## Documentação

| Documento | Conteúdo |
| --- | --- |
| [Configuração e deploy](docs/configuracao.md) | Variáveis, Web Push, Google Places, Supabase e Vercel |
| [Servidor MCP](docs/mcp.md) | Tools, ligação de clientes e limites |
| [Desenvolvimento](docs/desenvolvimento.md) | Estrutura, convenções, checks dos PRs e worktrees |
| [Testes e2e](apps/web/tests/e2e/README.md) | Organização, dispositivos, capturas e CI |

## Aviso

O MetroLiveTime é um projeto independente, criado por
[Pedro Coelho](https://github.com/pecoelho01). Não é uma aplicação oficial do
Metropolitano de Lisboa, do Metro do Porto ou de qualquer operador de transporte.

A pesquisa de destinos está sujeita aos Termos do Google Maps Platform. O
tratamento de dados está descrito na
[política de privacidade](https://metro-live-time.vercel.app/privacidade).
