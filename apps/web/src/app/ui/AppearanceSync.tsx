"use client";

import { useEffect } from "react";
import { subscribeToAppearance } from "@/app/lib/appearance";

function ignoreChange() {}

/** Mantém o tema e a opacidade iguais aos dos outros separadores em qualquer página, não só nas Definições. */
export function AppearanceSync() {
  useEffect(() => subscribeToAppearance(ignoreChange), []);

  return null;
}
