// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { StrictMode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { FavoriteGroupDialog } from "@/app/(metro)/[network]/home/ui/FavoriteGroupDialog";
import type { FavoriteGroup } from "@/app/(metro)/[network]/home/lib/favorite-groups";

const homeGroup: FavoriteGroup = { id: "home", name: "Casa", stationCodes: [] };
const defaultGroup: FavoriteGroup = { id: "my-favorites", name: "Os meus favoritos", stationCodes: [] };

// O jsdom não implementa o diálogo modal.
beforeEach(() => {
  HTMLDialogElement.prototype.showModal = function showModal() {
    this.open = true;
  };
  HTMLDialogElement.prototype.close = function close() {
    this.open = false;
  };
});

afterEach(() => cleanup());

function renderDialog(group: FavoriteGroup, position = 1) {
  const handlers = {
    onClose: vi.fn(),
    onRename: vi.fn(),
    onAppearanceChange: vi.fn(),
    onMove: vi.fn(),
    onRemove: vi.fn(),
  };
  const view = render(
    <StrictMode>
      <button id="opener" type="button">Lápis</button>
      <FavoriteGroupDialog
        group={group}
        position={position}
        groupCount={3}
        openerId="opener"
        sectionTitleId="title"
        pageFocusId="search"
        {...handlers}
      />
    </StrictMode>,
  );
  return { ...handlers, view };
}

describe("FavoriteGroupDialog", () => {
  it("abre como modal com o ícone e a cor do grupo escolhidos", () => {
    renderDialog(homeGroup);

    expect(screen.getByRole("dialog", { name: "Editar grupo" })).toHaveProperty("open", true);
    expect(screen.getByRole("radio", { name: "Estrela" })).toHaveProperty("checked", true);
    expect(screen.getByRole("radio", { name: "Sem cor" })).toHaveProperty("checked", true);
  });

  it("repõe o nome que o grupo tinha quando o campo fica vazio e grava o que se escrever a seguir", () => {
    const { onRename } = renderDialog(homeGroup);
    const nameInput = screen.getByRole("textbox", { name: "Nome" });

    for (const typedName of ["Cas", "Ca", "C", ""]) fireEvent.change(nameInput, { target: { value: typedName } });

    expect(onRename.mock.calls).toEqual([["home", "Cas"], ["home", "Ca"], ["home", "C"], ["home", "Casa"]]);
    expect(nameInput.getAttribute("aria-invalid")).toBe("true");
    expect(screen.getByText("O grupo precisa de um nome.").id).toBe(nameInput.getAttribute("aria-describedby"));

    fireEvent.change(nameInput, { target: { value: "Trabalho" } });
    expect(onRename).toHaveBeenLastCalledWith("home", "Trabalho");
  });

  it("aplica logo o ícone, a cor e a ordem", () => {
    const { onAppearanceChange, onMove } = renderDialog({ ...homeGroup, color: "pink" }, 2);

    fireEvent.click(screen.getByRole("radio", { name: "Ginásio" }));
    fireEvent.click(screen.getByRole("radio", { name: "Sem cor" }));
    fireEvent.click(screen.getByRole("button", { name: "Subir" }));
    fireEvent.click(screen.getByRole("button", { name: "Descer" }));

    expect(onAppearanceChange.mock.calls).toEqual([["home", { icon: "gym" }], ["home", { color: null }]]);
    expect(onMove.mock.calls).toEqual([["home", "up"], ["home", "down"]]);
    expect(screen.getByRole("status").textContent).toBe("Posição 2 de 3");
  });

  it.each([{ position: 1, button: "Subir" }, { position: 3, button: "Descer" }])(
    "na posição $position, $button fica sem ação mas continua focável",
    ({ position, button }) => {
      const { onMove } = renderDialog(homeGroup, position);
      const moveButton = screen.getByRole("button", { name: button });

      fireEvent.click(moveButton);

      expect(moveButton.getAttribute("aria-disabled")).toBe("true");
      expect(moveButton).toHaveProperty("disabled", false);
      expect(onMove).not.toHaveBeenCalled();
    },
  );

  it("não deixa mudar o nome nem eliminar o grupo por defeito", () => {
    renderDialog(defaultGroup);

    expect(screen.getByRole("textbox", { name: "Nome" })).toHaveProperty("disabled", true);
    expect(screen.getByText("Este grupo não pode mudar de nome nem ser eliminado.")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Eliminar grupo" })).toBeNull();
  });

  it("elimina o grupo e fecha", () => {
    const { onRemove, onClose } = renderDialog(homeGroup);

    fireEvent.click(screen.getByRole("button", { name: "Eliminar grupo" }));

    expect(onRemove).toHaveBeenCalledWith("home");
    expect(onClose).toHaveBeenCalled();
  });

  it("fecha com o X, o Enter e o toque no fundo, mas não com um toque no conteúdo", () => {
    const { onClose } = renderDialog(homeGroup);

    fireEvent.click(screen.getByRole("heading", { name: "Editar grupo" }));
    expect(onClose).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole("button", { name: "Fechar" }));
    fireEvent.keyDown(screen.getByRole("textbox", { name: "Nome" }), { key: "Enter" });
    fireEvent.pointerDown(screen.getByRole("dialog"));
    fireEvent.click(screen.getByRole("dialog"));
    expect(onClose).toHaveBeenCalledTimes(3);
  });

  it("não fecha ao arrastar do campo para o fundo", () => {
    const { onClose } = renderDialog(homeGroup);
    const dialog = screen.getByRole("dialog");

    // O browser dá o `click` ao antepassado comum do princípio e do fim do arrasto.
    fireEvent.pointerDown(screen.getByRole("textbox", { name: "Nome" }));
    fireEvent.click(dialog);
    expect(onClose).not.toHaveBeenCalled();

    fireEvent.pointerDown(dialog);
    fireEvent.click(dialog);
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("ignora um `close` atrasado com o diálogo aberto e fecha com o diálogo fechado", () => {
    const { onClose } = renderDialog(homeGroup);
    const dialog = screen.getByRole<HTMLDialogElement>("dialog");

    fireEvent(dialog, new Event("close"));
    expect(onClose).not.toHaveBeenCalled();

    dialog.open = false;
    fireEvent(dialog, new Event("close"));
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("repõe o nome inicial quando o campo fica só com espaços", () => {
    const { onRename } = renderDialog(homeGroup);
    const nameInput = screen.getByRole("textbox", { name: "Nome" });

    fireEvent.change(nameInput, { target: { value: "C" } });
    fireEvent.change(nameInput, { target: { value: "  " } });

    expect(onRename.mock.calls).toEqual([["home", "C"], ["home", "Casa"]]);
  });

  it("devolve o foco ao botão que o abriu quando sai do ecrã", () => {
    const { view } = renderDialog(homeGroup);

    view.rerender(<StrictMode><button id="opener" type="button">Lápis</button></StrictMode>);

    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Lápis" }));
  });
});
