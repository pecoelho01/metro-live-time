import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { NetworkSwitchLink } from "@/app/(metro)/[network]/ui/NetworkSwitchLink";
import { getNetworkById } from "@/app/lib/metro/config";

describe("NetworkSwitchLink", () => {
  it.each([
    { networkId: "lisbon", label: "Lisboa" },
    { networkId: "porto", label: "Porto" },
  ] as const)("leva à escolha de rede e inclui o texto visível no nome ($label)", ({ networkId, label }) => {
    const markup = renderToStaticMarkup(
      <NetworkSwitchLink network={getNetworkById(networkId)} />,
    );

    expect(markup).toContain('href="/"');
    expect(markup).toContain(`aria-label="Rede atual: ${label} · Mudar de metro"`);
    expect(markup).toContain(`<span>${label} · Mudar</span>`);
  });
});
