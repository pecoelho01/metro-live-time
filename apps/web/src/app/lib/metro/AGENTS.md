# Configuração e dados das redes

Regras para `apps/web/src/app/lib/metro/`. Complementam `apps/web/AGENTS.md`.
Ler `.agents/domain/metro-networks.md` antes de alterar esta pasta.

## Ficheiros

- `config.ts`: configuração de cada rede e funções de acesso (`getNetworkById`, `getNetworkBySlug`, `getNetworks`).
- `types.ts`: `NetworkConfig`, `NetworkId`, `NetworkSlug` e `Station`.
- `lisbon/data.ts` e `porto/data.ts`: dados estáticos de estações, linhas, coordenadas, rotas, terminais e intervalos.
- `lisbon/tracks.ts`: traçado real das linhas de Lisboa e paragem de cada estação, usados pelo mapa 3D. Gerado a partir do OpenStreetMap.
- `routing.ts`: conversão entre estações e slugs de URL (`stationSlug`, `stationFromSlug`). Só os slugs de `stationSlug` são endereços válidos; os códigos de estação devolvem 404.
- `line-status.ts`: validação da resposta do estado das linhas de Lisboa, usada pelo servidor e pelo cliente. Basta uma linha com estado para a resposta ser válida.
- `waiting.ts`: validação da resposta de tempos de espera e filtro dos registos de uma estação, usados pelo servidor e pelo cliente. A resposta de toda a rede tem de ser filtrada antes de `createDepartureGroups`, que não separa estações. O campo `isClosed` indica que o Metro tem a circulação encerrada (ver `.agents/domain/metro-networks.md`).

## Regras

- Manter `config.ts` como a única fonte das diferenças entre redes; não duplicar estas diferenças noutras pastas.
- Ao acrescentar um campo a `NetworkConfig`, preenchê-lo para as duas redes.
- Os dados estáticos devem manter-se consistentes entre si: cada código de estação usado em `lineRoutes`, `lineTerminals` e `coordinates` tem de existir em `stations`, e cada linha tem de existir em `lineClass`.
- Uma alteração a `lineRoutes` de Lisboa obriga a atualizar o traçado em `lisbon/tracks.ts`: cada estação de cada linha precisa de uma paragem que seja um vértice do traçado, na ordem da rota.
- Não alterar códigos de estação nem slugs sem verificar URLs, favoritos guardados e chamadas à API que dependam deles.
- Esta pasta é usada por componentes cliente: não importar código de `@/server` nem colocar aqui segredos ou chamadas a fornecedores externos.
