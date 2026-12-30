"use client";

import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import {
  DEFAULT_FAVORITE_GROUP_ICON,
  FAVORITE_GROUP_COLORS,
  FAVORITE_GROUP_ICONS,
  type FavoriteGroupColorId,
  type FavoriteGroupIconId,
} from "@/app/(metro)/[network]/home/lib/favorite-group-appearance";
import { DEFAULT_FAVORITE_GROUP_ID, type FavoriteGroup } from "@/app/(metro)/[network]/home/lib/favorite-groups";
import type {
  FavoriteGroupAppearance,
  FavoriteGroupDirection,
} from "@/app/(metro)/[network]/home/hooks/useFavoriteGroups";
import {
  CheckIcon,
  FavoriteGroupBadge,
  FavoriteGroupIcon,
} from "@/app/(metro)/[network]/home/ui/FavoriteGroupIcon";

/** As alterações aplicam-se logo, por isso não há um botão para guardar. */
export function FavoriteGroupDialog({
  group,
  position,
  groupCount,
  openerId,
  sectionTitleId,
  pageFocusId,
  onClose,
  onRename,
  onAppearanceChange,
  onMove,
  onRemove,
}: {
  group: FavoriteGroup;
  position: number;
  groupCount: number;
  openerId: string;
  sectionTitleId: string;
  pageFocusId: string;
  onClose: () => void;
  onRename: (groupId: string, name: string) => void;
  onAppearanceChange: (groupId: string, appearance: FavoriteGroupAppearance) => void;
  onMove: (groupId: string, direction: FavoriteGroupDirection) => void;
  onRemove: (groupId: string) => void;
}) {
  const dialogRef = useModalDialog(openerId, sectionTitleId, pageFocusId);
  const backdropHandlers = useBackdropClose(onClose);
  const titleId = useId();
  const isDefaultGroup = group.id === DEFAULT_FAVORITE_GROUP_ID;

  function removeGroup() {
    onRemove(group.id);
    onClose();
  }

  return (
    <dialog
      ref={dialogRef}
      className="favorite-group-dialog"
      aria-labelledby={titleId}
      // O Escape fecha o diálogo nativo. Um `close` atrasado, com o diálogo já reaberto, é ignorado.
      onClose={(event) => { if (!event.currentTarget.open) onClose(); }}
      {...backdropHandlers}
    >
      <div className="favorite-group-dialog__body">
        <div className="favorite-group-dialog__header">
          <FavoriteGroupBadge icon={group.icon} color={group.color} />
          <h2 id={titleId}>Editar grupo</h2>
          <button className="favorite-group-dialog__close" type="button" aria-label="Fechar" onClick={onClose}>
            ×
          </button>
        </div>
        <NameField
          name={group.name}
          isLocked={isDefaultGroup}
          onRename={(name) => onRename(group.id, name)}
          onSubmit={onClose}
        />
        <IconField
          selectedIcon={group.icon ?? DEFAULT_FAVORITE_GROUP_ICON}
          onSelect={(icon) => onAppearanceChange(group.id, { icon })}
        />
        <ColorField selectedColor={group.color} onSelect={(color) => onAppearanceChange(group.id, { color })} />
        <PositionField
          position={position}
          groupCount={groupCount}
          onMove={(direction) => onMove(group.id, direction)}
        />
        {isDefaultGroup ? null : (
          <button className="favorite-group-dialog__remove" type="button" onClick={removeGroup}>
            Eliminar grupo
          </button>
        )}
      </div>
    </dialog>
  );
}

/**
 * Abre o diálogo como modal. Ao fechar, o foco volta ao botão que o abriu: o Safari não dá foco a um botão clicado,
 * por isso o diálogo nativo não o saberia devolver. Se o grupo foi eliminado, vai para o título da secção ou, quando
 * a secção também desapareceu, para `pageFocusId`.
 */
function useModalDialog(openerId: string, sectionTitleId: string, pageFocusId: string) {
  const dialogRef = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    dialog.showModal();
    return () => {
      dialog.close();
      // A limpeza corre depois de o DOM ser atualizado, e `getElementById` só encontra o que continua na página.
      const focusTarget = document.getElementById(openerId)
        ?? document.getElementById(sectionTitleId)
        ?? document.getElementById(pageFocusId);
      focusTarget?.focus();
    };
  }, [openerId, pageFocusId, sectionTitleId]);

  return dialogRef;
}

/**
 * O conteúdo ocupa o diálogo inteiro, por isso só o fundo escurecido tem o diálogo como alvo. Exige que o toque também
 * comece no fundo: arrastar do campo para fora, ao selecionar texto, dá um `click` no antepassado comum.
 */
function useBackdropClose(onClose: () => void) {
  const startedOnBackdrop = useRef(false);

  return {
    onPointerDown(event: React.PointerEvent<HTMLDialogElement>) {
      startedOnBackdrop.current = event.target === event.currentTarget;
    },
    onClick(event: React.MouseEvent<HTMLDialogElement>) {
      if (startedOnBackdrop.current && event.target === event.currentTarget) onClose();
    },
  };
}

function NameField({ name, isLocked, onRename, onSubmit }: {
  name: string;
  isLocked: boolean;
  onRename: (name: string) => void;
  onSubmit: () => void;
}) {
  const [draft, setDraft] = useState(name);
  const [nameOnOpen] = useState(name);
  const inputId = useId();
  const messageId = useId();
  const isEmpty = !draft.trim();

  function changeName(nextName: string) {
    setDraft(nextName);
    // Ao apagar letra a letra, ficaria guardada a última; um campo vazio repõe o nome que o grupo tinha.
    onRename(nextName.trim() ? nextName : nameOnOpen);
  }

  function handleKeyDown(event: React.KeyboardEvent<HTMLInputElement>) {
    if (event.key !== "Enter") return;

    event.preventDefault();
    onSubmit();
  }

  return (
    <div className="favorite-group-dialog__name">
      <label htmlFor={inputId}>Nome</label>
      <input
        id={inputId}
        type="text"
        value={draft}
        autoComplete="off"
        disabled={isLocked}
        aria-invalid={isEmpty}
        aria-describedby={isLocked || isEmpty ? messageId : undefined}
        onChange={(event) => changeName(event.target.value)}
        onKeyDown={handleKeyDown}
      />
      {isLocked || isEmpty ? (
        <p id={messageId}>
          {isLocked ? "Este grupo não pode mudar de nome nem ser eliminado." : "O grupo precisa de um nome."}
        </p>
      ) : null}
    </div>
  );
}

function IconField({ selectedIcon, onSelect }: {
  selectedIcon: FavoriteGroupIconId;
  onSelect: (icon: FavoriteGroupIconId) => void;
}) {
  return (
    <fieldset className="favorite-group-dialog__icons">
      <legend>Ícone</legend>
      <div>
        {FAVORITE_GROUP_ICONS.map(({ id, label }) => (
          <RadioOption
            key={id}
            groupName="favorite-group-icon"
            label={label}
            isChecked={selectedIcon === id}
            onSelect={() => onSelect(id)}
          >
            <span className="favorite-group-dialog__icon">
              <FavoriteGroupIcon icon={id} />
            </span>
          </RadioOption>
        ))}
      </div>
    </fieldset>
  );
}

function ColorField({ selectedColor, onSelect }: {
  selectedColor: FavoriteGroupColorId | undefined;
  onSelect: (color: FavoriteGroupColorId | null) => void;
}) {
  const options = [{ id: null, label: "Sem cor" }, ...FAVORITE_GROUP_COLORS];

  return (
    <fieldset className="favorite-group-dialog__colors">
      <legend>Cor</legend>
      <div>
        {options.map(({ id, label }) => {
          const isChecked = (selectedColor ?? null) === id;
          return (
            <RadioOption
              key={label}
              groupName="favorite-group-color"
              label={label}
              isChecked={isChecked}
              onSelect={() => onSelect(id)}
            >
              <span className="favorite-group-dialog__swatch" data-color={id ?? undefined}>
                {isChecked ? <CheckIcon /> : null}
              </span>
            </RadioOption>
          );
        })}
      </div>
    </fieldset>
  );
}

/** O botão de opção é transparente e cobre a etiqueta: mantém o alvo de toque e as setas do teclado. */
function RadioOption({ groupName, label, isChecked, onSelect, children }: {
  groupName: string;
  label: string;
  isChecked: boolean;
  onSelect: () => void;
  children: ReactNode;
}) {
  return (
    <label className="favorite-group-dialog__option" title={label}>
      <input type="radio" name={groupName} aria-label={label} checked={isChecked} onChange={onSelect} />
      {children}
    </label>
  );
}

/** Nos extremos os botões usam `aria-disabled`, porque um botão desativado perderia o foco. */
function PositionField({ position, groupCount, onMove }: {
  position: number;
  groupCount: number;
  onMove: (direction: FavoriteGroupDirection) => void;
}) {
  const isFirst = position === 1;
  const isLast = position === groupCount;

  return (
    <fieldset className="favorite-group-dialog__position">
      <legend>Ordem</legend>
      <div>
        <button type="button" aria-disabled={isFirst} onClick={() => { if (!isFirst) onMove("up"); }}>
          Subir
        </button>
        <button type="button" aria-disabled={isLast} onClick={() => { if (!isLast) onMove("down"); }}>
          Descer
        </button>
        <p role="status">Posição {position} de {groupCount}</p>
      </div>
    </fieldset>
  );
}
