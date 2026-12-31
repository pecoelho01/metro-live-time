import { describe, expect, it } from "vitest";
import { hasValidCronSecret } from "@/server/features/service-status/service-status-auth.service";

const SECRET = "a".repeat(32);

function requestWith(secret?: string) {
  const headers: HeadersInit = secret === undefined ? {} : { "x-cron-secret": secret };
  return new Request("https://app.test/api/service-status/check", { method: "POST", headers });
}

describe("segredo do cron", () => {
  it("aceita o segredo configurado", () => {
    expect(hasValidCronSecret(requestWith(SECRET), SECRET)).toBe(true);
  });

  it.each([
    ["sem cabeçalho", undefined, SECRET],
    ["com outro segredo", "b".repeat(32), SECRET],
    ["com um prefixo do segredo", SECRET.slice(1), SECRET],
    ["sem segredo configurado", SECRET, ""],
    ["com um segredo configurado curto", "curto", "curto"],
  ])("recusa um pedido %s", (_description, received, configured) => {
    expect(hasValidCronSecret(requestWith(received), configured)).toBe(false);
  });
});
