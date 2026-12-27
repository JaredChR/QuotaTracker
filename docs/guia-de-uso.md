# Guía de uso

[English](user-guide.md)

Argos muestra cuánto te queda en cada suscripción de IA y cuándo se restablece cada límite. Solo observa: nunca cambia de
cuenta ni envía un prompt.

## Instalar

Ejecuta el instalador. No necesita permisos de administrador. Las primeras versiones no tienen firma de editor, así que
Windows SmartScreen puede avisarte. Descárgalo solo de las versiones publicadas del proyecto y, si tienes dudas, compara
su SHA-256 con el de `SHA256SUMS.txt`, en la misma página.

## Agregar tus cuentas

Pulsa Ctrl+N y elige el proveedor.

| Proveedor | Antes | Qué ocurre |
|---|---|---|
| Claude | Claude Code 2.1.354 o posterior, con la sesión iniciada: abre una terminal y escribe `claude` | No hay que iniciar sesión. Cuenta todo tu uso de Claude, también el de la app de escritorio |
| Codex | `npm install -g @openai/codex` | Se abre la página de OpenAI. Una sesión por cuenta |
| GitHub Copilot | `winget install GitHub.Copilot` | Se abre la página de GitHub y pide el código que muestra Argos |
| Antigravity | `agy` 1.6.1 o posterior, con la sesión iniciada | No hay que iniciar sesión |
| OpenCode Go | Crea una clave para Argos | Windows te pide la clave |
| Gemini web y otros | - | Escribes los valores |

Para la segunda cuenta de un proveedor, entra con la otra cuenta en el navegador o usa una ventana privada.

Antes de conectar, conviene saber esto:

- **GitHub Copilot**: su CLI le pide a GitHub permisos amplios, que incluyen tus repositorios y gists, y Argos no puede
  reducirlos. La CLI guarda la sesión en el Administrador de credenciales de Windows.
- **Claude**: Anthropic restringe el acceso automatizado a sus servicios y no dice nada del comando que ejecuta Argos.
- **Codex**: OpenAI deja seguir a las apps locales o de código abierto que ya usan este acceso, y no aclara qué pasa con
  las nuevas.
- **Antigravity**: Google permite que otros programas ejecuten su CLI sin cambios. Sus términos no mencionan este comando.

Argos solo ejecuta los programas oficiales, nunca ve tu sesión, y puedes pausar una cuenta cuando quieras.

## Leer los números

- Cuotas tiene una fila por cuenta, siempre en el mismo lugar. Un clic en la fila la abre, y Esc la cierra.
- El número de la fila es del límite que aparece en la columna Límite, el que frena antes a la cuenta. La última columna dice cuándo se restablece.
- **% libre** es lo que queda, y la barra muestra lo mismo. Un límite agotado muestra cuándo vuelve. "Desconocido" es
  desconocido, nunca 0% ni 100%. El panel de la bandeja tiene las mismas filas, y un clic en una cuenta la abre.
- Una fila no dice nada de la antigüedad cuando sus valores son recientes. "Sin actualizar desde hace" avisa de lo contrario. Si un límite ya se restableció y su valor nuevo no ha llegado, lo dice.

- Las listas de arriba filtran las cuentas por límite, proveedor o disponible. Elige "Semanal" para ver ese límite en todas.
- Mientras Argos sincroniza, gira un icono pequeño en cada cuenta que aún no ha respondido. Las demás ya están al día.

## Una cuenta

Tiene tres partes:

- **Límites**: lo que queda en cada uno y cuándo se restablece. Avisa si uno puede agotarse antes al ritmo actual.
- **Historial**: el uso más alto, las veces que se agotó, tu hora pico y el uso por día, semana o mes.
  "A este ritmo" dice si el límite te alcanza hasta que se restablezca. Es una estimación y necesita algo de uso para aparecer.
- **Cuenta**: la suscripción que escribes, el nombre, la sincronización automática, de dónde sale el dato y cómo
  eliminarla.

En Ajustes, Datos exporta un archivo CSV o JSON a Descargas, sin los nombres de tus cuentas, y suma lo que cuestan tus
suscripciones.

## Alertas

La campana de la barra de arriba muestra cuántas tienes. Haz clic para verlas, y en una de ellas para abrir su cuenta.
Márcalas como vistas para que dejen de contar sin perderlas, o bórralas todas.
En Ajustes eliges los porcentajes, los límites que se restablecen, los problemas y el horario de silencio. Windows muestra las
notificaciones solo si Argos se instaló con su instalador.

## Formato de hora

En Ajustes, General hay un interruptor para el formato de 24 horas. Cambia todas las horas que muestra Argos.

## Actualizaciones

Argos pregunta una vez si quieres buscar versiones nuevas cada día. Puedes cambiarlo en Ajustes o buscar en el momento.
Solo consulta a GitHub, e instala una versión solo tras tu clic y con una firma válida.

## Tus datos

Todo está en `%LOCALAPPDATA%\dev.argos.desktop`. Las claves y sesiones están en el Administrador de credenciales de
Windows. Argos no tiene servidor ni telemetría. Los programas oficiales hablan con sus propios proveedores.

## Desinstalar

Usa la Configuración de Windows. Si además borras los datos, Argos cierra las
sesiones que abrió. Una sesión de Copilot puede quedar en Windows, porque tu Copilot habitual podría usar la misma.

## Teclas

Ctrl+1 y 2 cambian de página · Esc cierra la cuenta · Ctrl+R sincroniza · Ctrl+N agrega una cuenta · Ctrl+K busca una cuenta o una acción. Las demás teclas también funcionan con el buscador abierto.
