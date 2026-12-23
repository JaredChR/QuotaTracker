import { Search } from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";
import { useTranslation } from "react-i18next";

export interface Action {
  id: string;
  label: string;
  run: () => void;
}

const simplify = (text: string) =>
  text
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLowerCase();

/** Every action by name. Accents and case do not matter. */
export function Palette({ actions, onClose }: { actions: Action[]; onClose: () => void }) {
  const { t } = useTranslation();
  const dialog = useRef<HTMLDialogElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const list = useId();
  const [query, setQuery] = useState("");
  const [selected, setSelected] = useState(0);
  const found = actions.filter(({ label }) => simplify(label).includes(simplify(query.trim())));
  const current = found[Math.min(selected, found.length - 1)];

  useEffect(() => {
    const box = dialog.current;
    box?.showModal();
    input.current?.focus();
    // The backdrop belongs to the dialog, and its content covers the rest of it.
    const onPointerDown = (event: PointerEvent) => {
      if (event.target === box) box?.close();
    };
    box?.addEventListener("pointerdown", onPointerDown);
    return () => {
      box?.removeEventListener("pointerdown", onPointerDown);
    };
  }, []);

  const start = (action: Action) => {
    // Closed first, so that the action decides where the focus goes.
    dialog.current?.close();
    action.run();
  };

  return (
    <dialog
      ref={dialog}
      aria-label={t("palette.title")}
      className="mx-auto mt-20 w-full max-w-lg overflow-hidden rounded-xl border border-line-strong bg-card p-0 text-text backdrop:bg-black/50"
      onClose={onClose}
    >
      <label className="flex items-center gap-2 border-b border-line px-3">
        <Search aria-hidden="true" size={16} className="text-muted" />
        <span className="sr-only">{t("palette.title")}</span>
        <input
          ref={input}
          role="combobox"
          aria-expanded="true"
          aria-controls={list}
          aria-activedescendant={current && `${list}-${current.id}`}
          placeholder={t("palette.hint")}
          className="min-h-11 flex-1 bg-card placeholder:text-muted"
          value={query}
          onChange={(event) => {
            setQuery(event.target.value);
            setSelected(0);
          }}
          onKeyDown={(event) => {
            const move = { ArrowDown: 1, ArrowUp: -1 }[event.key];
            if (move !== undefined && found.length > 0) {
              event.preventDefault();
              const from = Math.min(selected, found.length - 1);
              setSelected((from + move + found.length) % found.length);
            } else if (event.key === "Enter" && current) {
              event.preventDefault();
              start(current);
            }
          }}
        />
      </label>
      <div
        id={list}
        role="listbox"
        aria-label={t("palette.title")}
        className="flex max-h-80 flex-col overflow-y-auto p-1.5"
      >
        {found.map((action) => (
          <button
            key={action.id}
            type="button"
            id={`${list}-${action.id}`}
            role="option"
            // The keyboard works through the text field, which keeps the focus.
            tabIndex={-1}
            aria-selected={action === current}
            ref={(element) => {
              if (action === current) element?.scrollIntoView({ block: "nearest" });
            }}
            className={`cursor-pointer rounded-lg px-3 py-1.5 text-left hover:bg-raised ${action === current ? "bg-raised font-semibold" : ""}`}
            onClick={() => {
              start(action);
            }}
          >
            {action.label}
          </button>
        ))}
      </div>
      {found.length === 0 && (
        <p role="status" className="px-3 pb-3 text-muted">
          {t("palette.nothing")}
        </p>
      )}
    </dialog>
  );
}
