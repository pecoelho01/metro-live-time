export interface WebPushRecipient {
  installation_id: string;
  endpoint: string;
  p256dh: string;
  auth: string;
  expiration_time: string | null;
}

export interface ClaimedWebPushEvent {
  id: number;
  network: "lisboa";
  line: string;
  event: "problem_started" | "problem_resolved";
  status_text: string;
  observed_at: string;
  recipients: WebPushRecipient[];
}

export interface WebPushNotificationPayload {
  title: string;
  body: string;
  icon: string;
  network: "lisboa";
  line: string;
  event: "problem_started" | "problem_resolved";
  tag: string;
  url: string;
}

export interface WebPushAttemptResult {
  installationId: string;
  outcome: "success" | "invalid" | "temporary" | "rejected";
  error: string | null;
}

export interface WebPushDeliveryResult {
  successfulInstallationIds: string[];
  invalidInstallationIds: string[];
  temporaryInstallationIds: string[];
  rejectedInstallationIds: string[];
  error: string | null;
}

export interface WebPushDispatchSummary {
  delivered: number;
  failures: Record<string, number>;
  systemErrors: string[];
}

interface WebPushDispatcherDependencies {
  claimEvent: (claimToken: string) => Promise<ClaimedWebPushEvent | null>;
  createClaimToken: () => string;
  recordResult: (
    notificationId: number,
    claimToken: string,
    deliveryResult: WebPushDeliveryResult,
  ) => Promise<void>;
  sendBatch: (
    notificationEvent: ClaimedWebPushEvent,
    recipients: WebPushRecipient[],
  ) => Promise<WebPushAttemptResult[]>;
}

interface WebPushDispatcherOptions {
  batchSize?: number;
  maxEvents?: number;
  timeBudgetMs?: number;
  now?: () => number;
}

interface WebPushClaim {
  notificationEvent: ClaimedWebPushEvent;
  claimToken: string;
}

const SUPPORTED_LINES = new Set(["Azul", "Amarela", "Verde", "Vermelha"]);
const INSTALLATION_ID_PATTERN = /^web-[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const SUBSCRIPTION_KEY_PATTERN = /^[A-Za-z0-9_-]+$/;
// O 406 é usado pelo WNS para limitar o tráfego.
const RETRYABLE_STATUSES = new Set([406, 408, 425, 429]);
const MAXIMUM_SYSTEM_ERRORS = 10;

export async function dispatchPendingWebPushNotifications(
  dependencies: WebPushDispatcherDependencies,
  { batchSize = 25, maxEvents = 20, timeBudgetMs = 40_000, now = Date.now }: WebPushDispatcherOptions = {},
): Promise<WebPushDispatchSummary> {
  const summary: WebPushDispatchSummary = { delivered: 0, failures: {}, systemErrors: [] };
  const deadline = now() + timeBudgetMs;

  for (let eventIndex = 0; eventIndex < maxEvents && now() < deadline; eventIndex += 1) {
    const claimToken = dependencies.createClaimToken();
    let notificationEvent: ClaimedWebPushEvent | null;
    try {
      notificationEvent = await dependencies.claimEvent(claimToken);
    } catch (error) {
      addSystemError(summary, error);
      break;
    }
    if (!notificationEvent) break;

    const claim = { notificationEvent, claimToken };
    if (!await dispatchClaimedEvent(dependencies, claim, batchSize, summary)) break;
  }

  return summary;
}

/** Devolve false quando não é possível registar resultados e a execução deve parar. */
async function dispatchClaimedEvent(
  dependencies: WebPushDispatcherDependencies,
  claim: WebPushClaim,
  batchSize: number,
  summary: WebPushDispatchSummary,
): Promise<boolean> {
  try {
    validateClaimedWebPushEvent(claim.notificationEvent);
  } catch (error) {
    addSystemError(summary, error);
    return true;
  }

  const recipients = uniqueRecipients(claim.notificationEvent.recipients);
  const validRecipients = recipients.filter(isWebPushRecipient);
  const rejectedInstallationIds = recipients
    .filter((recipient) => !isWebPushRecipient(recipient))
    .map(({ installation_id }) => installation_id);

  if (recipients.length === 0 || rejectedInstallationIds.length > 0) {
    const error = rejectedInstallationIds.length > 0 ? "Web push recipient is invalid" : null;
    const deliveryResult = { ...emptyDeliveryResult(), rejectedInstallationIds, error };
    countFailures(summary, deliveryResult, []);
    if (!await tryRecordResult(dependencies, claim, deliveryResult, summary)) return false;
  }

  for (let offset = 0; offset < validRecipients.length; offset += batchSize) {
    const batchRecipients = validRecipients.slice(offset, offset + batchSize);
    if (!await dispatchBatch(dependencies, claim, batchRecipients, summary)) return false;
  }
  return true;
}

async function dispatchBatch(
  dependencies: WebPushDispatcherDependencies,
  claim: WebPushClaim,
  batchRecipients: WebPushRecipient[],
  summary: WebPushDispatchSummary,
): Promise<boolean> {
  let attempts: WebPushAttemptResult[];
  try {
    attempts = await dependencies.sendBatch(claim.notificationEvent, batchRecipients);
  } catch (error) {
    addSystemError(summary, error);
    const temporaryInstallationIds = batchRecipients.map(({ installation_id }) => installation_id);
    const failedResult = { ...emptyDeliveryResult(), temporaryInstallationIds, error: safeErrorMessage(error) };
    return tryRecordResult(dependencies, claim, failedResult, summary);
  }

  const deliveryResult = parseWebPushAttempts(batchRecipients, attempts);
  countFailures(summary, deliveryResult, attempts);
  if (!await tryRecordResult(dependencies, claim, deliveryResult, summary)) return false;
  summary.delivered += deliveryResult.successfulInstallationIds.length;
  return true;
}

async function tryRecordResult(
  dependencies: WebPushDispatcherDependencies,
  { notificationEvent, claimToken }: WebPushClaim,
  deliveryResult: WebPushDeliveryResult,
  summary: WebPushDispatchSummary,
): Promise<boolean> {
  function record() {
    return dependencies.recordResult(notificationEvent.id, claimToken, deliveryResult);
  }

  try {
    // Repetir é seguro: um registo já aplicado é ignorado pelo token.
    await record().catch(record);
    return true;
  } catch (error) {
    addSystemError(summary, error);
    return false;
  }
}

function addSystemError(summary: WebPushDispatchSummary, error: unknown): void {
  const message = safeErrorMessage(error);
  if (summary.systemErrors.length < MAXIMUM_SYSTEM_ERRORS && !summary.systemErrors.includes(message)) {
    summary.systemErrors.push(message);
  }
}

function countFailures(
  summary: WebPushDispatchSummary,
  deliveryResult: WebPushDeliveryResult,
  attempts: WebPushAttemptResult[],
): void {
  const errorsById = new Map(Array.isArray(attempts)
    ? attempts.map(({ installationId, error }) => [installationId, error])
    : []);
  const failedIds = [...deliveryResult.temporaryInstallationIds, ...deliveryResult.rejectedInstallationIds];
  for (const installationId of failedIds) {
    const message = errorsById.get(installationId) ?? deliveryResult.error ?? "Unknown web push error";
    summary.failures[message] = (summary.failures[message] ?? 0) + 1;
  }
}

export function createWebPushNotificationPayload(
  notificationEvent: ClaimedWebPushEvent,
): WebPushNotificationPayload {
  validateClaimedWebPushEvent(notificationEvent);
  const problemStarted = notificationEvent.event === "problem_started";
  const statusText = notificationEvent.status_text.trim().slice(0, 240);

  return {
    title: problemStarted
      ? `Problemas na Linha ${notificationEvent.line}`
      : `Linha ${notificationEvent.line} normalizada`,
    body: problemStarted
      ? `A Linha ${notificationEvent.line} está com problemas. ${statusText}`
      : `A circulação na Linha ${notificationEvent.line} já foi normalizada.`,
    icon: "/assets/favicon.svg",
    network: notificationEvent.network,
    line: notificationEvent.line,
    event: notificationEvent.event,
    tag: `metrolivetime:${notificationEvent.network}:${notificationEvent.line}`,
    url: `/${notificationEvent.network}/linhas`,
  };
}

export function parseWebPushAttempts(
  recipients: WebPushRecipient[],
  attempts: WebPushAttemptResult[],
): WebPushDeliveryResult {
  if (!Array.isArray(attempts) || attempts.length !== recipients.length) {
    return {
      successfulInstallationIds: [],
      invalidInstallationIds: [],
      temporaryInstallationIds: recipients.map(({ installation_id }) => installation_id),
      rejectedInstallationIds: [],
      error: "Web push response is invalid",
    };
  }

  const expectedIds = new Set(recipients.map(({ installation_id }) => installation_id));
  const attemptIds = attempts.map(({ installationId }) => installationId);
  if (new Set(attemptIds).size !== attempts.length || attemptIds.some((id) => !expectedIds.has(id))) {
    return {
      successfulInstallationIds: [],
      invalidInstallationIds: [],
      temporaryInstallationIds: [...expectedIds],
      rejectedInstallationIds: [],
      error: "Web push response recipients are invalid",
    };
  }

  const successfulInstallationIds: string[] = [];
  const invalidInstallationIds: string[] = [];
  const temporaryInstallationIds: string[] = [];
  const rejectedInstallationIds: string[] = [];
  const errors: string[] = [];

  for (const attempt of attempts) {
    if (attempt.outcome === "success") {
      successfulInstallationIds.push(attempt.installationId);
    } else if (attempt.outcome === "invalid") {
      invalidInstallationIds.push(attempt.installationId);
    } else if (attempt.outcome === "rejected") {
      rejectedInstallationIds.push(attempt.installationId);
      if (attempt.error) errors.push(attempt.error);
    } else if (attempt.outcome === "temporary") {
      temporaryInstallationIds.push(attempt.installationId);
      if (attempt.error) errors.push(attempt.error);
    } else {
      temporaryInstallationIds.push(attempt.installationId);
      errors.push("Web push response outcome is invalid");
    }
  }

  return {
    successfulInstallationIds,
    invalidInstallationIds,
    temporaryInstallationIds,
    rejectedInstallationIds,
    error: errors.length > 0 ? [...new Set(errors)].join("; ").slice(0, 500) : null,
  };
}

export function webPushOutcomeForStatus(status: number): WebPushAttemptResult["outcome"] {
  if (status >= 200 && status < 300) return "success";
  if (status === 404 || status === 410) return "invalid";
  if (RETRYABLE_STATUSES.has(status)) return "temporary";
  if (status >= 400 && status < 500) return "rejected";
  return "temporary";
}

export async function hasValidSubscriptionKeys(p256dh: string, auth: string): Promise<boolean> {
  const publicKey = decodeBase64Url(p256dh);
  if (publicKey?.length !== 65 || publicKey[0] !== 4 || decodeBase64Url(auth)?.length !== 16) return false;

  try {
    await crypto.subtle.importKey("raw", publicKey, { name: "ECDH", namedCurve: "P-256" }, false, []);
    return true;
  } catch (error) {
    if (error instanceof DOMException && error.name === "DataError") return false;
    throw error;
  }
}

export function decodeBase64Url(encoded: string): Uint8Array<ArrayBuffer> | null {
  if (!SUBSCRIPTION_KEY_PATTERN.test(encoded) || encoded.length % 4 === 1) return null;
  const padding = "=".repeat((4 - encoded.length % 4) % 4);
  const decoded = atob((encoded + padding).replace(/-/g, "+").replace(/_/g, "/"));
  return Uint8Array.from(decoded, (character) => character.charCodeAt(0));
}

function validateClaimedWebPushEvent(notificationEvent: ClaimedWebPushEvent): void {
  if (
    !notificationEvent
    || !Number.isInteger(notificationEvent.id)
    || notificationEvent.network !== "lisboa"
    || !SUPPORTED_LINES.has(notificationEvent.line)
    || !["problem_started", "problem_resolved"].includes(notificationEvent.event)
    || typeof notificationEvent.status_text !== "string"
    || !notificationEvent.status_text.trim()
    || typeof notificationEvent.observed_at !== "string"
    || !Number.isFinite(Date.parse(notificationEvent.observed_at))
    || !Array.isArray(notificationEvent.recipients)
    || notificationEvent.recipients.length > 500
  ) {
    throw new Error("Pending web push notification event is invalid");
  }
}

function isWebPushRecipient(recipient: unknown): recipient is WebPushRecipient {
  if (typeof recipient !== "object" || recipient === null || Array.isArray(recipient)) return false;
  const candidate = recipient as Partial<WebPushRecipient>;

  let endpoint: URL;
  try {
    endpoint = new URL(String(candidate.endpoint || ""));
  } catch {
    return false;
  }

  return typeof candidate.installation_id === "string"
    && INSTALLATION_ID_PATTERN.test(candidate.installation_id)
    && endpoint.toString().length <= 2_048
    && isSupportedPushServiceEndpoint(endpoint)
    && typeof candidate.p256dh === "string"
    && candidate.p256dh.length >= 64
    && candidate.p256dh.length <= 180
    && SUBSCRIPTION_KEY_PATTERN.test(candidate.p256dh)
    && typeof candidate.auth === "string"
    && candidate.auth.length >= 16
    && candidate.auth.length <= 180
    && SUBSCRIPTION_KEY_PATTERN.test(candidate.auth)
    && (candidate.expiration_time === null || (
      typeof candidate.expiration_time === "string"
      && Number.isFinite(Date.parse(candidate.expiration_time))
    ));
}

export function isSupportedPushServiceEndpoint(endpoint: URL): boolean {
  const hostname = endpoint.hostname.toLowerCase();
  if (
    endpoint.protocol !== "https:"
    || endpoint.username
    || endpoint.password
    || endpoint.hash
    || (endpoint.port && endpoint.port !== "443")
  ) {
    return false;
  }

  if (hostname === "fcm.googleapis.com") {
    return !endpoint.search && (
      hasPathToken(endpoint.pathname, "/fcm/send/")
      || hasPathToken(endpoint.pathname, "/wp/")
    );
  }
  if (
    hostname === "push.services.mozilla.com"
    || hostname === "updates.push.services.mozilla.com"
  ) {
    return !endpoint.search && hasPathToken(endpoint.pathname, "/wpush/");
  }
  if (hostname === "web.push.apple.com") {
    return !endpoint.search && endpoint.pathname.length > 1;
  }
  if (/^[a-z0-9-]+\.notify\.windows\.com$/.test(hostname)) {
    const searchParameters = [...endpoint.searchParams];
    return endpoint.pathname === "/w/"
      && searchParameters.length === 1
      && searchParameters[0][0] === "token"
      && searchParameters[0][1].length > 0;
  }
  return false;
}

function hasPathToken(pathname: string, prefix: string): boolean {
  return pathname.startsWith(prefix) && pathname.length > prefix.length;
}

function uniqueRecipients(recipients: WebPushRecipient[]): WebPushRecipient[] {
  const installationIds = new Set<string>();
  return recipients.filter((recipient) => {
    if (typeof recipient?.installation_id !== "string") return false;
    if (installationIds.has(recipient.installation_id)) return false;
    installationIds.add(recipient.installation_id);
    return true;
  });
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

function safeErrorMessage(error: unknown): string {
  return error instanceof Error ? error.message.slice(0, 500) : "Unknown web push error";
}
