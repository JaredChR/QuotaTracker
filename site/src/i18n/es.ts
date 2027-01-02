import type { Texts } from ".";

export const es: Texts = {
  source: "Ver el código",
  title: "Argos: cuánto te queda en cada suscripción de IA",
  description:
    "Argos es una app gratuita para Windows que muestra cuánto te queda en cada suscripción de IA y cuándo se restablece cada límite.",
  skip: "Ir al contenido",
  nav: {
    demo: "Demo",
    label: "Principal",
    providers: "Proveedores",
    privacy: "Privacidad",
    changes: "Novedades",
    other: "EN",
    otherLabel: "Read this page in English",
  },
  download: "Descargar para Windows",
  hero: {
    lines: ["Tus cuotas de IA,", "de un vistazo."],
    body: "Argos reúne en una ventana cuánto te queda en Claude, Codex, Copilot y otras suscripciones, y cuándo se restablece cada límite.",
    try: "Probar la demo",
    terms: "Gratis, de código abierto y sin telemetría propia.",
    preview: "Ver la cuenta de ejemplo de",
  },
  app: {
    title: "Pruébalo aquí mismo",
    body: "Cada cuenta muestra el límite al que le queda menos. Elige una para ver los demás.",
    note: "Los datos son de ejemplo y la sincronización es simulada.",
  },
  demo: {
    label: "Réplica interactiva de Argos",
    quotas: "Cuotas",
    settings: "Ajustes",
    sync: "Sincronizar todo",
    syncing: "Actualizando, {done} de {total} listas",
    synced: "Cuentas actualizadas",
    columns: { account: "Cuenta", limit: "Límite", left: "Disponible", resets: "Se restablece" },
    left: "libre",
    exhausted: "Agotado",
    unknown: "Desconocido",
    never: "Aún sin sincronizar",
    ago: "Hace 4 min",
    now: "Ahora mismo",
    resetsIn: "se restablece",
    back: "vuelve",
    close: "Cerrar cuenta",
    theme: "Tema",
    themes: { auto: "Sistema", light: "Claro", dark: "Oscuro" },
    names: { personal: "Personal", study: "Estudio", university: "Universidad", main: "Principal" },
    short: { hours: "5 horas", weekly: "Semanal", monthly: "Mensual" },
    long: { hours: "Límite de 5 h", weekly: "Límite semanal", monthly: "Límite mensual" },
    resets: {
      soon: ["Hoy 20:05", "en 2 h 14 min"],
      today: ["Hoy 18:30", "en 38 min"],
      days2: ["Viernes 9:00", "en 2 d"],
      days3: ["Sábado 11:20", "en 3 d"],
      days4: ["Domingo 16:45", "en 4 d"],
      days5: ["Lunes 19:35", "en 5 d"],
      days9: ["Día 1, 2:00", "en 9 d"],
    },
    runsOut: ["No te alcanzaría.", "Se agotaría entre mañana 1:30 y 7:30."],
  },
  providers: {
    title: "Proveedores y límites",
    body: "Argos consulta las fuentes oficiales de cada proveedor. Si el tuyo no está, puedes escribir sus límites a mano.",
    columns: { provider: "Proveedor", hours: "5 horas", weekly: "Semana", monthly: "Mes" },
    yes: "Sí",
    no: "No",
    rows: [
      { name: "Claude", how: "Comando /usage de Claude Code", reads: [true, true, false] },
      { name: "Codex", how: "CLI oficial, varias cuentas", reads: [true, true, false] },
      { name: "GitHub Copilot", how: "CLI oficial, varias cuentas", reads: [false, false, true] },
      { name: "Antigravity", how: "CLI oficial agy", reads: "Un límite por grupo de modelos" },
      {
        name: "OpenCode Go",
        how: "API oficial con tu clave, varias cuentas",
        reads: [true, true, true],
      },
      { name: "Gemini web y otros", how: "Los escribes tú", reads: "Los límites de tu plan" },
    ],
    guide: [
      "Cada proveedor tiene sus propias condiciones para este acceso.",
      "Léelas en la guía antes de conectar",
      "https://github.com/JaredChR/QuotaTracker/blob/main/docs/guia-de-uso.md#agregar-tus-cuentas",
    ],
  },
  privacy: {
    title: "Tu historial se queda en tu PC",
    sees: {
      title: "Lo que Argos ve",
      items: ["Cuánto te queda en cada límite", "Cuándo se restablece", "De cuándo es cada dato"],
    },
    blind: {
      title: "Lo que Argos no ve",
      items: [
        "Tus contraseñas",
        "Los tokens de las herramientas oficiales",
        "Las cookies de tu navegador",
      ],
    },
    body: [
      "Tú decides qué cuenta usar. Argos nunca la cambia por ti ni envía prompts.",
      "Las claves que agregas se guardan en el Administrador de credenciales de Windows.",
      "Si activas el acceso experimental desde el teléfono, el navegador que apruebes lee las cuotas de tu PC por Tailscale. Tú decides si compartes los nombres de cuentas y modelos.",
      "Argos no tiene servidor central ni telemetría propia. Las herramientas oficiales se conectan a sus proveedores y pueden tener su propia telemetría.",
    ],
    link: "Leer el modelo de amenazas (en inglés)",
  },
  changes: {
    title: "Novedades",
    body: "Lo más importante de cada versión. Si ya usas Argos, actualízalo desde Ajustes y conservarás tus cuentas.",
    columns: { version: "Versión", better: "Mejoras", fixed: "Correcciones" },
    current: "Actual",
    notes: "Notas de la versión {version}",
    all: "Ver todas las versiones en GitHub",
    list: {
      "0.2.0": {
        better: [
          "Acceso experimental desde el teléfono: consulta tus cuotas en el navegador por Tailscale, con el PC encendido.",
          "Apruebas el teléfono desde Ajustes y decides si compartes los nombres de cuentas y modelos.",
        ],
      },
      "0.1.2": {
        better: [
          "Argos te avisa en cuanto detecta que la cuota ha cruzado el umbral que elegiste.",
        ],
        fixed: [
          "Se corrigió una demora al sincronizar varias cuentas de Codex o Copilot.",
        ],
      },
      "0.1.1": {
        better: [
          "Al pulsar una notificación de Windows sobre una cuenta, se abre esa cuenta.",
          "Cuando vuelve internet, Argos lo nota en 15 minutos como máximo.",
          "La estimación espera a tener datos suficientes y recientes.",
        ],
        fixed: [
          "Una versión nueva se sigue ofreciendo después de reiniciar.",
          "El historial cuenta bien el uso más alto del día y las veces que se agota un límite.",
          "Las ventanas caben en pantallas pequeñas y con mucho escalado.",
        ],
      },
      "0.1.0": {
        better: [
          "Primera versión, con Claude, Codex, GitHub Copilot, Antigravity, OpenCode Go y cuentas que rellenas a mano.",
          "Panel en la bandeja, notificaciones con horario de silencio e historial con tus horas pico.",
          "Actualizaciones firmadas, que solo se instalan cuando tú lo pides.",
        ],
      },
    },
  },
  end: {
    title: "Argos para Windows",
    body: "Versión {version} para Windows de 64 bits (x64). Se descarga desde GitHub y no necesita permisos de administrador.",
    warning:
      "Windows puede avisarte de un editor desconocido, porque el instalador no tiene un certificado de pago.",
    guide: [
      "Cómo comprobar el instalador",
      "https://github.com/JaredChR/QuotaTracker/blob/main/docs/guia-de-uso.md#instalar",
    ],
  },
  footer: {
    label: "Enlaces",
    guide: ["Guía de uso", "https://github.com/JaredChR/QuotaTracker/blob/main/docs/guia-de-uso.md"],
    releases: "Versiones",
    issues: "Informar de un problema",
    legal: "Argos no está afiliado a ninguno de los proveedores ni cuenta con su respaldo. Las marcas son de sus dueños.",
    license: "Licencia MIT o Apache 2.0",
  },
};
