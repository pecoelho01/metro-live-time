import { createHash, timingSafeEqual } from "node:crypto";

const MINIMUM_SECRET_LENGTH = 32;

export function hasValidCronSecret(
  request: Request,
  configuredSecret = process.env.SERVICE_STATUS_CRON_SECRET,
): boolean {
  const receivedSecret = request.headers.get("x-cron-secret");
  if (!receivedSecret || !configuredSecret || configuredSecret.length < MINIMUM_SECRET_LENGTH) {
    return false;
  }

  // Os digests têm sempre o mesmo tamanho, o que permite comparar em tempo constante.
  return timingSafeEqual(sha256(receivedSecret), sha256(configuredSecret));
}

function sha256(secret: string): Buffer {
  return createHash("sha256").update(secret).digest();
}
