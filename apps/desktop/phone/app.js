/* Argos phone view. It reads what the PC already knows and keeps nothing on the phone. */
(() => {
  "use strict";

  const REFRESH_MS = 30_000;
  const PENDING_MS = 3_000;
  const TIMEOUT_MS = 10_000;
  /** The same as `CLOCK_TOLERANCE` in core-domain. */
  const CLOCK_TOLERANCE_MS = 5 * 60_000;

  const TEXT = {
    en: {
      refresh: "Refresh",
      refreshHint: "Reads the PC again. It does not ask providers for quota.",
      loading: "Connecting to your PC…",
      read: "Read from your PC at {time}",
      paused: "Syncing is paused on the PC",
      empty: "There are no accounts on your PC yet. Add one in Argos on the PC.",
      heroTitle: "Your quota, on your phone",
      intro:
        "See the quota that Argos has on your PC. Quotas are not saved on this phone, but a session cookie stays for up to 24 hours.",
      address:
        "Before you link, check that the address starts with https:// and ends in :8444/. Without :8444/ you can reach a different website on the same PC.",
      installTitle: "First, add Argos to your Home Screen",
      installWhy: "Do this before linking. The installed app may need its own link.",
      iphone: "iPhone or iPad",
      iphone1: "Open this page in Safari.",
      iphone2: "Tap Share, then “Add to Home Screen”.",
      iphone3: "Open Argos from its new icon and link it there.",
      android: "Android",
      android1: "Open this page in Chrome.",
      android2: "Open the ⋮ menu, then “Add to Home screen” or “Install app”.",
      android3: "Open Argos from its new icon and link it there.",
      installed: "Argos is open from your Home Screen.",
      link: "Link this phone",
      linking: "Asking your PC…",
      waitingTitle: "Approve this phone on your PC",
      waiting:
        "Open Settings in Argos on the PC. Check that it shows this same code before you approve. If it does not match, do not approve. The code expires in 2 minutes.",
      code: "Code",
      busy: "Your PC is busy with another link request. Finish it in Settings, then try again.",
      expired: "The request expired or was rejected. Link the phone again to get a new code.",
      alreadyLinked: "On the PC, in Settings → Phone, press Unlink and ask for access again.",
      someModels: "{name} · Some models {number}",
      hiddenNames: "Some model names are not shared with this phone.",
      notStarted: "Not started yet",
      unlinked: "This phone is no longer linked.",
      forbiddenTitle: "Access is restricted",
      forbidden:
        "Your PC did not allow this connection. Check phone access in Argos Settings on the PC.",
      errorTitle: "Can’t reach your PC",
      error:
        "Check that the PC is on, Argos is running and Tailscale is connected on both devices. Argos tries again by itself.",
      retry: "Try again",
      offline: "This phone is offline.",
      account: "{provider} {number}",
      otherProvider: "Other provider",
      accountPaused: "Paused on the PC",
      failed: "The last sync on the PC failed",
      noLimits: "No limits for this account yet.",
      rollingDays: "{count}-day limit",
      rollingHours: "{count}-hour limit",
      rollingMinutes: "{count}-minute limit",
      rolling: "Rolling limit",
      weekly: "Weekly limit",
      monthly: "Monthly limit",
      other: "Other limit",
      left: "left",
      unknown: "Unknown",
      exhausted: "Used up",
      low: "Running low",
      critical: "Almost used up",
      resetsIn: "Resets in {time}",
      resetsAbout: "Resets in about {time}",
      resetPassed: "Reset time passed. Waiting for a new reading.",
      resetUnknown: "Reset time unknown",
      observed: "Reading from {time} ago",
      observedNow: "Reading from less than a minute ago",
      expiresIn: "Current for {time} more",
      stale: "Out of date since {time} ago",
      clock: "Reading dated in the future. Check the clock of the PC.",
      source: "Source: {source}",
      official: "official",
      local: "local data",
      estimated: "estimate",
      manual: "entered by hand",
    },
    es: {
      refresh: "Actualizar",
      refreshHint: "Vuelve a leer el PC. No consulta cuotas a los proveedores.",
      loading: "Conectando con tu PC…",
      read: "Leído de tu PC a las {time}",
      paused: "La sincronización está en pausa en el PC",
      empty: "Todavía no hay cuentas en tu PC. Agrega una en Argos en el PC.",
      heroTitle: "Tu cuota, en tu teléfono",
      intro:
        "Mira la cuota que Argos tiene en tu PC. Las cuotas no se guardan en este teléfono, pero queda una cookie de sesión hasta 24 horas.",
      address:
        "Antes de vincular, comprueba que la dirección empieza por https:// y termina en :8444/. Sin :8444/ puedes llegar a otra web del mismo PC.",
      installTitle: "Primero, agrega Argos a la pantalla de inicio",
      installWhy: "Hazlo antes de vincular. La app instalada puede necesitar su propio vínculo.",
      iphone: "iPhone o iPad",
      iphone1: "Abre esta página en Safari.",
      iphone2: "Toca Compartir y luego «Agregar a inicio».",
      iphone3: "Abre Argos desde su nuevo icono y vincúlalo ahí.",
      android: "Android",
      android1: "Abre esta página en Chrome.",
      android2: "Abre el menú ⋮ y elige «Agregar a la pantalla principal» o «Instalar app».",
      android3: "Abre Argos desde su nuevo icono y vincúlalo ahí.",
      installed: "Argos está abierto desde tu pantalla de inicio.",
      link: "Vincular este teléfono",
      linking: "Preguntando a tu PC…",
      waitingTitle: "Aprueba este teléfono en tu PC",
      waiting:
        "Abre Ajustes en Argos en el PC. Comprueba que muestra este mismo código antes de aprobar. Si no coincide, no lo apruebes. El código caduca en 2 minutos.",
      code: "Código",
      busy: "Tu PC está ocupado con otra solicitud. Termínala en Ajustes y vuelve a intentarlo.",
      expired:
        "La solicitud caducó o fue rechazada. Vincula el teléfono otra vez para obtener un código nuevo.",
      alreadyLinked: "En Ajustes → Teléfono del PC pulsa Desvincular y vuelve a pedir acceso.",
      someModels: "{name} · Algunos modelos {number}",
      hiddenNames: "Algunos nombres de modelos no se comparten con este teléfono.",
      notStarted: "Todavía no ha empezado",
      unlinked: "Este teléfono ya no está vinculado.",
      forbiddenTitle: "Acceso restringido",
      forbidden:
        "Tu PC no permitió esta conexión. Revisa el acceso desde el teléfono en Ajustes de Argos en el PC.",
      errorTitle: "No se puede llegar a tu PC",
      error:
        "Comprueba que el PC esté encendido, que Argos esté abierto y que Tailscale esté conectado en ambos equipos. Argos vuelve a intentarlo solo.",
      retry: "Reintentar",
      offline: "Este teléfono no tiene conexión.",
      account: "{provider} {number}",
      otherProvider: "Otro proveedor",
      accountPaused: "En pausa en el PC",
      failed: "Falló la última sincronización en el PC",
      noLimits: "Esta cuenta todavía no tiene límites.",
      rollingDays: "Límite de {count} días",
      rollingHours: "Límite de {count} horas",
      rollingMinutes: "Límite de {count} minutos",
      rolling: "Límite móvil",
      weekly: "Límite semanal",
      monthly: "Límite mensual",
      other: "Otro límite",
      left: "disponible",
      unknown: "Desconocido",
      exhausted: "Agotado",
      low: "Queda poco",
      critical: "Casi agotado",
      resetsIn: "Se restablece en {time}",
      resetsAbout: "Se restablece en aproximadamente {time}",
      resetPassed: "Ya pasó el restablecimiento. Falta una lectura nueva.",
      resetUnknown: "No se sabe cuándo se restablece",
      observed: "Lectura de hace {time}",
      observedNow: "Lectura de hace menos de un minuto",
      expiresIn: "Vigente durante {time} más",
      stale: "Caducada hace {time}",
      clock: "La lectura tiene fecha futura. Revisa el reloj del PC.",
      source: "Fuente: {source}",
      official: "oficial",
      local: "datos locales",
      estimated: "estimación",
      manual: "ingresada a mano",
    },
  };

  /** The marks only name each provider. The ones of one colour are black, and are inverted in the dark. */
  const LOGOS = {
    Claude: ["claude", false],
    Codex: ["codex", true],
    "GitHub Copilot": ["copilot", true],
    Antigravity: ["antigravity", false],
    "OpenCode Go": ["opencode", true],
    Gemini: ["gemini", false],
  };

  /** `null` for an account entered by hand, which gets a pencil. */
  function logoOf(provider) {
    if (!Object.hasOwn(LOGOS, provider)) return null;
    const [file, mono] = LOGOS[provider];
    return { src: `./logos/${file}.svg`, mono };
  }

  /** The names that the PC sends. Anything else is shown as another provider. */
  const PROVIDERS = ["Claude", "Codex", "GitHub Copilot", "Antigravity", "OpenCode Go", "Gemini"];

  const language = (preferred) => (/^es\b/i.test(preferred ?? "") ? "es" : "en");

  const fill = (text, values) => text.replace(/\{(\w+)\}/g, (_, key) => String(values[key]));

  // ---- The answer of the PC ----

  const isTime = (value) => Number.isFinite(value) && Math.abs(value) <= 8.64e15;
  const isObject = (value) => typeof value === "object" && value !== null;

  /** A name that the owner may share. Without consent it is not sent. */
  const optionalText = (value) =>
    value === undefined || value === null || typeof value === "string";

  const validWindow = (w) =>
    isObject(w) &&
    optionalText(w.modelGroup) &&
    ["rolling", "weekly", "monthly", "other"].includes(w.kind) &&
    (w.minutes === null || (Number.isFinite(w.minutes) && w.minutes > 0)) &&
    (w.left === null || (Number.isFinite(w.left) && w.left >= 0 && w.left <= 100)) &&
    isTime(w.observedAt) &&
    isTime(w.staleAfter) &&
    (w.resetAt === null || isTime(w.resetAt)) &&
    typeof w.approximate === "boolean" &&
    typeof w.partial === "boolean" &&
    typeof w.notStarted === "boolean" &&
    ["official", "local", "estimated", "manual"].includes(w.source);

  /** Anything unexpected is an error, so that it can never look like a quota. */
  const validSnapshot = (data) =>
    isObject(data) &&
    isTime(data.generatedAt) &&
    typeof data.paused === "boolean" &&
    Array.isArray(data.accounts) &&
    data.accounts.every(
      (a) =>
        isObject(a) &&
        typeof a.provider === "string" &&
        optionalText(a.alias) &&
        Number.isInteger(a.number) &&
        typeof a.paused === "boolean" &&
        typeof a.failed === "boolean" &&
        Array.isArray(a.windows) &&
        a.windows.every(validWindow),
    );

  const validCode = (data) =>
    isObject(data) && typeof data.code === "string" && /^\d{8}$/.test(data.code);

  // ---- What to say about a limit ----

  function duration(milliseconds, locale) {
    const minutes = Math.max(1, Math.floor(milliseconds / 60_000));
    const days = Math.floor(minutes / 1440);
    const hours = Math.floor((minutes % 1440) / 60);
    const unit = (value, name) =>
      new Intl.NumberFormat(locale, { style: "unit", unit: name, unitDisplay: "short" }).format(
        value,
      );
    const parts = [];
    if (days) parts.push(unit(days, "day"));
    if (hours) parts.push(unit(hours, "hour"));
    if (!days && minutes % 60) parts.push(unit(minutes % 60, "minute"));
    return parts.join(" ");
  }

  function windowName({ kind, minutes }, t) {
    if (kind !== "rolling") return t[kind];
    if (minutes === null) return t.rolling;
    if (minutes % 1440 === 0) return fill(t.rollingDays, { count: minutes / 1440 });
    if (minutes % 60 === 0) return fill(t.rollingHours, { count: minutes / 60 });
    return fill(t.rollingMinutes, { count: minutes });
  }

  /**
   * Text typed by the owner or named by a provider: without direction controls of its own, and isolated so that it
   * cannot reorder the words around it. `null` when there is nothing to show.
   */
  function shared(value) {
    const text = value?.replace(/[\u061C\u200E\u200F\u202A-\u202E\u2066-\u2069]/g, "").trim();
    return text ? `\u2068${text}\u2069` : null;
  }

  /** A limit for some models whose names the PC does not share. */
  const hidden = (quota) => quota.partial && shared(quota.modelGroup) === null;
  const hidesNames = (windows) => windows.some(hidden);

  /** Titles of the limits of one account. Two limits never get the same one. */
  function names(windows, locale) {
    const t = TEXT[locale];
    const unnamed = {};
    const titles = windows.map((quota) => {
      const name = windowName(quota, t);
      const group = shared(quota.modelGroup);
      if (group !== null) return `${name} · ${group}`;
      if (!quota.partial) return name;
      unnamed[name] = (unnamed[name] ?? 0) + 1;
      return fill(t.someModels, { name, number: unnamed[name] });
    });
    const seen = {};
    return titles.map((title) => {
      if (titles.indexOf(title) === titles.lastIndexOf(title)) return title;
      seen[title] = (seen[title] ?? 0) + 1;
      return `${title} (${seen[title]})`;
    });
  }

  /** The name that the owner gave, with the provider below. Without it, the provider and its number. */
  function accountTitle({ provider, number, alias }, locale) {
    const t = TEXT[locale];
    const known = PROVIDERS.includes(provider) ? provider : t.otherProvider;
    const generic = fill(t.account, { provider: known, number });
    const own = shared(alias);
    return own === null ? { title: generic, subtitle: null } : { title: own, subtitle: generic };
  }

  /** `pcNow` is the clock of the PC: the clock of the phone can be wrong. */
  function describe(quota, pcNow, locale) {
    const t = TEXT[locale];
    const { observedAt, staleAfter, resetAt } = quota;
    // Once the reset passes, the old amount says nothing about the quota that is there now.
    const passed = resetAt !== null && resetAt <= pcNow;
    const left = passed ? null : quota.left;
    let level = "unknown";
    if (left !== null)
      level = left <= 0 ? "exhausted" : left <= 10 ? "critical" : left <= 25 ? "warn" : "ok";
    let amount = t.unknown;
    if (left !== null) {
      const number = left > 0 && left < 1 ? "<1" : String(Math.floor(left));
      amount = `${number}%`;
    }
    const state = { exhausted: t.exhausted, critical: t.critical, warn: t.low }[level] ?? null;
    const old = pcNow >= staleAfter;
    const future = observedAt > pcNow + CLOCK_TOLERANCE_MS;
    const stale = old || future;
    const age = pcNow - observedAt;
    const lines = [];
    if (resetAt === null) lines.push({ text: quota.notStarted ? t.notStarted : t.resetUnknown });
    else if (passed) lines.push({ text: t.resetPassed, alert: true });
    else {
      // `approximate` is about the time of the reset, never about the quota.
      const text = quota.approximate ? t.resetsAbout : t.resetsIn;
      lines.push({ text: fill(text, { time: duration(resetAt - pcNow, locale) }) });
    }
    if (future) lines.push({ text: t.clock, alert: true });
    else
      lines.push({
        text: age < 60_000 ? t.observedNow : fill(t.observed, { time: duration(age, locale) }),
      });
    if (old)
      lines.push({
        text: fill(t.stale, { time: duration(pcNow - staleAfter, locale) }),
        alert: true,
      });
    else if (!future && left !== null)
      lines.push({ text: fill(t.expiresIn, { time: duration(staleAfter - pcNow, locale) }) });
    lines.push({ text: fill(t.source, { source: t[quota.source] }) });
    return { name: windowName(quota, t), level, amount, left, state, stale, lines };
  }

  // ---- The connection ----

  /**
   * Holds the only copy of the data, in memory. `generation` changes whenever a running request stops mattering, so a
   * late answer is never shown.
   */
  function createClient({ fetch, clock, setTimer, clearTimer, isVisible, render }) {
    let state = { view: "loading" };
    let generation = 0;
    let reading = null;
    let pairing = false;
    let timer = null;
    let tick = null;
    /** Only says that a request waits for approval. It has no data, so it survives the background. */
    let waiting = false;
    let linked = false;
    let notice = null;

    const show = (next) => {
      if (tick !== null) clearTimer(tick);
      tick = null;
      state = next;
      render(state);
    };

    const stop = () => {
      generation += 1;
      reading?.abort();
      reading = null;
      if (timer !== null) clearTimer(timer);
      timer = null;
    };

    const later = (delay) => {
      if (timer !== null) clearTimer(timer);
      timer = setTimer(() => {
        timer = null;
        void refresh();
      }, delay);
    };

    /** `generatedAt` plus the time since the request, which counts the transit as age. */
    function showData(data, sent) {
      const pcNow = data.generatedAt + (clock() - sent);
      show({ view: "ready", data, pcNow });
      const next = Math.min(
        ...data.accounts
          .flatMap((account) => account.windows)
          .flatMap(({ resetAt, staleAfter }) => [resetAt, staleAfter])
          .filter((at) => at !== null && at > pcNow),
      );
      // A later change is drawn by the reads that come before it.
      if (next - pcNow <= REFRESH_MS + TIMEOUT_MS)
        tick = setTimer(() => showData(data, sent), Math.ceil(next - pcNow));
    }

    async function request(url, options, controller) {
      const timeout = setTimer(() => controller.abort(), TIMEOUT_MS);
      try {
        const response = await fetch(url, {
          ...options,
          cache: "no-store",
          credentials: "same-origin",
          redirect: "error",
          signal: controller.signal,
        });
        const hasBody = response.status === 200 || response.status === 202;
        return { status: response.status, body: hasBody ? await response.json() : null };
      } finally {
        clearTimer(timeout);
      }
    }

    /** The answers that both requests share. */
    function refuse(status) {
      if (status === 403) {
        waiting = false;
        linked = false;
        show({ view: "forbidden" });
      } else if (status === 409 || status === 423) {
        notice = status === 409 ? "busy" : "alreadyLinked";
        show({ view: "unlinked", notice });
      } else {
        show({ view: "error" });
      }
      later(REFRESH_MS);
    }

    async function refresh() {
      if (reading || pairing || !isVisible()) return;
      if (timer !== null) clearTimer(timer);
      timer = null;
      const mine = generation;
      const controller = new AbortController();
      reading = controller;
      const sent = clock();
      render(state, true);
      let answer;
      try {
        answer = await request("./api/snapshot", { method: "GET" }, controller);
      } catch {
        answer = { status: 0 };
      }
      if (mine !== generation) return;
      reading = null;
      const { status, body } = answer;
      if (status === 200 && validSnapshot(body)) {
        waiting = false;
        linked = true;
        notice = null;
        showData(body, sent);
        later(REFRESH_MS);
      } else if (status === 202 && validCode(body)) {
        waiting = true;
        notice = null;
        show({ view: "waiting", code: body.code });
        later(PENDING_MS);
      } else if (status === 401) {
        if (waiting) notice = "expired";
        else if (linked) notice = "unlinked";
        waiting = false;
        linked = false;
        show({ view: "unlinked", notice });
        later(REFRESH_MS);
      } else {
        refuse(status);
      }
    }

    /** Only from the button. */
    async function pair() {
      if (pairing) return;
      stop();
      pairing = true;
      notice = null;
      show({ view: "unlinked", notice, linking: true });
      let answer;
      try {
        answer = await request(
          "./api/pair",
          { method: "POST", headers: { "X-Argos": "1" } },
          new AbortController(),
        );
      } catch {
        answer = { status: 0 };
      }
      pairing = false;
      const { status, body } = answer;
      const accepted = status === 200 && validCode(body);
      if (accepted) waiting = true;
      // In the background nothing is shown. The next read says where things are.
      if (!isVisible()) return;
      if (accepted) {
        show({ view: "waiting", code: body.code });
        later(PENDING_MS);
      } else if (status === 401) {
        notice = "expired";
        show({ view: "unlinked", notice });
        later(REFRESH_MS);
      } else {
        refuse(status);
      }
    }

    return {
      pair,
      refresh,
      /** Background or page cache: nothing stays on screen or in memory. */
      suspend() {
        stop();
        show({ view: "loading" });
      },
      offline() {
        stop();
        show({ view: "error", offline: true });
      },
    };
  }

  // ---- The page ----

  function start() {
    const locale = language(navigator.languages?.[0] ?? navigator.language);
    const t = TEXT[locale];
    const view = document.getElementById("view");
    const status = document.getElementById("status");
    const refreshButton = document.getElementById("refresh");
    document.documentElement.lang = locale;
    refreshButton.setAttribute("aria-label", t.refresh);
    refreshButton.title = t.refreshHint;

    const element = (tag, text, className) => {
      const node = document.createElement(tag);
      if (text !== undefined) node.textContent = text;
      if (className) node.className = className;
      return node;
    };
    const button = (text, action, id) => {
      const node = element("button", text);
      node.type = "button";
      node.id = id;
      node.addEventListener("click", action);
      return node;
    };

    function installGuide() {
      const installed =
        matchMedia("(display-mode: standalone)").matches || navigator.standalone === true;
      if (installed) return element("p", t.installed, "muted");
      const guide = element("section", undefined, "panel install");
      guide.append(element("h2", t.installTitle), element("p", t.installWhy));
      const apple = /iPhone|iPad|iPod|Macintosh/.test(navigator.userAgent);
      for (const system of apple ? ["iphone", "android"] : ["android", "iphone"]) {
        const steps = element("ol");
        for (const step of [1, 2, 3]) steps.append(element("li", t[`${system}${step}`]));
        guide.append(element("h3", t[system]), steps);
      }
      return guide;
    }

    const drawing = (tag, attributes) => {
      const node = document.createElementNS("http://www.w3.org/2000/svg", tag);
      for (const [name, value] of Object.entries(attributes)) node.setAttribute(name, value);
      return node;
    };

    function bar(left) {
      const svg = drawing("svg", { class: "bar", "aria-hidden": "true" });
      if (left !== null)
        svg.append(drawing("rect", { class: "fill", width: `${left}%`, height: "100%" }));
      for (let i = 1; i < 20; i += 1)
        svg.append(drawing("rect", { class: "gap", x: `${i * 5}%`, width: 2, height: "100%" }));
      return svg;
    }

    function logo(provider) {
      const known = logoOf(provider);
      if (known === null) {
        const pencil = drawing("svg", { class: "logo pencil", viewBox: "0 0 24 24" });
        pencil.setAttribute("aria-hidden", "true");
        pencil.append(drawing("path", { d: "M4 20l1-4L16 5l3 3L8 19zM14 7l3 3M13 20h7" }));
        return pencil;
      }
      const image = element("img", undefined, known.mono ? "logo mono" : "logo");
      image.src = known.src;
      image.alt = "";
      image.width = 34;
      image.height = 34;
      return image;
    }

    function hero(title, text, off) {
      const node = element("div", undefined, off ? "hero off" : "hero");
      const mark = element("img");
      mark.src = "./icon-192.png";
      mark.alt = "";
      mark.width = 88;
      mark.height = 88;
      node.append(mark, title, element("p", text));
      return node;
    }

    function limit(quota, name, pcNow) {
      const said = describe(quota, pcNow, locale);
      const item = element("li", undefined, `limit ${said.level}${said.stale ? " stale" : ""}`);
      const headline = element("div", undefined, "headline");
      const amount = element("p", said.amount, "amount");
      if (said.left !== null) amount.append(" ", element("small", t.left));
      headline.append(element("h3", name), amount);
      item.append(headline, bar(said.left));
      if (said.state) item.append(element("p", said.state, "state"));
      const meta = element("ul", undefined, "meta");
      for (const line of said.lines)
        meta.append(element("li", line.text, line.alert ? "alert" : undefined));
      item.append(meta);
      return item;
    }

    function account(data, pcNow) {
      const section = element("section", undefined, "account");
      const { title, subtitle } = accountTitle(data, locale);
      const head = element("div", undefined, "account-head");
      const words = element("div");
      words.append(element("h2", title));
      if (subtitle) words.append(element("p", subtitle, "provider"));
      head.append(logo(data.provider), words);
      section.append(head);
      if (data.paused) section.append(element("p", t.accountPaused, "flag"));
      if (data.failed) section.append(element("p", t.failed, "flag"));
      const list = element("ul");
      const titles = names(data.windows, locale);
      data.windows.forEach((quota, i) => list.append(limit(quota, titles[i], pcNow)));
      if (data.windows.length === 0) list.append(element("li", t.noLimits, "limit muted"));
      section.append(list);
      if (hidesNames(data.windows)) section.append(element("p", t.hiddenNames, "note"));
      return section;
    }

    let shown = "";
    let focusNext = false;

    function render(state, busy = false) {
      refreshButton.disabled = busy;
      if (busy) return;
      refreshButton.hidden = state.view !== "ready";
      document.body.dataset.view = state.view;
      const screen = element("div", undefined, "screen");
      let line = "";
      let title = null;
      const heading = (text) => {
        title = element("h2", text);
        title.tabIndex = -1;
        return title;
      };

      if (state.view === "loading") {
        line = t.loading;
      } else if (state.view === "ready") {
        const { data, pcNow } = state;
        const time = new Intl.DateTimeFormat(locale, { timeStyle: "medium" }).format(
          data.generatedAt,
        );
        line = fill(t.read, { time });
        if (data.paused) screen.append(element("p", t.paused, "notice"));
        for (const one of data.accounts) screen.append(account(one, pcNow));
        if (data.accounts.length === 0) screen.append(element("p", t.empty, "muted"));
      } else if (state.view === "unlinked") {
        screen.append(hero(element("h2", t.heroTitle), t.intro));
        if (state.notice) {
          line = t[state.notice];
        }
        const address = element("section", undefined, "panel address");
        address.append(element("code", "https://…:8444/"), element("p", t.address));
        screen.append(address, installGuide());
        const link = button(
          state.linking ? t.linking : t.link,
          () => {
            focusNext = true;
            void client.pair();
          },
          "link",
        );
        link.disabled = Boolean(state.linking);
        screen.append(link);
      } else if (state.view === "waiting") {
        // Two groups are easier to compare. The space between them is only visual.
        const code = element("p", undefined, "code");
        code.setAttribute("role", "img");
        code.setAttribute("aria-label", `${t.code}: ${[...state.code].join(" ")}`);
        code.append(element("span", state.code.slice(0, 4)), element("span", state.code.slice(4)));
        screen.append(hero(heading(t.waitingTitle), t.waiting), code);
      } else {
        const forbidden = state.view === "forbidden";
        screen.append(
          hero(
            heading(forbidden ? t.forbiddenTitle : t.errorTitle),
            forbidden ? t.forbidden : state.offline ? t.offline : t.error,
            true,
          ),
          button(t.retry, () => void client.refresh(), "retry"),
        );
      }

      // Only on a change, so a screen reader does not repeat it every few seconds.
      if (status.textContent !== line) status.textContent = line;

      // The same screen again must not move the focus or interrupt a screen reader.
      const signature = state.view === "ready" ? "" : screen.textContent;
      if (signature && signature === shown) return;
      shown = signature;
      const focused = view.contains(document.activeElement) ? document.activeElement.id : "";
      view.replaceChildren(screen);
      if (focused) document.getElementById(focused)?.focus();
      if (focusNext && title) {
        title.focus();
        focusNext = false;
      }
    }

    const client = createClient({
      fetch: (url, options) => fetch(url, options),
      clock: () => performance.now(),
      setTimer: (run, delay) => setTimeout(run, delay),
      clearTimer: (id) => clearTimeout(id),
      isVisible: () => document.visibilityState === "visible",
      render,
    });

    refreshButton.addEventListener("click", () => void client.refresh());
    document.addEventListener("visibilitychange", () => {
      if (document.visibilityState === "visible") void client.refresh();
      else client.suspend();
    });
    addEventListener("pagehide", () => client.suspend());
    addEventListener("pageshow", () => void client.refresh());
    addEventListener("offline", () => client.offline());
    addEventListener("online", () => void client.refresh());

    render({ view: "loading" });
    void client.refresh();
  }

  globalThis.ArgosPhone = {
    TEXT,
    language,
    validSnapshot,
    validCode,
    describe,
    names,
    accountTitle,
    hidesNames,
    logoOf,
    createClient,
  };
  if (typeof document !== "undefined") start();
})();
