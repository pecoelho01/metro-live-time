import { describe, expect, it } from "vitest";
import { adminConfiguration, authenticatePin, createSessionCookie, hasValidSession, parseCookies} from "@/server/features/admin/admin-auth.service";
import { parseElevatorStatus } from "@/server/features/elevators/elevators.mapper";
import { normalizeLineBreakdown, safeCount } from "@/server/features/interruptions/interruptions.mapper";

describe("serviços do servidor", () => {
  it("interpreta os elevadores do operador", () => {
    const html = `
      <div class="accordionElev__title"><div>Alameda</div></div>
      <tbody>
        <tr>
          <td></td>
          <td>1</td>
          <td>Átrio <br/> cais</td>
          <td><div><div>Operacional</div></div></td>
        </tr>
        <tr>
          <td></td>
          <td>2</td>
          <td>Rua - átrio</td>
          <td><div><div>Fora de serviço</div></div></td>
        </tr>
      </tbody>
    `;
    const result = parseElevatorStatus(html);
    expect(result.stations[0]).toMatchObject({
      name: "Alameda",
      total: 2,
      operational: 1,
      outOfService: 1,
      equipment: [
        {
          number: "1",
          location: "Átrio / cais",
          label: "Operacional",
          operational: true,
        },
        {
          number: "2",
          label: "Fora de serviço",
          operational: false,
        },
      ],
    });
  });

  it("assina e valida uma sessão administrativa", () => {
    const environment: NodeJS.ProcessEnv = {
      ...process.env,
      ADMIN_STATUS_PIN: "4826",
      ADMIN_SESSION_SECRET: "segredo-de-integracao-com-mais-de-trinta-e-dois-carateres",
    };
    const configuration = adminConfiguration(environment);
    expect(authenticatePin("4826", configuration)).toBe(true);
    expect(authenticatePin("0000", configuration)).toBe(false);

    const cookie = createSessionCookie(configuration, 1_000);
    const request = new Request("https://metrolivetime.pt/api/admin-auth", {
      headers: { cookie: cookie.split(";")[0] },
    });
    expect(hasValidSession(request, configuration, 2_000)).toBe(true);
    expect(parseCookies(cookie).metro_admin_session).toBeTruthy();
  });

  it("normaliza contagens do histórico", () => {
    expect(safeCount(-1)).toBe(0);
    expect(normalizeLineBreakdown({
      Azul: { last_24_hours: 1, last_7_days: 2, last_30_days: 3 },
    }).Azul).toEqual({ last24Hours: 1, last7Days: 2, last30Days: 3 });
  });
});
