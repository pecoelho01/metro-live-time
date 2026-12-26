// @vitest-environment jsdom

import { act, cleanup, renderHook } from "@testing-library/react";
import { renderToString } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { useIsMobileLayout } from "@/app/(metro)/[network]/home/hooks/useIsMobileLayout";

/** Simula o `matchMedia` do browser e permite mudar a largura do ecrã durante o teste. */
function stubScreenWidth(initialWidth: number) {
  let screenWidth = initialWidth;
  const mediaChanges = new EventTarget();
  const addEventListener = vi.fn(mediaChanges.addEventListener.bind(mediaChanges));
  const removeEventListener = vi.fn(mediaChanges.removeEventListener.bind(mediaChanges));

  vi.stubGlobal("matchMedia", (query: string) => {
    const maximumWidth = Number(/max-width: (\d+)px/.exec(query)?.[1]);
    return { matches: screenWidth <= maximumWidth, addEventListener, removeEventListener };
  });

  function resizeTo(width: number) {
    screenWidth = width;
    mediaChanges.dispatchEvent(new Event("change"));
  }

  return { resizeTo, addEventListener, removeEventListener };
}

function MobileLayoutLabel() {
  return useIsMobileLayout() ? "mobile" : "desktop";
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("largura de mobile", () => {
  it.each([
    { width: 390, isMobile: true },
    { width: 760, isMobile: true },
    { width: 761, isMobile: false },
    { width: 1280, isMobile: false },
  ])("com $width px devolve $isMobile", ({ width, isMobile }) => {
    stubScreenWidth(width);

    const { result } = renderHook(() => useIsMobileLayout());

    expect(result.current).toBe(isMobile);
  });

  it("acompanha as mudanças de largura e deixa de as ouvir ao desmontar", () => {
    const { resizeTo, addEventListener, removeEventListener } = stubScreenWidth(1280);
    const { result, unmount } = renderHook(() => useIsMobileLayout());

    act(() => resizeTo(390));
    expect(result.current).toBe(true);

    act(() => resizeTo(1280));
    expect(result.current).toBe(false);

    unmount();
    expect(removeEventListener).toHaveBeenCalledTimes(addEventListener.mock.calls.length);
  });

  it("no servidor assume desktop sem consultar o ecrã", () => {
    const { addEventListener } = stubScreenWidth(390);

    expect(renderToString(<MobileLayoutLabel />)).toBe("desktop");
    expect(addEventListener).not.toHaveBeenCalled();
  });
});
