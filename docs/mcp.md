# Servidor MCP

Assistentes de IA compatíveis com o
[Model Context Protocol](https://modelcontextprotocol.io) podem consultar o
MetroLiveTime em `https://metro-live-time.vercel.app/mcp`. O servidor é público,
só de leitura e sem autenticação.

## Tools

| Tool | O que devolve |
| --- | --- |
| `search_stations` | Até 20 estações por nome, parte do nome ou código |
| `get_station_times` | Três próximos comboios por direção |
| `get_line_stats` | Estado das linhas e interrupções nas últimas 24 horas, 7 e 30 dias |

- Em Lisboa, os tempos são reais (`source: "live"`) e passam a estimativas
  (`"estimated"`), com um aviso em `warnings`, quando não há dados da API do Metro.
- No Porto, os tempos são sempre estimados e não há estado das linhas nem
  histórico de interrupções.
- Quando um nome serve para estações das duas redes, como "Aeroporto", a resposta
  apresenta as opções e pede a rede ou o código.

## Ligar um cliente

A página `/{rede}/viagem` do site explica, passo a passo, como ligar o ChatGPT ou o
Claude.

Em clientes que aceitem servidores remotos, indica o endereço e escolhe a opção
sem autenticação. Nos que usam um ficheiro de configuração:

```json
{
  "mcpServers": {
    "metrolivetime": { "type": "http", "url": "https://metro-live-time.vercel.app/mcp" }
  }
}
```

## Limites

| Limite | Valor | Resposta |
| --- | --- | --- |
| Pedidos por cliente | 120 por minuto, em cada instância do servidor | `429` |
| Corpo de cada pedido | 32 KiB | `413` |
| Mensagens por pedido | Uma; batches JSON-RPC não são aceites | `400` |

O endpoint aceita apenas `POST` (Streamable HTTP, sem sessões). Em self-hosting,
o limite por cliente depende de `RATE_LIMIT_TRUSTED_IP_HEADER`, descrito em
[Configuração e deploy](configuracao.md#pesquisa-de-destinos).
