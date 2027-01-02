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

- Las listas de arriba filtran las cuentas por límite, proveedor o lo que queda. Elige "Semanal" para ver ese límite en todas.
- Un icono gira junto a cada cuenta que se está actualizando. Mientras esperas, puedes sincronizar otra cuenta.
- Si pausas la sincronización automática desde la bandeja o el buscador, se descartan las consultas en espera.
  Las que ya empezaron pueden terminar. Puedes seguir sincronizando a mano las cuentas que no hayas pausado por separado.
- Si al abrirse Argos no puede leer la preferencia de pausa, mantiene la sincronización automática en pausa hasta
  que la reanudes.

## Una cuenta

Tiene tres partes:

- **Límites**: lo que queda en cada uno y cuándo se restablece. Avisa si uno puede agotarse antes al ritmo actual.
- **Historial**: elige un límite y agrupa los datos por día, semana o mes. El uso más alto y las veces que se agotó
  corresponden a los últimos 30 días, 12 semanas o 12 meses, incluido el periodo actual. La hora pico se calcula
  con los aumentos de uso observados en los últimos 90 días.
- **Cuenta**: la suscripción que escribes, el nombre, la sincronización automática, de dónde sale el dato y cómo
  eliminarla.

«A este ritmo» estima si te alcanzará la cuota hasta que se restablezca. Argos necesita lecturas del mismo periodo
que abarquen al menos 30 minutos. Si la última tiene más de tres horas o la hora estimada de agotamiento ya pasó,
la estimación desaparece hasta que haya datos suficientes.

En Ajustes, Datos exporta un archivo CSV o JSON a Descargas, sin los nombres de tus cuentas, y suma lo que cuestan tus
suscripciones.

## Alertas

La campana muestra cuántas notificaciones tienes sin ver. Ábrela y elige una para ir a su cuenta. Pulsa Esc
para volver a la campana. Si marcas una notificación como vista, se queda en la lista y deja de contar.
También puedes borrarlas todas. Si el cambio falla, verás un aviso en la lista y podrás volver a intentarlo.
En Ajustes eliges los porcentajes, los límites que se restablecen, los problemas y el horario de silencio. Windows muestra las
notificaciones solo si Argos se instaló con su instalador.

## Formato de hora

En Ajustes, General hay un interruptor para el formato de 24 horas. Cambia todas las horas que muestra Argos.

## Actualizaciones

Argos pregunta una vez si quieres buscar versiones nuevas cada día. Puedes cambiarlo en Ajustes o buscar en el momento.
Solo consulta a GitHub, e instala una versión solo tras tu clic y con una firma válida.

## Acceso desde el teléfono

Para consultar las lecturas de Windows en Android o iPhone necesitas el PC encendido, sin suspender,
con Argos abierto y [Tailscale](https://tailscale.com/download) en ambos dispositivos. El [plan
Personal](https://tailscale.com/pricing) es gratuito para los usos personales que cumplan sus condiciones.
Instalar Tailscale puede requerir permisos del administrador del PC. Otra VPN puede interferir.

1. Inicia sesión en Tailscale con la misma cuenta en ambos dispositivos. Usa un PC de confianza.
   **Antes de activar HTTPS**, elige nombres neutros: los [registros de certificados](https://tailscale.com/docs/how-to/set-up-https-certificates)
   publican de forma permanente los nombres del PC y de la red. Reserva ese nombre para Argos.
   Otros servicios HTTPS con el mismo nombre pueden recibir la cookie incluso en otro puerto.
2. En Ajustes de Argos, activa el acceso desde el teléfono. Cuando esté activo, ejecuta esto en
   PowerShell y deja la ventana abierta:

   ```powershell
   tailscale serve --https=8444 http://127.0.0.1:47821
   ```

   Si aparece la página de consentimiento, **desmarca Tailscale Funnel** antes de aceptar HTTPS.
   Puede venir marcado por defecto. Usa solo [Serve](https://tailscale.com/docs/features/tailscale-serve).
   No abras puertos públicos ni ignores avisos de certificado.
3. Copia la dirección HTTPS completa de PowerShell y pégala en el navegador del teléfono.
   Conserva `:8444/` al final de `https://…ts.net:8444/`. Sin el puerto puedes abrir otra web.
   Si el mismo nombre ya sirve otra web o usa Funnel, no lo vincules. En Safari, pulsa Compartir →
   Añadir a pantalla de inicio. En Chrome para Android, abre el menú → Añadir a pantalla de inicio.
   Abre el icono nuevo y solicita acceso. Aprueba en Argos en dos minutos solo si iniciaste la
   solicitud y coinciden los ocho dígitos. Rechaza cualquier otra solicitud. Antes de aprobar,
   puedes compartir los nombres de cuentas y modelos para esa sesión. Los alias pueden incluir correos.
4. La página consulta el PC cada 30 segundos mientras está visible y al volver a abrirla. Actualizar
   vuelve a leer lo guardado. El PC conserva sus intervalos habituales. Si compartes los nombres,
   los cambios aparecen en la siguiente lectura. Si los ocultas, verás números que pueden cambiar
   al eliminar cuentas. Para cambiar el permiso, desvincula el teléfono y vuelve a vincularlo.
5. El acceso dura hasta 24 horas para un solo navegador. Para cambiar de navegador o pasar de Safari
   al icono instalado, pulsa **Desvincular** en Ajustes → Teléfono del PC y solicita acceso desde el
   icono. Para dejar de compartir, detén Serve con Ctrl+C y
   desactiva el acceso en Argos. Detén Serve antes de salir de Argos o desinstalarlo. Tras reiniciar
   Argos, activa el acceso y vuelve a vincular el teléfono. La página necesita conexión y no envía alertas.

Si falla la conexión, comprueba que el PC esté activo, ambos dispositivos estén conectados a Tailscale,
Serve siga abierto y la política de red permita TCP 8444. Los dispositivos con etiquetas de Tailscale
carecen de identidad de usuario. Fuentes consultadas el 2027-01-01; falta validar en teléfonos físicos.

## Tus datos

La base de datos está en `%LOCALAPPDATA%\dev.argos.desktop`. Argos guarda las claves en el Administrador de
credenciales de Windows. Argos no tiene servidor central ni telemetría. Los programas oficiales hablan con sus
propios proveedores. El navegador aprobado recibe las lecturas y, si lo autorizas, los nombres de cuentas
y modelos. Las claves quedan en el PC.

Al eliminar una cuenta, se borra su historial de la base de datos activa. Antes de actualizar la estructura de esa
base, Argos guarda una copia en `backups` y conserva hasta tres. Las copias anteriores pueden incluir nombres e
historial. Si restauras una de ellas, la cuenta puede volver a aparecer. Los archivos que hayas exportado a Descargas
también se conservan. Las copias de la base de datos no incluyen las claves.

## Desinstalar

Usa la Configuración de Windows. Si además borras los datos, Argos cierra las
sesiones que abrió. Una sesión de Copilot puede quedar en Windows, porque tu Copilot habitual podría usar la misma.

## Teclas

Ctrl+1 y 2 cambian de página · Esc cierra la cuenta · Ctrl+R sincroniza · Ctrl+N agrega una cuenta · Ctrl+K busca una cuenta o una acción · Las flechas, Inicio y Fin recorren las cuentas. Las demás teclas también funcionan con el buscador abierto.
