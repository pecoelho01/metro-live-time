import { expect, failOnUnexpectedProblems, isCancelledPrefetchError, test } from "./test";

/** Devolve os problemas e esvazia a lista, para o próprio teste não falhar por os ter provocado. */
function takeProblems(unexpectedProblems: string[]) {
  return unexpectedProblems.splice(0);
}

test.describe("falhas automáticas", () => {
  test("deteta um pedido à API sem mock", async ({ page, unexpectedProblems }) => {
    await page.goto("/privacidade");

    await page.evaluate(() => fetch("/api/nao-existe"));

    expect(takeProblems(unexpectedProblems)).toEqual(["Pedido sem mock: GET /api/nao-existe"]);
  });

  test("deteta um erro num temporizador, apesar do relógio fixo", async ({ page, unexpectedProblems }) => {
    await page.goto("/privacidade");

    await page.evaluate(() => { setTimeout(() => { throw new Error("erro no temporizador"); }, 0); });

    await expect.poll(() => unexpectedProblems).toEqual(["Erro de JavaScript não tratado: erro no temporizador"]);
    takeProblems(unexpectedProblems);
  });

  test("deteta uma promessa rejeitada sem tratamento", async ({ page, unexpectedProblems }) => {
    await page.goto("/privacidade");

    await page.evaluate(() => { void Promise.reject(new Error("promessa rejeitada")); });

    await expect.poll(() => unexpectedProblems).toEqual(["Erro de JavaScript não tratado: promessa rejeitada"]);
    takeProblems(unexpectedProblems);
  });

  test("um problema falha o teste mesmo quando se espera uma falha (test.fail)", () => {
    const expectedFailure: Parameters<typeof failOnUnexpectedProblems>[1] = { expectedStatus: "failed" };

    expect(() => failOnUnexpectedProblems(["Pedido sem mock: GET /api/nao-existe"], expectedFailure))
      .toThrow("Pedido sem mock: GET /api/nao-existe");
    expect(expectedFailure.expectedStatus).toBe("passed");
  });

  test("sem problemas, mantém a falha esperada (test.fail)", () => {
    const expectedFailure: Parameters<typeof failOnUnexpectedProblems>[1] = { expectedStatus: "failed" };

    failOnUnexpectedProblems([], expectedFailure);

    expect(expectedFailure.expectedStatus).toBe("failed");
  });

  test("ignora só os prefetches cancelados pelo WebKit, e não outros pedidos bloqueados", () => {
    expect(isCancelledPrefetchError("/127.0.0.1:3100/lisboa/mapa?_rsc=abc123 due to access control checks.")).toBe(true);
    expect(isCancelledPrefetchError("/127.0.0.1:3100/api/status due to access control checks.")).toBe(false);
    expect(isCancelledPrefetchError("/exemplo.pt/lisboa?_rsc=abc123 due to access control checks.")).toBe(false);
  });

  test.describe("com um erro permitido", () => {
    // Os erros são provocados pelo próprio teste, para confirmar que só a mensagem indicada é ignorada.
    test.use({ allowedPageError: /erro permitido/ });

    test("ignora só o erro permitido", async ({ page, unexpectedProblems }) => {
      await page.goto("/privacidade");

      // O segundo erro só é lançado depois do primeiro: quando chega, o permitido já foi avaliado.
      await page.evaluate(() => {
        setTimeout(() => {
          setTimeout(() => { throw new Error("outro erro"); }, 0);
          throw new Error("erro permitido");
        }, 0);
      });

      await expect.poll(() => unexpectedProblems).toEqual(["Erro de JavaScript não tratado: outro erro"]);
      takeProblems(unexpectedProblems);
    });
  });
});
