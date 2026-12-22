# Route Handlers

Regras para `apps/web/src/app/api/`. Complementam `apps/web/AGENTS.md` e `apps/web/src/server/AGENTS.md`.

## Responsabilidade

- O Route Handler é a camada HTTP: declara `export const runtime = "nodejs"`, lê e valida o `Request`, aplica validação de origem e rate limit, chama o service de `@/server/features/<feature>/` e constrói a `Response`.
- Não colocar aqui lógica de negócio, pedidos a fornecedores externos nem leitura de segredos; isso fica nos services e gateways.
- Envolver a lógica em `try/catch` e devolver erros com `errorResponse`.
- Exportar apenas os métodos HTTP e a configuração do Next.js (`runtime`, etc.); constantes e helpers ficam sem `export`.

```ts
import { lineStatusService } from "@/server/features/line-status/line-status.service";
import { errorResponse, jsonResponse } from "@/server/http";

export const runtime = "nodejs";

export async function GET(): Promise<Response> {
  try {
    return jsonResponse(await lineStatusService.getStatus(), {
      cacheControl: "public, max-age=15, s-maxage=15, stale-while-revalidate=30",
    });
  } catch (error) {
    return errorResponse(error);
  }
}
```

## Contratos

- Estes endpoints são usados pela interface; alterar o formato da resposta, os códigos de erro ou os parâmetros exige atualizar também quem os consome e os testes.
- Validar parâmetros de caminho, query string e corpo antes de os usar e responder `400` a pedidos inválidos.
- Para endpoints descontinuados, responder `410` com uma mensagem clara em vez de os remover sem aviso.

## Cache e endpoints administrativos

- Usar cache público apenas em respostas de sucesso com dados públicos; erros usam sempre `no-store`.
- Endpoints `admin-*` verificam a sessão com `hasValidSession` antes de qualquer outra operação e nunca usam cache público.
- Endpoints que escrevem dados aplicam validação de origem, rate limit e limite de tamanho do corpo.
