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
    dialog.current?.showModal();
    input.current?.focus();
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
      className="mx-auto mt-20 w-full max-w-md border border-line-strong bg-bg p-0 text-text backdrop:bg-black/50"
      onClose={onClose}
    >
      <label className="flex items-center gap-2 border-b border-line px-3">
        <span aria-hidden="true" className="text-accent">
          {">"}
        </span>
        <span className="sr-only">{t("palette.title")}</span>
        <input
          ref={input}
          role="combobox"
          aria-expanded="true"
          aria-controls={list}
          aria-activedescendant={current && `${list}-${current.id}`}
          placeholder={t("palette.hint")}
          className="min-h-10 flex-1 bg-bg placeholder:text-muted"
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
        className="flex max-h-80 flex-col overflow-y-auto py-1"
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
            className={`cursor-pointer px-3 py-1 text-left hover:bg-raised ${action === current ? "bg-raised text-accent" : ""}`}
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
