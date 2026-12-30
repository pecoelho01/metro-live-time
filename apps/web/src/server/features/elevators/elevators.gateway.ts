import { createHttpError, requestText } from "@/server/http";

const ELEVATOR_STATUS_URL =
  "https://www.metrolisboa.pt/wp-admin/admin-ajax.php";

export class ElevatorsGateway {
  async fetchStatusPage(): Promise<string> {
    const response = await requestText(ELEVATOR_STATUS_URL, {
      method: "POST",
      headers: {
        accept: "text/html",
        "content-type": "application/x-www-form-urlencoded",
        "user-agent": "MetroLiveTime/1.0",
      },
      body: "action=estado_linha_ajax_2022_nova_action",
    });

    if (!response.ok) {
      throw createHttpError(
        `Estado dos elevadores indisponível: HTTP ${response.status}`,
        response.status,
        undefined,
        response.status,
      );
    }

    return response.text;
  }
}

export const elevatorsGateway = new ElevatorsGateway();
