import { Search } from "lucide-react";
import type { ReactNode } from "react";
import { useEffect, useId, useRef, useState } from "react";
import { useTranslation } from "react-i18next";

export interface Action {
  id: string;
  label: string;
  /** An account or something to do. They are listed apart. */
  group: "accounts" | "actions";
  icon: ReactNode;
  /** A second line, which can be searched too. */
  note?: string;
  /** What is at the right: what is left of an account, or a shortcut. */
  end?: ReactNode;
  run: () => void;
}

const GROUPS = ["accounts", "actions"] as const;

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
  const words = simplify(query).split(/\s+/);
  const matches = actions.filter(({ label, note = "" }) => {
    const text = simplify(`${label} ${note}`);
    return words.every((word) => text.includes(word));
  });
  // In the order in which they are shown, which is the one of the arrows.
  const found = GROUPS.flatMap((group) => matches.filter((action) => action.group === group));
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
      // The shortcuts of the page also work here.
      data-palette=""
      aria-label={t("palette.title")}
      className="mx-auto mt-20 w-full max-w-lg overflow-hidden rounded-lg border border-line-strong bg-bg shadow-xl p-0 text-text backdrop:bg-black/50"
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
          className="min-h-11 flex-1 bg-bg placeholder:text-muted"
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
        className="flex max-h-[min(26rem,60vh)] flex-col gap-2 overflow-y-auto p-2"
      >
        {GROUPS.map((group) => {
          const own = found.filter((action) => action.group === group);
          if (own.length === 0) return null;
          return (
            <div key={group} role="group" aria-labelledby={`${list}-${group}`}>
              <p id={`${list}-${group}`} className="px-3 py-1 text-xs text-muted">
                {t(`palette.${group}`)}
              </p>
              {own.map((action) => (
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
                  className={`flex min-h-10 w-full cursor-pointer items-center gap-3 rounded-md px-3 py-1.5 text-left ${action === current ? "bg-raised" : ""}`}
                  // One mark for the pointer and the arrows. Not on enter, because the list also moves under it.
                  onPointerMove={() => {
                    if (action !== current) setSelected(found.indexOf(action));
                  }}
                  onClick={() => {
                    start(action);
                  }}
                >
                  <span className="grid w-5.5 shrink-0 place-items-center text-muted">
                    {action.icon}
                  </span>
                  <span className="min-w-0 flex-1 leading-snug">
                    <span
                      className={`block truncate ${group === "accounts" ? "font-semibold" : ""}`}
                    >
                      {action.label}
                    </span>
                    {action.note !== undefined && (
                      <span className="block text-xs text-muted">{action.note}</span>
                    )}
                  </span>
                  {action.end}
                </button>
              ))}
            </div>
          );
        })}
      </div>
      {found.length === 0 && (
        <p role="status" className="px-3 pb-3 text-muted">
          {t("palette.nothing")}
        </p>
      )}
    </dialog>
  );
}
