// The replica of the window: which account is open, the pages, the theme and a sync that only pretends.
const root = document.getElementById("window");

if (root) {
  const all = <T extends HTMLElement>(selector: string) => [...root.querySelectorAll<T>(selector)];
  const accounts = all<HTMLButtonElement>("[data-account]");
  const rowOf = (button: HTMLButtonElement) => button.closest("li");
  const inSight = () => accounts.filter((button) => !rowOf(button)?.hidden);
  const calm = matchMedia("(prefers-reduced-motion: reduce)");

  const [amount, when] = document.querySelectorAll<HTMLElement>("#readout > *");

  const choose = (chosen: HTMLButtonElement) => {
    for (const button of accounts) button.setAttribute("aria-pressed", String(button === chosen));
    for (const panel of all("[data-panel]")) panel.hidden = panel.dataset["panel"] !== chosen.dataset["account"];
    if (amount) amount.textContent = chosen.dataset["amount"] ?? "";
    if (when) when.textContent = chosen.dataset["when"] ?? "";
    const value = chosen.dataset["left"];
    const left = value ? Number(value) : null;
    const gauge = document.querySelector<SVGGElement>(".reading .gauge");
    if (gauge) {
      gauge.style.setProperty("--signal", left !== null && left <= 10 ? "#ff8553" : "#35dc98");
      gauge.querySelectorAll(".segment").forEach((segment, i) => {
        segment.classList.toggle("on", left !== null && i < Math.round(left * 8 / 100));
        segment.toggleAttribute("hidden", left === null);
      });
    }
  };
  for (const button of accounts)
    button.addEventListener("click", () => {
      choose(button);
      root.classList.add("opened");
      // Only a narrow window has this button, and there the row that had the focus is gone.
      const closeButton = root.querySelector<HTMLElement>(".panel:not([hidden]) [data-close]");
      if (closeButton?.getClientRects().length) {
        closeButton.focus({ preventScroll: true });
        // A tap on a lower row can replace the list above the current viewport.
        if (root.getBoundingClientRect().top < 0) root.scrollIntoView({ block: "start" });
      }
    });
  const close = () => {
    root.classList.remove("opened");
    root.querySelector<HTMLElement>('[aria-pressed="true"]')?.focus();
  };
  for (const button of all("[data-close]")) button.addEventListener("click", close);
  root.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && root.querySelector(".panel:not([hidden]) .shut")?.getClientRects().length) close();
  });

  const tabs = all<HTMLButtonElement>("[data-page]");
  for (const tab of tabs)
    tab.addEventListener("click", () => {
      for (const other of tabs) other.toggleAttribute("aria-current", false);
      tab.setAttribute("aria-current", "page");
      for (const view of all("[data-view]")) view.hidden = view.dataset["view"] !== tab.dataset["page"];
    });

  for (const link of document.querySelectorAll<HTMLAnchorElement>("[data-preview]")) {
    link.addEventListener("click", (event) => {
      if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
      const account = inSight().find((item) => item.dataset["provider"] === link.dataset["preview"]);
      if (!account) return;
      event.preventDefault();
      tabs[0]?.click();
      account.click();
      if (account.getClientRects().length) account.focus({ preventScroll: true });
      // Native fragment navigation would reset keyboard focus to the start of the section.
      if (location.hash !== link.hash) history.pushState(null, "", link.hash);
      document.getElementById("demo")?.scrollIntoView();
    });
  }

  for (const input of all<HTMLInputElement>('[name="demo-theme"]')) {
    // A browser can remember the choice of the last visit.
    if (input.checked) root.dataset["theme"] = input.value;
    input.addEventListener("change", () => {
      root.dataset["theme"] = input.value;
    });
  }

  const sync = root.querySelector<HTMLButtonElement>("[data-sync]");
  const toast = root.querySelector<HTMLElement>(".toast");
  let leaving = 0;

  /** The account that was never synced gets its first value, and every age starts again. */
  const arrive = (button: HTMLButtonElement) => {
    const row = rowOf(button);
    row?.classList.remove("syncing");
    let current = button;
    if (row?.dataset["whenSynced"] === "before") {
      const after = accounts[accounts.indexOf(button) + 1];
      const next = after && rowOf(after);
      if (after && next) {
        row.hidden = true;
        next.hidden = false;
        current = after;
        if (button.getAttribute("aria-pressed") === "true") choose(after);
        if (document.activeElement === button) after.focus({ preventScroll: true });
      }
    }
    const age = root.querySelector(`[data-panel="${current.dataset["account"] ?? ""}"] [data-age]`);
    if (age) age.textContent = root.dataset["now"] ?? "";
  };

  sync?.addEventListener("click", () => {
    // Not `disabled`, which would drop the focus of the keyboard.
    if (!toast || sync.ariaDisabled === "true") return;
    sync.ariaDisabled = "true";
    clearTimeout(leaving);
    const step = calm.matches ? 0 : 320;
    const waiting = inSight();
    const tell = (done: number) => {
      toast.textContent = (root.dataset["syncing"] ?? "")
        .replace("{done}", String(done))
        .replace("{total}", String(waiting.length));
    };
    tell(0);
    waiting.forEach((button, i) => {
      rowOf(button)?.classList.toggle("syncing", step > 0);
      setTimeout(
        () => {
          arrive(button);
          if (i + 1 < waiting.length) {
            tell(i + 1);
            return;
          }
          toast.textContent = root.dataset["synced"] ?? "";
          sync.ariaDisabled = null;
          leaving = window.setTimeout(() => {
            toast.textContent = "";
          }, 3000);
        },
        step * (i + 2),
      );
    });
  });
}
