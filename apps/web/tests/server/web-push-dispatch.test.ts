import { describe, expect, it, vi } from "vitest";
import {
  createWebPushNotificationPayload,
  dispatchPendingWebPushNotifications,
  hasValidSubscriptionKeys,
  isSupportedPushServiceEndpoint as isDispatcherPushServiceEndpoint,
  parseWebPushAttempts,
  webPushOutcomeForStatus,
  type ClaimedWebPushEvent,
  type WebPushAttemptResult,
  type WebPushDeliveryResult,
  type WebPushRecipient,
} from "../../../../supabase/functions/monitor-interruptions/web-push-dispatch";
import { isSupportedPushServiceEndpoint as isApiPushServiceEndpoint } from "@/server/features/web-push/web-push.mapper";

const recipients: WebPushRecipient[] = [
  recipient("123e4567-e89b-42d3-a456-426614174000"),
  recipient("223e4567-e89b-42d3-a456-426614174000"),
];
const notificationEvent: ClaimedWebPushEvent = {
  id: 81,
  network: "lisboa",
  line: "Azul",
  event: "problem_started",
  status_text: "Circulação condicionada",
  observed_at: "2026-08-26T10:00:00.000Z",
  recipients,
};

describe("dispatcher Web Push", () => {
  it.each([
    ["https://fcm.googleapis.com/wp/chrome-token", true],
    ["https://updates.push.services.mozilla.com/wpush/v2/firefox-token", true],
    ["https://web.push.apple.com/safari-token", true],
    ["https://db5p.notify.windows.com/w/?token=edge-token", true],
    ["https://attacker.example/push", false],
    ["https://fcm.googleapis.com.attacker.example/wp/token", false],
    ["https://fcm.googleapis.com/redirect/token", false],
    ["http://fcm.googleapis.com/wp/token", false],
    ["https://user:password@fcm.googleapis.com/wp/token", false],
    ["https://db5p.notify.windows.com/w/?token=id&redirect=1", false],
  ])("mantém a allowlist do API e dispatcher alinhada para %s", (endpoint, supported) => {
    const endpointUrl = new URL(endpoint);
    expect(isApiPushServiceEndpoint(endpointUrl)).toBe(supported);
    expect(isDispatcherPushServiceEndpoint(endpointUrl)).toBe(supported);
  });

  it("reclama um evento apenas uma vez em execuções concorrentes", async () => {
    let claimed = false;
    const claimEvent = vi.fn(async () => {
      if (claimed) return null;
      claimed = true;
      return notificationEvent;
    });
    const sendBatch = vi.fn().mockResolvedValue(successfulAttempts());
    const recordResult = vi.fn().mockResolvedValue(undefined);

    await expect(Promise.all([
      dispatchPendingWebPushNotifications(dependencies({ claimEvent, recordResult, sendBatch })),
      dispatchPendingWebPushNotifications(dependencies({ claimEvent, recordResult, sendBatch })),
    ])).resolves.toEqual(expect.arrayContaining([summary(0), summary(2)]));
    expect(sendBatch).toHaveBeenCalledOnce();
  });

  it("processa destinatários selecionados em lotes", async () => {
    const sendBatch = vi.fn()
      .mockResolvedValueOnce(successfulAttempts().slice(0, 1))
      .mockResolvedValueOnce(successfulAttempts().slice(1));
    const recordResult = vi.fn().mockResolvedValue(undefined);

    await expect(dispatchPendingWebPushNotifications(
      dependencies({ recordResult, sendBatch }),
      { batchSize: 1 },
    )).resolves.toEqual(summary(2));

    expect(recordResult).toHaveBeenNthCalledWith(1, 81, "claim-1", {
      successfulInstallationIds: [recipients[0].installation_id],
      invalidInstallationIds: [],
      temporaryInstallationIds: [],
      rejectedInstallationIds: [],
      error: null,
    });
  });

  it("não envia quando a linha não tem subscrições selecionadas", async () => {
    const eventWithoutRecipients = { ...notificationEvent, recipients: [] };
    const sendBatch = vi.fn();
    const recordResult = vi.fn().mockResolvedValue(undefined);

    await expect(dispatchPendingWebPushNotifications(dependencies({
      claimEvent: vi.fn().mockResolvedValueOnce(eventWithoutRecipients).mockResolvedValue(null),
      recordResult,
      sendBatch,
    }))).resolves.toEqual(summary(0));

    expect(sendBatch).not.toHaveBeenCalled();
    expect(recordResult).toHaveBeenCalledWith(81, "claim-1", emptyDeliveryResult());
  });

  it("recusa um destinatário com endpoint não suportado e envia aos restantes", async () => {
    const sendBatch = vi.fn().mockResolvedValue([successfulAttempt(recipients[1].installation_id)]);
    const recordResult = vi.fn().mockResolvedValue(undefined);
    const mixedEvent = {
      ...notificationEvent,
      recipients: [{ ...recipients[0], endpoint: "https://attacker.example/push" }, recipients[1]],
    };

    await expect(dispatchPendingWebPushNotifications(dependencies({
      claimEvent: vi.fn().mockResolvedValueOnce(mixedEvent).mockResolvedValue(null),
      recordResult,
      sendBatch,
    }))).resolves.toEqual(summary(1, { "Web push recipient is invalid": 1 }));

    expect(sendBatch).toHaveBeenCalledWith(expect.anything(), [recipients[1]]);
    expect(recordResult).toHaveBeenNthCalledWith(1, 81, "claim-1", {
      ...emptyDeliveryResult(),
      rejectedInstallationIds: [recipients[0].installation_id],
      error: "Web push recipient is invalid",
    });
  });

  it("mantém falhas temporárias pendentes e permite retry", async () => {
    let pendingRecipients = [...recipients];
    const claimEvent = vi.fn(async () => (
      pendingRecipients.length > 0
        ? { ...notificationEvent, recipients: pendingRecipients }
        : null
    ));
    const recordResult = vi.fn(async (
      _id: number,
      _claim: string,
      result: WebPushDeliveryResult,
    ) => {
      const completed = new Set([
        ...result.successfulInstallationIds,
        ...result.invalidInstallationIds,
      ]);
      pendingRecipients = pendingRecipients.filter(({ installation_id }) => !completed.has(installation_id));
    });
    const sendBatch = vi.fn()
      .mockResolvedValueOnce([
        successfulAttempt(recipients[0].installation_id),
        temporaryAttempt(recipients[1].installation_id),
      ])
      .mockResolvedValueOnce([successfulAttempt(recipients[1].installation_id)]);

    await expect(dispatchPendingWebPushNotifications(
      dependencies({ claimEvent, recordResult, sendBatch }),
      { maxEvents: 1 },
    )).resolves.toEqual(summary(1, { "Web push HTTP 503": 1 }));
    await expect(dispatchPendingWebPushNotifications(
      dependencies({ claimEvent, recordResult, sendBatch }),
      { maxEvents: 1 },
    )).resolves.toEqual(summary(1));

    expect(sendBatch).toHaveBeenNthCalledWith(
      2,
      expect.objectContaining({ id: 81 }),
      [recipients[1]],
    );
  });

  it("continua os lotes e os eventos quando o envio de um lote falha, e devolve o erro", async () => {
    const claimEvent = vi.fn()
      .mockResolvedValueOnce(notificationEvent)
      .mockResolvedValueOnce({ ...notificationEvent, id: 82 })
      .mockResolvedValue(null);
    const recordResult = vi.fn().mockResolvedValue(undefined);
    const sendBatch = vi.fn(successfulBatch).mockRejectedValueOnce(new Error("Push service indisponível"));

    await expect(dispatchPendingWebPushNotifications(
      dependencies({ claimEvent, recordResult, sendBatch }),
      { batchSize: 1 },
    )).resolves.toEqual(summary(3, {}, ["Push service indisponível"]));

    expect(sendBatch).toHaveBeenCalledTimes(4);
    expect(recordResult).toHaveBeenCalledTimes(4);
    expect(recordResult).toHaveBeenNthCalledWith(1, 81, "claim-1", {
      ...emptyDeliveryResult(),
      temporaryInstallationIds: [recipients[0].installation_id],
      error: "Push service indisponível",
    });
  });

  it("não envia quando o registo dos destinatários recusados falha", async () => {
    const claimEvent = vi.fn().mockResolvedValue({
      ...notificationEvent,
      recipients: [{ ...recipients[0], endpoint: "https://push.example/id" }, recipients[1]],
    });
    const sendBatch = vi.fn();

    const result = await dispatchPendingWebPushNotifications(dependencies({
      claimEvent,
      recordResult: vi.fn().mockRejectedValue(new Error("Sem base de dados")),
      sendBatch,
    }));

    expect(result.systemErrors).toEqual(["Sem base de dados"]);
    expect(sendBatch).not.toHaveBeenCalled();
  });

  it("repete o registo de um resultado uma vez", async () => {
    const recordResult = vi.fn().mockResolvedValue(undefined).mockRejectedValueOnce(new Error("Sem base de dados"));

    await expect(dispatchPendingWebPushNotifications(
      dependencies({ recordResult, sendBatch: vi.fn().mockResolvedValue(successfulAttempts()) }),
    )).resolves.toEqual(summary(2));

    expect(recordResult).toHaveBeenCalledTimes(2);
    expect(recordResult.mock.calls[1]).toEqual(recordResult.mock.calls[0]);
  });

  it("para os lotes e os eventos quando o registo volta a falhar", async () => {
    const claimEvent = vi.fn().mockResolvedValue(notificationEvent);
    const recordResult = vi.fn().mockRejectedValue(new Error("Sem base de dados"));
    const sendBatch = vi.fn(successfulBatch);

    await expect(dispatchPendingWebPushNotifications(
      dependencies({ claimEvent, recordResult, sendBatch }),
      { batchSize: 1 },
    )).resolves.toEqual(summary(0, {}, ["Sem base de dados"]));

    expect(recordResult).toHaveBeenCalledTimes(2);
    expect(sendBatch).toHaveBeenCalledOnce();
    expect(claimEvent).toHaveBeenCalledOnce();
  });

  it("um evento inválido não impede os seguintes", async () => {
    const claimEvent = vi.fn()
      .mockResolvedValueOnce({ ...notificationEvent, line: "Roxa" })
      .mockResolvedValueOnce({ ...notificationEvent, id: 82 })
      .mockResolvedValue(null);
    const sendBatch = vi.fn().mockResolvedValue(successfulAttempts());

    await expect(dispatchPendingWebPushNotifications(
      dependencies({ claimEvent, recordResult: vi.fn().mockResolvedValue(undefined), sendBatch }),
    )).resolves.toEqual(summary(2, {}, ["Pending web push notification event is invalid"]));

    expect(sendBatch).toHaveBeenCalledOnce();
  });

  it("mantém o resumo quando a reclamação de um evento falha", async () => {
    const claimEvent = vi.fn()
      .mockResolvedValueOnce(notificationEvent)
      .mockRejectedValue(new Error("Sem base de dados"));

    await expect(dispatchPendingWebPushNotifications(dependencies({
      claimEvent,
      recordResult: vi.fn().mockResolvedValue(undefined),
      sendBatch: vi.fn().mockResolvedValue(successfulAttempts()),
    }))).resolves.toEqual(summary(2, {}, ["Sem base de dados"]));

    expect(claimEvent).toHaveBeenCalledTimes(2);
  });

  it("devolve no máximo 10 erros diferentes", async () => {
    let failureNumber = 0;
    const sendBatch = vi.fn(async () => {
      failureNumber += 1;
      throw new Error(`Falha ${Math.ceil(failureNumber / 2)}`);
    });

    const { systemErrors } = await dispatchPendingWebPushNotifications(dependencies({
      claimEvent: vi.fn().mockResolvedValue(notificationEvent),
      recordResult: vi.fn().mockResolvedValue(undefined),
      sendBatch,
    }), { maxEvents: 30 });

    expect(systemErrors).toEqual(Array.from({ length: 10 }, (_, index) => `Falha ${index + 1}`));
  });

  it("aceita um texto de estado com mais de 1000 caracteres", async () => {
    const longEvent = { ...notificationEvent, status_text: "a".repeat(1_500) };

    await expect(dispatchPendingWebPushNotifications(dependencies({
      claimEvent: vi.fn().mockResolvedValueOnce(longEvent).mockResolvedValue(null),
      recordResult: vi.fn().mockResolvedValue(undefined),
      sendBatch: vi.fn().mockResolvedValue(successfulAttempts()),
    }))).resolves.toEqual(summary(2));
  });

  it("não reclama mais eventos depois do limite de tempo, sem abandonar os já reclamados", async () => {
    let elapsed = 0;
    const claimEvent = vi.fn().mockResolvedValue(notificationEvent);
    const sendBatch = vi.fn(async (_event: ClaimedWebPushEvent, batch: WebPushRecipient[]) => {
      elapsed += 30_000;
      return batch.map(({ installation_id }) => successfulAttempt(installation_id));
    });

    await expect(dispatchPendingWebPushNotifications(
      dependencies({ claimEvent, recordResult: vi.fn().mockResolvedValue(undefined), sendBatch }),
      { batchSize: 1, now: () => elapsed },
    )).resolves.toEqual(summary(2));

    expect(claimEvent).toHaveBeenCalledOnce();
  });

  it.each([404, 410])("classifica HTTP %s como subscrição inválida", (status) => {
    expect(webPushOutcomeForStatus(status)).toBe("invalid");
    expect(parseWebPushAttempts([recipients[0]], [{
      installationId: recipients[0].installation_id,
      outcome: webPushOutcomeForStatus(status),
      error: null,
    }])).toEqual({
      successfulInstallationIds: [],
      invalidInstallationIds: [recipients[0].installation_id],
      temporaryInstallationIds: [],
      rejectedInstallationIds: [],
      error: null,
    });
  });

  it.each([406, 408, 425, 429, 500, 503, 302])("classifica HTTP %s como falha temporária", (status) => {
    expect(webPushOutcomeForStatus(status)).toBe("temporary");
  });

  it.each([400, 401, 403, 413])("classifica HTTP %s como pedido recusado", (status) => {
    expect(webPushOutcomeForStatus(status)).toBe("rejected");
  });

  it.each([200, 201])("classifica HTTP %s como sucesso", (status) => {
    expect(webPushOutcomeForStatus(status)).toBe("success");
  });

  it("regista respostas malformadas para retry", () => {
    expect(parseWebPushAttempts(recipients, [successfulAttempts()[0]])).toEqual({
      successfulInstallationIds: [],
      invalidInstallationIds: [],
      temporaryInstallationIds: recipients.map(({ installation_id }) => installation_id),
      rejectedInstallationIds: [],
      error: "Web push response is invalid",
    });
  });
});

describe("chaves das subscrições Web Push", () => {
  const publicKey = "BJxIebjoqe-gQB7z0G2teteLzWPoGW7s_oE6v7rJPlVMJIgFfAhO9kQDjkEn6POoWHaWoP7l-NklRYugmfdlwZI";
  const auth = "dK_uvhhIMt5wp8j_M2GkRQ";

  it("aceita um ponto P-256 não comprimido e um segredo de 16 bytes", async () => {
    await expect(hasValidSubscriptionKeys(publicKey, auth)).resolves.toBe(true);
  });

  it.each([
    ["ponto fora da curva", "BJxIebjoqe-gQB7z0G2teteLzWPoGW7s_oE6v7rJPlVMJIgFfAhO9kQDjkEn6POoWHaWoP7l-NklRYugmfdlwZM", auth],
    ["ponto comprimido", "ApxIebjoqe-gQB7z0G2teteLzWPoGW7s_oE6v7rJPlVM", auth],
    ["codificação inválida", "***", auth],
    ["segredo curto", publicKey, "a".repeat(20)],
    ["segredo longo", publicKey, "a".repeat(24)],
  ])("rejeita %s", async (_description, p256dh, secret) => {
    await expect(hasValidSubscriptionKeys(p256dh, secret)).resolves.toBe(false);
  });
});

describe("payloads Web Push", () => {
  it("descreve o início de um problema", () => {
    expect(createWebPushNotificationPayload(notificationEvent)).toMatchObject({
      title: "Problemas na Linha Azul",
      body: expect.stringContaining("Circulação condicionada"),
      event: "problem_started",
      tag: "metrolivetime:lisboa:Azul",
      url: "/lisboa/linhas",
    });
  });

  it("descreve a resolução de um problema", () => {
    expect(createWebPushNotificationPayload({
      ...notificationEvent,
      event: "problem_resolved",
      status_text: "ok",
    })).toMatchObject({
      title: "Linha Azul normalizada",
      body: "A circulação na Linha Azul já foi normalizada.",
      event: "problem_resolved",
    });
  });
});

function dependencies({
  claimEvent = vi.fn().mockResolvedValueOnce(notificationEvent).mockResolvedValue(null),
  recordResult,
  sendBatch,
}: {
  claimEvent?: (claimToken: string) => Promise<ClaimedWebPushEvent | null>;
  recordResult: (id: number, claimToken: string, result: WebPushDeliveryResult) => Promise<void>;
  sendBatch: (
    event: ClaimedWebPushEvent,
    batchRecipients: WebPushRecipient[],
  ) => Promise<WebPushAttemptResult[]>;
}) {
  let claimNumber = 0;
  return {
    claimEvent,
    createClaimToken: () => `claim-${claimNumber += 1}`,
    recordResult,
    sendBatch,
  };
}

function recipient(uuid: string): WebPushRecipient {
  return {
    installation_id: `web-${uuid}`,
    endpoint: `https://fcm.googleapis.com/fcm/send/${uuid}`,
    p256dh: "A".repeat(87),
    auth: "a".repeat(22),
    expiration_time: null,
  };
}

async function successfulBatch(_event: ClaimedWebPushEvent, batch: WebPushRecipient[]) {
  return batch.map(({ installation_id }) => successfulAttempt(installation_id));
}

function successfulAttempts(): WebPushAttemptResult[] {
  return recipients.map(({ installation_id }) => successfulAttempt(installation_id));
}

function successfulAttempt(installationId: string): WebPushAttemptResult {
  return { installationId, outcome: "success", error: null };
}

function temporaryAttempt(installationId: string): WebPushAttemptResult {
  return { installationId, outcome: "temporary", error: "Web push HTTP 503" };
}

function emptyDeliveryResult(): WebPushDeliveryResult {
  return {
    successfulInstallationIds: [],
    invalidInstallationIds: [],
    temporaryInstallationIds: [],
    rejectedInstallationIds: [],
    error: null,
  };
}

function summary(delivered: number, failures: Record<string, number> = {}, systemErrors: string[] = []) {
  return { delivered, failures, systemErrors };
}
