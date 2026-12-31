<div align="center">

<img src="apps/web/public/assets/apple-touch-icon.png" alt="" width="88">

# MetroLiveTime

**Next trains, line status and a real-time map for the Lisbon Metro.**

[![E2E tests](https://github.com/pecoelho01/metro-live-time/actions/workflows/e2e.yml/badge.svg?branch=main)](https://github.com/pecoelho01/metro-live-time/actions/workflows/e2e.yml)

[Open the app](https://metro-live-time.vercel.app) · [Getting started](#getting-started) · [Documentation](#documentation)

[Português](README.md) · **English**

<picture><source media="(prefers-color-scheme: dark)" srcset="docs/images/station-dark.webp"><img src="docs/images/station-light.webp" alt="Marquês de Pombal station with the next trains in real time" width="860"></picture>

</div>

MetroLiveTime is an installable web app (PWA) that shows when the next metro
arrives, with no account or sign-up. The interface is in Portuguese.

## Network status

| | Lisbon | Porto |
| --- | --- | --- |
| Availability | ✅ Available | 🚧 Under maintenance on the home page |
| Waiting times | Real time, with estimates if the API fails | Estimated from GTFS data |
| Line status and disruptions | ✅ | — |
| Lifts | ✅ | — |
| Web Push alerts | ✅ | — |
| Journey planner | 🚧 Under maintenance | 🚧 Under maintenance |

## Features

| Feature | What it does |
| --- | --- |
| **Next trains** | The next three trains in each direction, labelled as real time or estimated |
| **Stations** | Search, nearest station, location and accessibility |
| **Favourites** | Stations organised in groups, stored only in the browser |
| **Line status** | Current status and disruptions over the last 24 hours, 7 days and 30 days |
| **Alerts** | Notifications for each line, even when the site is closed |
| **Map** | Trains in service, a line filter and details for each train |
| **AI assistants** | [MCP server](docs/mcp.md) to look up times, stations and line status |
| **Appearance** | Light, dark or system theme, and glass opacity |

### Real-time map

<div align="center">

<picture><source media="(prefers-color-scheme: dark)" srcset="docs/images/map-dark.webp"><img src="docs/images/map-light.webp" alt="Lisbon network map with the trains in service" width="860"></picture>

</div>

### On mobile

| Favourites | Line status | Settings |
| :---: | :---: | :---: |
| <picture><source media="(prefers-color-scheme: dark)" srcset="docs/images/favorites-mobile-dark.webp"><img src="docs/images/favorites-mobile-light.webp" alt="Groups of favourite stations with the next times" width="250"></picture> | <picture><source media="(prefers-color-scheme: dark)" srcset="docs/images/lines-mobile-dark.webp"><img src="docs/images/lines-mobile-light.webp" alt="Line status, with the Blue line disrupted" width="250"></picture> | <picture><source media="(prefers-color-scheme: dark)" srcset="docs/images/settings-mobile-dark.webp"><img src="docs/images/settings-mobile-light.webp" alt="Theme, glass and notification settings" width="250"></picture> |

<sub>Screenshots use sample data. Map © <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors.</sub>

## Tech stack

| Area | Technology |
| --- | --- |
| Web app and API | Next.js 16 (App Router), React 19, TypeScript |
| History and alerts | Supabase (Postgres and Edge Functions), Web Push |
| Tests | Vitest, Testing Library, Playwright, axe |
| Hosting | Vercel |

## Getting started

Requirements: **Node.js 22.22.2** or later and **pnpm 11**.

```bash
git clone https://github.com/pecoelho01/metro-live-time.git
cd metro-live-time
pnpm run setup
pnpm dev
```

`setup` installs the dependencies and creates `apps/web/.env.local` without
replacing an existing file. The app runs at `http://localhost:3000`.

### Environment variables

Fill in only the ones for the features you will use. Without the Metro credentials,
Lisbon times are estimated.

| Feature | Variables |
| --- | --- |
| Lisbon real-time data | `METRO_CONSUMER_KEY` and `METRO_CONSUMER_SECRET`, or `METRO_API_TOKEN` |
| Disruption history | `SUPABASE_URL`, `SUPABASE_SECRET_KEY` |
| Web Push notifications | `NEXT_PUBLIC_WEB_PUSH_VAPID_PUBLIC_KEY`, `WEB_PUSH_VAPID_PUBLIC_KEY`, `WEB_PUSH_VAPID_PRIVATE_KEY`, `WEB_PUSH_VAPID_SUBJECT` |
| Destination search (planner) | `GOOGLE_MAPS_API_KEY` |
| Admin diagnostics | `ADMIN_STATUS_PIN`, `ADMIN_SESSION_SECRET` |
| Metadata | `NEXT_PUBLIC_SITE_URL` |
| Self-hosting behind a proxy | `RATE_LIMIT_TRUSTED_IP_HEADER` |

Formats, restrictions and security: [Configuration and deployment](docs/configuracao.md) (in Portuguese).

### Commands

| Command | What it does |
| --- | --- |
| `pnpm dev` | Development server |
| `pnpm build` and `pnpm start` | Production build and server |
| `pnpm check` | Types and lint |
| `pnpm test` | Unit tests |
| `pnpm test:coverage` | Unit tests with coverage |
| `pnpm test:e2e` | E2E tests, after `pnpm build` |
| `pnpm check:contrast` | Colour contrast of the interface |

## Routes

`{network}` is `lisboa` or `porto`.

| Route | Page |
| --- | --- |
| `/` | Network choice |
| `/{network}` | Search, favourites and next trains |
| `/{network}/estacoes/{slug}` | Station details, for example `/lisboa/estacoes/marques-de-pombal` |
| `/{network}/linhas` | Line status |
| `/{network}/mapa` | Network map |
| `/{network}/viagem` | How to connect ChatGPT or Claude to ask for routes (journey planner under maintenance) |
| `/{network}/definicoes` | Appearance and notifications |
| `/{network}/sobre` | About the project |
| `/status` | Status of the Lisbon Metro data sources |
| `/privacidade` and `/termos` | Legal information |
| `/admin/status` | PIN-protected diagnostics |
| `/mcp` | MCP server, `POST` only |

## Documentation

The detailed documentation is in Portuguese.

| Document | Contents |
| --- | --- |
| [Configuration and deployment](docs/configuracao.md) | Variables, Web Push, Google Places, Supabase and Vercel |
| [MCP server](docs/mcp.md) | Tools, connecting clients and limits |
| [Development](docs/desenvolvimento.md) | Structure, conventions, PR checks and worktrees |
| [E2E tests](apps/web/tests/e2e/README.md) | Organisation, devices, screenshots and CI |

## Disclaimer

MetroLiveTime is an independent project created by
[Pedro Coelho](https://github.com/pecoelho01). It is not an official app of
Metropolitano de Lisboa, Metro do Porto or any other transport operator.

Destination search is subject to the Google Maps Platform Terms. Data processing
is described in the
[privacy policy](https://metro-live-time.vercel.app/privacidade) (in Portuguese).
