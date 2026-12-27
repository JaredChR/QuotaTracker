// Static wireframe for design review. Fictional data; not production code.
const $ = (id) => document.getElementById(id);
const data = [
  { n: "Claude Pro", p: "Claude", w: [["5 h", 55, "en 50 min"], ["Semana", 80, "en 2 d"]], note: "Desactualizado · 3 h" },
  { n: "Personal", p: "Codex", w: [["5 h", 68, "en 2 h 14 min"], ["Semana", 41, "en 3 d"]] },
  { n: "Estudio", p: "Codex", w: [["5 h", 0, "hoy 18:30"], ["Semana", 22, "en 5 d"]] },
  { n: "Universidad", p: "GitHub Copilot", w: [["Mes", 12, "en 9 d"]] },
  { n: "Google", p: "Antigravity", w: [["Semana", null, ""]], note: "Nunca sincronizada" },
  { n: "Principal", p: "OpenCode Go", w: [["5 h", 100, "sin empezar"], ["Semana", 74, "en 1 d 5 h"], ["Mes", 8, "en 19 d"]] },
  { n: "Gemini web", p: "Gemini", w: [["Semana", 60, "en unos 4 d"]], note: "✎ Manual" },
];
const level = (l) => l === null ? "unk" : l === 0 ? "gone" : l <= 10 ? "crit" : l <= 25 ? "warn" : "ok";
const color = (l) => l !== null && l <= 25 ? `t-${level(l)}` : "";
const value = (l) => l === null ? `<span class="word muted">Desconocido</span>` : l === 0 ? `<span class="word t-gone">Agotado</span>` : `<span class="pct ${color(l)}">${l}% <small>libre</small></span>`;
const bar = (l) => `<div class="q ${level(l)}" aria-hidden="true">${l === null ? "" : `<i data-w="${l}"></i>`}</div>`;
const tightest = (a) => a.w.reduce((m, x) => x[1] !== null && (m[1] === null || x[1] < m[1]) ? x : m);
// The files of the app, from Lobe Icons 1.107.0 (MIT, see apps/desktop/src/logos/LICENSE).
const logo = ({ p }) => `<span class="logo" aria-hidden="true">${SHAPES[p] ? `<svg viewBox="0 0 24 24" fill="currentColor" fill-rule="evenodd"><path d="${SHAPES[p]}"/></svg>` : `<img src="../../apps/desktop/src/logos/${p.toLowerCase()}.svg" alt="">`}</span>`;
const SHAPES = {
  Codex: "M9.205 8.658v-2.26c0-.19.072-.333.238-.428l4.543-2.616c.619-.357 1.356-.523 2.117-.523 2.854 0 4.662 2.212 4.662 4.566 0 .167 0 .357-.024.547l-4.71-2.759a.797.797 0 00-.856 0l-5.97 3.473zm10.609 8.8V12.06c0-.333-.143-.57-.429-.737l-5.97-3.473 1.95-1.118a.433.433 0 01.476 0l4.543 2.617c1.309.76 2.189 2.378 2.189 3.948 0 1.808-1.07 3.473-2.76 4.163zM7.802 12.703l-1.95-1.142c-.167-.095-.239-.238-.239-.428V5.899c0-2.545 1.95-4.472 4.591-4.472 1 0 1.927.333 2.712.928L8.23 5.067c-.285.166-.428.404-.428.737v6.898zM12 15.128l-2.795-1.57v-3.33L12 8.658l2.795 1.57v3.33L12 15.128zm1.796 7.23c-1 0-1.927-.332-2.712-.927l4.686-2.712c.285-.166.428-.404.428-.737v-6.898l1.974 1.142c.167.095.238.238.238.428v5.233c0 2.545-1.974 4.472-4.614 4.472zm-5.637-5.303l-4.544-2.617c-1.308-.761-2.188-2.378-2.188-3.948A4.482 4.482 0 014.21 6.327v5.423c0 .333.143.571.428.738l5.947 3.449-1.95 1.118a.432.432 0 01-.476 0zm-.262 3.9c-2.688 0-4.662-2.021-4.662-4.519 0-.19.024-.38.047-.57l4.686 2.71c.286.167.571.167.856 0l5.97-3.448v2.26c0 .19-.07.333-.237.428l-4.543 2.616c-.619.357-1.356.523-2.117.523zm5.899 2.83a5.947 5.947 0 005.827-4.756C22.287 18.339 24 15.84 24 13.296c0-1.665-.713-3.282-1.998-4.448.119-.5.19-.999.19-1.498 0-3.401-2.759-5.947-5.946-5.947-.642 0-1.26.095-1.88.31A5.962 5.962 0 0010.205 0a5.947 5.947 0 00-5.827 4.757C1.713 5.447 0 7.945 0 10.49c0 1.666.713 3.283 1.998 4.448-.119.5-.19 1-.19 1.499 0 3.401 2.759 5.946 5.946 5.946.642 0 1.26-.095 1.88-.309a5.96 5.96 0 004.162 1.713z",
  "GitHub Copilot": "M19.245 5.364c1.322 1.36 1.877 3.216 2.11 5.817.622 0 1.2.135 1.592.654l.73.964c.21.278.323.61.323.955v2.62c0 .339-.173.669-.453.868C20.239 19.602 16.157 21.5 12 21.5c-4.6 0-9.205-2.583-11.547-4.258-.28-.2-.452-.53-.453-.868v-2.62c0-.345.113-.679.321-.956l.73-.963c.392-.517.974-.654 1.593-.654l.029-.297c.25-2.446.81-4.213 2.082-5.52 2.461-2.54 5.71-2.851 7.146-2.864h.198c1.436.013 4.685.323 7.146 2.864zm-7.244 4.328c-.284 0-.613.016-.962.05-.123.447-.305.85-.57 1.108-1.05 1.023-2.316 1.18-2.994 1.18-.638 0-1.306-.13-1.851-.464-.516.165-1.012.403-1.044.996a65.882 65.882 0 00-.063 2.884l-.002.48c-.002.563-.005 1.126-.013 1.69.002.326.204.63.51.765 2.482 1.102 4.83 1.657 6.99 1.657 2.156 0 4.504-.555 6.985-1.657a.854.854 0 00.51-.766c.03-1.682.006-3.372-.076-5.053-.031-.596-.528-.83-1.046-.996-.546.333-1.212.464-1.85.464-.677 0-1.942-.157-2.993-1.18-.266-.258-.447-.661-.57-1.108-.32-.032-.64-.049-.96-.05zm-2.525 4.013c.539 0 .976.426.976.95v1.753c0 .525-.437.95-.976.95a.964.964 0 01-.976-.95v-1.752c0-.525.437-.951.976-.951zm5 0c.539 0 .976.426.976.95v1.753c0 .525-.437.95-.976.95a.964.964 0 01-.976-.95v-1.752c0-.525.437-.951.976-.951zM7.635 5.087c-1.05.102-1.935.438-2.385.906-.975 1.037-.765 3.668-.21 4.224.405.394 1.17.657 1.995.657h.09c.649-.013 1.785-.176 2.73-1.11.435-.41.705-1.433.675-2.47-.03-.834-.27-1.52-.63-1.813-.39-.336-1.275-.482-2.265-.394zm6.465.394c-.36.292-.6.98-.63 1.813-.03 1.037.24 2.06.675 2.47.968.957 2.136 1.104 2.776 1.11h.044c.825 0 1.59-.263 1.995-.657.555-.556.765-3.187-.21-4.224-.45-.468-1.335-.804-2.385-.906-.99-.088-1.875.058-2.265.394zM12 7.615c-.24 0-.525.015-.84.044.03.16.045.336.06.526l-.001.159a2.94 2.94 0 01-.014.25c.225-.022.425-.027.612-.028h.366c.187 0 .387.006.612.028-.015-.146-.015-.277-.015-.409.015-.19.03-.365.06-.526a9.29 9.29 0 00-.84-.044z",
  "OpenCode Go": "M16 6H8v12h8V6zm4 16H4V2h16v20z",
  "Otro proveedor": "M4 16.5V20h3.5L18 9.500 14.500 6zM16 4.500 19.500 8 21 6.500 17.500 3z",
};
const cap = (t) => t.charAt(0).toUpperCase() + t.slice(1);
// What is out of the ordinary, and nothing when all is well.
const notes = (a, st) => {
  if (st === "error" && a.n === "Estudio") return `<p class="small t-crit">⚠ Conexión caducada</p>`;
  if (st === "offline") return `<p class="small t-warn">◷ Desactualizado · 2 h</p>`;
  return a.note ? `<p class="small ${a.note.startsWith("Des") ? "t-warn" : "muted"}">${a.note.startsWith("Des") ? "◷ " : ""}${a.note}</p>` : "";
};
const row = (a, st, on) => {
  const [name, left, when] = tightest(a);
  return `<li class="grid row ${on ? "on" : ""}"><div class="who">${logo(a)}<div><button class="name" data-go="detail" ${on ? 'aria-current="true"' : ""}>${a.n}</button><p class="small muted">${a.p}</p>${notes(a, st)}</div></div><div><div class="vals">${value(left)}<span class="small muted">${left === null ? "" : name}</span></div>${bar(left)}</div><div class="when">${cap(when)}</div><span class="go muted" aria-hidden="true">›</span></li>`;
};
const shell = (cur, body, over = "") => `<div class="app"><div class="top"><span class="brand"><i></i>Argos</span><nav aria-label="Principal">${[["quotas", "Cuotas"], ["settings", "Ajustes"]].map(([k, t]) => `<button data-go="${k}" ${k === cur ? 'aria-current="page"' : ""}>${t}</button>`).join("")}</nav><div class="wb" aria-hidden="true"><button tabindex="-1">─</button><button tabindex="-1">□</button><button tabindex="-1">✕</button></div></div><div class="body">${body}</div>${over}</div>`;
const list = (st, open) => {
  const bar = `<div class="bar"><h1 tabindex="-1">Cuotas</h1><div><button>↻ Sincronizar</button><button class="primary" data-go="add">+ Agregar cuenta</button></div></div>`;
  const news = { offline: `<div class="note" role="status"><span><strong>Sin conexión.</strong> Ves los últimos datos.</span></div>`, error: `<div class="note" role="status"><span><strong>Estudio</strong> · Se agotó el límite de 5 h</span><button class="quiet">Ver las 2</button><button class="icon quiet" aria-label="Descartar" title="Descartar">✕</button></div>` };
  const content = st === "empty" ? `<div class="empty"><h1 tabindex="-1">Mira cuánta cuota te queda</h1><p class="muted">Todo queda en este PC.</p><button class="primary" data-go="add">+ Agregar cuenta</button></div>`
    : st === "loading" ? `${bar}<p role="status" class="muted">Cargando cuentas…</p><div class="sk"></div><div class="sk"></div><div class="sk"></div>`
    : `${bar}${news[st] ?? ""}<div class="grid heads" aria-hidden="true"><span>Cuenta</span><span>Disponible</span><span>Se restablece</span></div><ul>${data.map((a) => row(a, st, a === open)).join("")}</ul>`;
  return `<main class="main"><div class="col">${content}</div></main>`;
};
const toggle = (label, on = true) => `<label class="set">${label}<input type="checkbox" class="sw" ${on ? "checked" : ""}></label>`;
const chart = `<div class="chart"><div class="scale" aria-hidden="true"><span>100%</span><span>50%</span><span>0%</span></div><div class="bars" role="img" aria-label="Uso máximo por día. El más alto, 85%, el 14 dic. Dos días sin datos">${[32, 48, 25, null, 61, 38, 85, 44, 15, null, 29, 40, 52, 59].map((v) => v === null ? `<i class="none"></i>` : `<i data-h="${v}" class="${v === 85 ? "max" : ""}"></i>`).join("")}</div></div>`;
const detail = (st, manage) => {
  const a = data[st === "error" ? 2 : 1], none = st === "empty";
  const shown = none ? data[4] : a;
  const history = none ? `<p class="muted">Aún no hay historial.</p>`
    : `<div class="split"><select aria-label="Límite">${shown.w.map(([n]) => `<option ${n === tightest(shown)[0] ? "selected" : ""}>${n}</option>`).join("")}</select><span class="seg"><button aria-pressed="true">Día</button><button>Semana</button><button>Mes</button></span></div>${chart}<dl class="facts"><div><dt class="small muted">Uso máximo, 30 días</dt><dd>85%</dd></div><div><dt class="small muted">Veces agotado</dt><dd>2</dd></div></dl>`;
  const panel = `<aside class="side" aria-label="${shown.n}"><header>${logo(shown)}<div><h1 tabindex="-1">${shown.n}</h1><p class="small muted">${shown.p} · ${none ? "Nunca sincronizada" : "Hace 4 min"}</p></div><button class="icon" aria-label="Sincronizar" title="Sincronizar">↻</button><button class="icon" aria-label="Cerrar" title="Cerrar (Esc)" data-go="quotas">✕</button></header>
${st === "error" ? `<div class="note bad" role="alert"><span><strong class="t-crit">Conexión caducada.</strong> Ves los últimos datos.</span><button class="primary">Reconectar</button></div>` : ""}
<section aria-label="Límites">${shown.w.map(([n, l, r]) => `<div class="limit"><div class="split"><div><h2>${n === "5 h" ? "5 horas" : n}</h2><p class="small muted">${l === null ? "" : r === "hoy 18:30" ? "Vuelve hoy 18:30" : `Se restablece ${r}`}</p></div><span class="big ${color(l)}">${l === null ? "Desconocido" : l === 0 ? "Agotado" : `${l}% <small class="small">libre</small>`}</span></div>${bar(l)}</div>`).join("")}</section>
<section class="part"><h2>Historial de uso</h2>${history}</section>
${none ? "" : `<details><summary>Horas de uso</summary><div><p class="muted">Lo usas más a las 20:00.</p></div></details><details><summary>Estimación</summary><div><p>A este ritmo, alcanza hasta que se restablezca.</p></div></details>`}
<details><summary>Suscripción</summary><div><p>Plus · 20,00 US$ al mes · se renueva el 28 dic</p><button>Editar</button></div></details>
<details ${manage ? "open" : ""}><summary>Administrar cuenta</summary><div><label class="split">Nombre<input value="${shown.n}"></label>${toggle("Sincronización automática")}<div class="set"><span>Conexión<br><span class="small muted">CLI oficial de Codex · Oficial</span></span><button>Reconectar</button></div><div class="set"><span>Eliminar cuenta<br><span class="small muted">No cancela tu suscripción.</span></span><button class="t-crit">Eliminar…</button></div></div></details></aside>`;
  return shell("quotas", list(st === "empty" ? "normal" : st, shown) + panel);
};
const dialog = (title, html, back) => shell("quotas", list("normal"), `<div class="veil"><section class="dialog" role="dialog" aria-modal="true" aria-label="${title}"><header>${back ? `<button class="icon quiet" data-go="add" aria-label="Volver">←</button>` : ""}<h1 tabindex="-1">${title}</h1><button class="icon quiet" data-go="quotas" aria-label="Cerrar">✕</button></header>${html}</section></div>`);
const screens = {
  quotas: (st) => shell("quotas", list(st)),
  detail: (st) => detail(st),
  manage: (st) => detail(st, true),
  add: () => dialog("Agregar cuenta", `<ul>${[["Claude", 1], ["Codex", 1], ["GitHub Copilot", 1], ["Antigravity", 1], ["OpenCode Go", 1], ["Gemini", 0], ["Otro proveedor", 0]].map(([p, auto]) => `<li class="pick">${logo({ p })}<button class="name" data-go="connect">${p}</button><span class="small muted">${auto ? "Automático" : "Manual"}</span><span class="muted" aria-hidden="true" style="margin:0">›</span></li>`).join("")}</ul>`),
  connect: (st) => dialog("Codex", `<div class="form"><label>Nombre de cuenta<input value="Personal"></label><p class="muted">Necesitas la CLI de Codex. Se abre la página de OpenAI en tu navegador.</p><p class="warnbox">Sobre los términos: OpenAI no menciona con claridad apps nuevas como Argos. Argos solo lee tus límites.</p>${st === "error" ? `<p class="t-crit" role="alert">La CLI de Codex no está instalada. Ejecuta: npm install -g @openai/codex</p>` : ""}<details><summary>Cómo funciona</summary><div><p class="muted">Argos pregunta los límites a la CLI cada 15 minutos. La CLI guarda la sesión en Windows; Argos nunca ve tu contraseña.</p></div></details><div class="acts"><button data-go="quotas">Cancelar</button><button class="primary">Conectar</button></div></div>`, true),
  settings: () => shell("settings", `<main class="main"><div class="col"><div class="bar"><h1 tabindex="-1">Ajustes</h1></div>${[
    ["General", toggle("Iniciar con Windows") + `<label class="set">Idioma<select><option>Igual que Windows</option><option>Español</option><option>English</option></select></label>`],
    ["Apariencia", `<div class="set">Tema<span class="seg"><button>Sistema</button><button>Claro</button><button aria-pressed="true">Oscuro</button></span></div>`],
    ["Alertas", toggle("Notificaciones de Windows") + `<div class="set" role="group" aria-label="Avisar cuando quede">Avisar cuando quede<span class="checks">${["50%", "25%", "10%", "Nada"].map((v, i) => `<label><input type="checkbox" ${i ? "checked" : ""}>${v}</label>`).join("")}</span></div>` + toggle("Avisar al restablecerse") + toggle("Avisar de problemas") + toggle("Horario de silencio", false)],
    ["Datos", `<div class="set">Exportar historial<span><button>CSV</button> <button>JSON</button></span></div><details style="margin:0"><summary>Gastos de suscripciones</summary><div><p>60,00 US$ al mes · 720,00 US$ al año</p></div></details>`],
    ["Actualizaciones", toggle("Buscar automáticamente") + `<div class="set"><span>Versión 0.1.0<br><span class="small muted">Es la última</span></span><button>Buscar ahora</button></div>`],
  ].map(([t, html]) => `<section class="block"><h2>${t}</h2>${html}</section>`).join("")}</div></main>`),
  popover: (st) => `<section class="pop" aria-label="Panel de la bandeja"><header><h1 tabindex="-1">Argos</h1><button class="icon quiet" aria-label="Sincronizar" title="Sincronizar">↻</button></header><ul>${st === "empty" ? `<li><p>Aún no hay cuentas.</p></li>` : st === "loading" ? `<li><p role="status">Cargando cuentas…</p></li>` : data.map((a) => { const [n, l, r] = tightest(a); return `<li><div class="vals"><span class="who">${logo(a)}<button class="name" data-go="detail">${a.n}</button></span>${value(l)}</div>${bar(l)}<p class="small muted" style="margin-top:4px">${l === null ? a.note : `${n} · ${cap(r)}`}</p>${l === null ? "" : notes(a, st)}</li>`; }).join("")}</ul><footer><button data-go="quotas">Abrir Argos</button><button class="quiet">Pausar</button></footer></section>`,
};
const CONTROLS = ["screen", "state", "theme", "size"];
function render() {
  document.documentElement.dataset.theme = $("theme").value;
  document.documentElement.dataset.size = $("size").value;
  $("stage").innerHTML = screens[$("screen").value]($("state").value);
  document.querySelectorAll("[data-w]").forEach((e) => (e.style.width = e.dataset.w + "%"));
  document.querySelectorAll("[data-h]").forEach((e) => (e.style.height = e.dataset.h + "%"));
  history.replaceState(null, "", `#${CONTROLS.map((i) => $(i).value).join(",")}`);
}
function start() {
  const wanted = location.hash.slice(1).split(",");
  if (!wanted[2]) wanted[2] = matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
  CONTROLS.forEach((id, i) => { if ([...$(id).options].some((o) => o.value === wanted[i])) $(id).value = wanted[i]; });
  render();
}
const go = (screen) => { $("screen").value = screen; render(); $("stage").querySelector(".side h1, .dialog h1, h1")?.focus(); };
CONTROLS.forEach((i) => $(i).addEventListener("change", render));
$("stage").addEventListener("click", (e) => { const b = e.target.closest("[data-go]"); if (b) go(b.dataset.go); });
addEventListener("keydown", (e) => { if (e.key === "Escape" && $("screen").value !== "quotas") go("quotas"); });
addEventListener("hashchange", start);
start();
