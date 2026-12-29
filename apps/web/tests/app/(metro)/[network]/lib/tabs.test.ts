import type { KeyboardEvent } from "react";
import { describe, expect, it } from "vitest";
import { tabForArrowKey } from "@/app/(metro)/[network]/lib/tabs";

// Com três separadores, avançar e recuar dão resultados diferentes.
const TABS = ["a", "b", "c"] as const;

function keyEvent(key: string, modifiers: Partial<KeyboardEvent> = {}) {
  return { key, altKey: false, ctrlKey: false, metaKey: false, shiftKey: false, ...modifiers } as KeyboardEvent;
}

describe("tabForArrowKey", () => {
  it.each([
    ["ArrowRight", "a", "b"],
    ["ArrowLeft", "b", "a"],
    ["ArrowRight", "c", "a"],
    ["ArrowLeft", "a", "c"],
  ] as const)("%s em %s passa para %s", (key, activeTab, expected) => {
    expect(tabForArrowKey(keyEvent(key), TABS, activeTab)).toBe(expected);
  });

  it("ignora as outras teclas", () => {
    expect(tabForArrowKey(keyEvent("Enter"), TABS, "a")).toBeNull();
  });

  it.each(["altKey", "ctrlKey", "metaKey", "shiftKey"])("ignora as setas com %s", (modifier) => {
    expect(tabForArrowKey(keyEvent("ArrowRight", { [modifier]: true }), TABS, "a")).toBeNull();
  });
});
