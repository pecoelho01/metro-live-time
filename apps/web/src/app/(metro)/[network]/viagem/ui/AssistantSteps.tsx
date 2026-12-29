"use client";

import { useState, type KeyboardEvent, type ReactNode } from "react";
import { tabForArrowKey } from "@/app/(metro)/[network]/lib/tabs";

type Assistant = "chatgpt" | "claude";

const ASSISTANT_NAMES: readonly Assistant[] = ["chatgpt", "claude"];

const ASSISTANTS: Record<Assistant, { label: string; steps: ReactNode[] }> = {
  chatgpt: {
    label: "ChatGPT",
    steps: [
      <>
        Abre <SettingsPageLink address="chatgpt.com/plugins" /> no browser, carrega em <strong>+</strong> e escolhe{" "}
        <strong>Add custom MCP server</strong>.
      </>,
      <>
        Escreve <strong>MetroLiveTime</strong> no nome, cola o endereço e escolhe <strong>No authentication</strong>.
      </>,
      <>
        Cria e instala o plugin. Na conversa, escreve <strong>@</strong> e escolhe MetroLiveTime.
      </>,
    ],
  },
  claude: {
    label: "Claude",
    steps: [
      <>
        Abre <SettingsPageLink address="claude.ai/customize/connectors" />, carrega em <strong>Add</strong> e escolhe{" "}
        <strong>Add custom connector</strong>.
      </>,
      <>
        Cola o endereço, escreve <strong>MetroLiveTime</strong> no nome, se for pedido, e carrega em{" "}
        <strong>Continue</strong>.
      </>,
      <>
        Mantém as opções detetadas, sem início de sessão, e carrega em <strong>Add</strong>.
      </>,
    ],
  },
};

function SettingsPageLink({ address }: { address: string }) {
  return (
    <a href={`https://${address}`} target="_blank" rel="noopener noreferrer">
      <strong>{address}</strong>
    </a>
  );
}

export function AssistantSteps() {
  const [activeAssistant, setActiveAssistant] = useState<Assistant>("chatgpt");

  function handleTabKeyDown(event: KeyboardEvent<HTMLButtonElement>) {
    const nextAssistant = tabForArrowKey(event, ASSISTANT_NAMES, activeAssistant);
    if (!nextAssistant) return;

    event.preventDefault();
    setActiveAssistant(nextAssistant);
    document.getElementById(`assistant-tab-${nextAssistant}`)?.focus();
  }

  return (
    <>
      <div className="assistant-tabs" role="tablist" aria-label="Assistente de IA">
        {ASSISTANT_NAMES.map((name) => {
          const active = name === activeAssistant;

          return (
            <button
              id={`assistant-tab-${name}`}
              className={active ? "active" : ""}
              type="button"
              role="tab"
              aria-selected={active}
              aria-controls={`assistant-panel-${name}`}
              tabIndex={active ? 0 : -1}
              key={name}
              onClick={() => setActiveAssistant(name)}
              onKeyDown={handleTabKeyDown}
            >
              {ASSISTANTS[name].label}
            </button>
          );
        })}
      </div>

      {ASSISTANT_NAMES.map((name) => (
        <div
          id={`assistant-panel-${name}`}
          role="tabpanel"
          aria-labelledby={`assistant-tab-${name}`}
          hidden={name !== activeAssistant}
          key={name}
        >
          <ol>
            {ASSISTANTS[name].steps.map((step, index) => <li key={index}>{step}</li>)}
          </ol>
        </div>
      ))}

      <p>Os nomes dos menus podem mudar consoante o plano e a versão.</p>
    </>
  );
}
