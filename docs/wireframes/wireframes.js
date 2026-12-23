// Static wireframe for design review. Fictional data; not production code.
const $ = (id) => document.getElementById(id);
const W = (name, left, reset) => ({ name, left, reset });
const data = [
  { p: "OpenAI", c: "#5B7F95", a: [
    { n: "Personal", w: [W("5 h", 68, "Se restablece en 2 h 14 min (hoy 15:30)"), W("Semana", 41, "Se restablece en 3 d (jue 09:00)")], f: "Hace 4 min", s: "Oficial" },
    { n: "Estudio", w: [W("5 h", 0, "Se restablece en 38 min (hoy 13:54)"), W("Semana", 22, "Se restablece en 5 d (sáb 18:00)")], f: "Hace 4 min", s: "Oficial" }] },
  { p: "OpenCode Go", c: "#A0722E", a: [
    { n: "Principal", w: [W("5 h", 100, "La ventana empieza con el próximo uso"), W("Semana", 74, "Se restablece en 6 d (dom 19:00)"), W("Mes", 63, "Se restablece en 19 d (9 ene)")], f: "Hace 2 min", s: "Oficial" },
    { n: "Secundaria", w: [W("5 h", 18, "Se restablece en 1 h 5 min (hoy 14:21)"), W("Semana", 47, "Se restablece en 6 d (dom 19:00)"), W("Mes", 8, "Se restablece en 4 d (25 dic)")], f: "Hace 2 min", s: "Oficial" }] },
  { p: "Anthropic", c: "#A65F46", a: [{ n: "Claude Pro", w: [W("5 h", 55, "Se restablece en 50 min (hoy 14:06)"), W("Semana", 80, "Se restablece en 2 d (mié 08:00)")], f: "Desactualizado · hace 3 h", s: "Oficial", stale: 1 }] },
  { p: "GitHub", c: "#77679A", a: [{ n: "Copilot Student", w: [W("Mes", 24, "Se restablece en 10 d (31 dic 19:00)")], f: "Hace 11 min", s: "Oficial" }] },
  { p: "Google", c: "#4F8074", a: [
    { n: "Antigravity", w: [W("Gemini", null, "El proveedor no informó este dato")], f: "Nunca sincronizado", s: "Oficial" },
    { n: "Gemini web", w: [W("Semana", 60, "Se restablece en 4 d aprox.")], f: "Registrado ayer", s: "Manual" }] }];
const level = (l) => l === null ? "unk" : l === 0 ? "gone" : l <= 10 ? "crit" : l <= 25 ? "warn" : "ok";
const label = (l) => l === null ? "Desconocido" : l === 0 ? "⊘ Agotada" : `${l <= 25 ? "⚠ " : ""}${l}% libre`;
const bar = (l) => `<div class="q ${level(l)}" aria-hidden="true">${l === null ? "" : `<i data-w="${100 - l}"></i>`}</div>`;
const win = (w) => `<div class="win"><span>${w.name}</span>${bar(w.left)}<span class="left t-${level(w.left)}">${label(w.left)}</span><span class="reset small muted">${w.reset}</span></div>`;
const row = (a, st) => {
  const off = st === "offline", bad = st === "error" && ["Estudio", "Antigravity"].includes(a.n);
  const fresh = off ? "Desactualizado · hace 2 h" : a.f;
  const err = a.n === "Estudio" ? ["La sesión expiró.", "Iniciar sesión"] : ["Actualiza agy a la versión 1.6.1.", "Ver cómo"];
  return `<div class="row"><div><button class="quiet" data-go="detail">${a.n}</button></div><div class="windows">${a.w.map(win).join("")}${bad ? `<div class="note" role="status"><span><strong>${err[0]}</strong> Se muestra el último dato.</span><button>${err[1]}</button></div>` : ""}</div><div class="meta small"><span>${off || a.stale ? "◷ " : ""}${fresh}</span><span class="muted">${a.s === "Manual" ? "✎" : "✓"} ${a.s}</span></div></div>`;
};
const nav = (cur) => `<nav class="nav" aria-label="Principal"><strong>Argos</strong>${[["overview", "Overview"], ["accounts", "Accounts"], ["settings", "Settings"]].map(([k, t]) => `<button data-go="${k}" ${k === cur ? 'aria-current="page"' : ""}>${t}</button>`).join("")}<button class="end">Alertas (2)</button></nav>`;
const shell = (cur, html) => `<div class="app">${nav(cur)}<section class="main">${html}</section></div>`;
const head = (t, b) => `<div class="bar"><h1>${t}</h1><div>${b}</div></div>`;
const groups = (st) => data.map((g) => `<section class="group"><header><span class="mark" data-c="${g.c}"></span><h2>${g.p}</h2></header><div class="rows">${g.a.map((a) => row(a, st)).join("")}</div></section>`).join("");
const empty = `<div class="empty"><h1>Mira cuánta cuota te queda</h1><p class="muted">Agrega una cuenta para empezar. Todo queda en este PC.</p><button class="primary" data-go="wizard">Agregar cuenta</button></div>`;
const loading = `<p role="status">Sincronizando cuentas…</p>${[1, 2, 3].map(() => `<div class="panel"><div class="sk"></div><br><div class="sk"></div></div>`).join("")}`;
const screens = {
  overview: (st) => shell("overview", st === "empty" ? empty : head("Overview", `<button>Sincronizar todo</button>`) + (st === "loading" ? loading :
    (st === "offline" ? `<div class="note" role="status"><span><strong>Sin conexión.</strong> Se muestran los últimos datos y su antigüedad.</span><button>Reintentar</button></div><br>` : "") +
    `<div class="next"><section><h2>Disponibles ahora</h2><ul><li><span>OpenAI · Personal</span><strong>41% libre (semana)</strong></li><li><span>OpenCode Go · Principal</span><strong>63% libre (mes)</strong></li></ul></section><section><h2>Próximos resets</h2><ul><li><span>OpenAI · Estudio</span><strong>en 38 min</strong></li><li><span>OpenCode Go · Secundaria</span><strong>en 1 h 5 min</strong></li></ul></section></div>${groups(st)}`)),
  popover: (st) => `<section class="pop" aria-label="Popover del tray"><header><h1>Argos</h1><button>Sincronizar</button></header>${st === "empty" ? `<div class="line"><span>Aún no hay cuentas.</span><button class="primary">Agregar</button></div>` : st === "loading" ? `<div class="line"><span role="status">Sincronizando…</span></div>` :
    (st === "offline" ? `<div class="line"><strong>Sin conexión · datos de hace 2 h</strong></div>` : "") + data.flatMap((g) => g.a.map((a) => { const w = a.w.reduce((m, x) => x.left !== null && (m.left === null || x.left < m.left) ? x : m); return `<div class="line"><span>${a.n} <span class="muted small">${g.p} · ${w.name}</span></span><strong class="t-${level(w.left)}">${label(w.left)}</strong>${bar(w.left)}<span class="small muted">${st === "error" && a.n === "Estudio" ? "La sesión expiró" : w.reset}</span><span class="small muted">${a.stale ? "◷ hace 3 h" : ""}</span></div>`; })).join("")}<footer><button class="quiet" data-go="overview">Abrir dashboard</button><button class="quiet">Pausar</button></footer></section>`,
  accounts: (st) => shell("accounts", st === "empty" ? empty : head("Accounts", `<button class="primary" data-go="wizard">Agregar cuenta</button>`) + `<table><thead><tr><th>Cuenta</th><th>Proveedor</th><th>Conexión</th><th><span>Acciones</span></th></tr></thead><tbody>${data.flatMap((g) => g.a.map((a) => `<tr><td>${a.n}</td><td>${g.p}</td><td>${a.s === "Manual" ? "✎ Manual" : st === "error" && a.n === "Estudio" ? "⚠ Sesión expirada" : "✓ Conectada"}</td><td><button data-go="detail" aria-label="Abrir ${a.n}">Abrir</button></td></tr>`)).join("")}</tbody></table>`),
  detail: (st) => shell("accounts", head("OpenAI · Estudio", `<button>Sincronizar</button> <button>Pausar</button>`) + `<div class="rows">${row(data[0].a[1], st)}</div><div class="panel"><h2>De dónde sale este dato</h2><p>Codex CLI oficial, con un perfil exclusivo de esta cuenta. La app no lee el token.</p><p class="muted small">Última respuesta: hoy 13:12 · Codex 0.175.0</p></div><div class="panel"><h2>Límite compartido</h2><label><input type="checkbox"> ChatGPT y Codex comparten la cuota de esta cuenta</label></div><div class="panel"><h2>Suscripción</h2><p>ChatGPT Plus · renovación sin registrar <button class="quiet">Editar</button></p></div><div class="panel"><h2>Eliminar cuenta</h2><p>Borra su sesión, su historial y su perfil local. No cancela la suscripción.</p><br><button class="t-crit">Eliminar cuenta…</button></div>`),
  wizard: () => shell("accounts", head("Agregar cuenta", `<button data-go="accounts">Cancelar</button>`) + `<ol class="steps"><li>1. Proveedor</li><li aria-current="step">2. Qué verás</li><li>3. Iniciar sesión</li><li>4. Nombre y color</li><li>5. Primera sincronización</li></ol><div class="form"><h2>OpenAI: ChatGPT Plus / Codex</h2><table><thead><tr><th>Métrica</th><th>Fuente</th><th>Reset</th></tr></thead><tbody><tr><td>Ventana de 5 h</td><td>✓ Oficial</td><td>Exacto</td></tr><tr><td>Semana</td><td>✓ Oficial</td><td>Exacto</td></tr></tbody></table><p>La app abrirá Codex CLI para que inicies sesión en tu navegador. Codex guarda la sesión; la app no la lee.</p><p class="muted">Codex 0.175.0 detectado. Este perfil no cambia tu sesión habitual.</p><div><button>Atrás</button> <button class="primary">Iniciar sesión con Codex</button></div></div>`),
  settings: () => shell("settings", head("Settings", "") + `<div class="panel">${[["Tema", `<select aria-label="Tema"><option>Automático</option><option>Claro</option><option>Oscuro</option></select>`], ["Idioma", `<select aria-label="Idioma"><option>Español</option><option>English</option></select>`], ["Iniciar con Windows", `<input type="checkbox" aria-label="Iniciar con Windows">`], ["Avisar al usar 50, 75, 90 y 100%", `<input type="checkbox" checked aria-label="Avisos de umbral">`], ["Avisar cuando se restablezca", `<input type="checkbox" checked aria-label="Avisos de reset">`], ["Horario de silencio", `<button>22:00 a 08:00</button>`]].map(([a, b]) => `<div class="set"><span>${a}</span>${b}</div>`).join("")}</div><div class="panel"><details><summary>Avanzado</summary><div class="set"><span>Intervalo de sincronización</span><select aria-label="Intervalo"><option>15 min</option><option>30 min</option></select></div><div class="set"><span>Conservar datos detallados</span><select aria-label="Retención"><option>90 días</option></select></div><div class="set"><span>Rutas de las CLIs</span><button>Ver</button></div></details></div>`),
  analytics: (st) => shell("", head("Analytics (v1.x)", `<select aria-label="Cuenta"><option>OpenAI · Personal</option></select>`) + (st === "empty" ? `<p>Aún no hay historial. Aparecerá después del primer día de uso.</p>` : `<h2>Uso máximo diario, ventana semanal</h2><p class="muted small">Las áreas rayadas son días sin datos, no días sin uso.</p><div class="chart" role="img" aria-label="Uso diario de 12% a 59% en catorce días; dos días sin datos">${[12, 18, 25, null, 31, 38, 44, 8, 15, null, 29, 40, 52, 59].map((v) => v === null ? `<i class="none"></i>` : `<i data-h="${v}"></i>`).join("")}</div><div class="panel"><h2>Resumen de 14 días</h2><p>Ventana de 5 h agotada 3 veces. Faltan datos de 2 días.</p></div>`)),
};
function render() {
  const s = $("screen").value, st = $("state").value;
  document.documentElement.dataset.theme = $("theme").value;
  $("stage").innerHTML = screens[s](st);
  document.querySelectorAll("[data-w]").forEach((e) => (e.style.width = e.dataset.w + "%"));
  document.querySelectorAll("[data-h]").forEach((e) => (e.style.height = e.dataset.h + "%"));
  document.querySelectorAll("[data-c]").forEach((e) => (e.style.background = e.dataset.c));
  history.replaceState(null, "", `#${s},${st},${$("theme").value}`);
}
const [s, st, t] = location.hash.slice(1).split(",");
if (screens[s]) $("screen").value = s; if (st) $("state").value = st;
$("theme").value = t || (matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light");
["screen", "state", "theme"].forEach((i) => $(i).addEventListener("change", render));
$("stage").addEventListener("click", (e) => { const b = e.target.closest("[data-go]"); if (b) { $("screen").value = b.dataset.go; render(); $("stage").querySelector("h1")?.setAttribute("tabindex", "-1"); $("stage").querySelector("h1")?.focus(); } });
render();
