# Guía de uso

[English](user-guide.md)

Argos muestra cuánto te queda en cada suscripción de IA y cuándo se restablece cada límite. Solo observa: nunca cambia de
cuenta ni envía un prompt.

## Instalar

Ejecuta el instalador. No necesita permisos de administrador. Las primeras versiones no tienen firma de editor, así que
Windows SmartScreen puede avisarte. Descárgalo solo de las versiones publicadas del proyecto y, si tienes dudas, compara
su SHA-256 con el publicado.

## Agregar tus cuentas

Pulsa Ctrl+N y elige el proveedor.

| Proveedor | Antes | Qué ocurre |
|---|---|---|
| Claude | Usa Claude Code en este PC | Ves la línea que Argos agrega a la configuración de Claude Code y la aceptas. Los valores llegan cuando Claude Code responde |
| Codex | `npm install -g @openai/codex` | Se abre la página de OpenAI. Una sesión por cuenta |
| GitHub Copilot | `winget install GitHub.Copilot` | Se abre la página de GitHub y pide el código que muestra Argos |
| Antigravity | `agy` 1.6.1 o posterior, con la sesión iniciada | No hay que iniciar sesión |
| OpenCode Go | Crea una clave para Argos | Windows te pide la clave |
| Gemini web y otros | - | Escribes los valores |

Para la segunda cuenta de un proveedor, entra con la otra cuenta en el navegador o usa una ventana privada.

## Leer los números

- La línea bajo el título dice cuántas cuentas tienen cuota y cuál vuelve antes.
- El resumen tiene una fila por cuenta y una columna por límite, en grupos según lo que queda. Un clic en la fila la abre.
- **% libre** es lo que queda de cada límite, y la barra muestra lo mismo. El panel de la bandeja muestra el más ajustado.
  Bajo la barra está lo que falta para el reset. Un guion indica que la cuenta no tiene ese límite. "Desconocido" es desconocido, nunca 0% ni 100%.
- Cada cuenta muestra la antigüedad de sus valores. Si un límite ya se restableció y su valor nuevo no ha llegado, lo dice.
- Claude no tiene horario de consulta. Sus valores envejecen si no usas Claude Code.

## Qué cuenta usar

El primer grupo del resumen, "Mejor para", es la cuenta recomendada. Ahí eliges lo que vas a hacer. El texto de abajo
dice por qué, y "Otras opciones" muestra el resto. En Ajustes eliges qué proveedor va primero en
cada tarea. En la página de una cuenta pones su reserva y su prioridad. Argos nunca cambia de cuenta.

## Análisis

- **Últimos 30 días**: el uso máximo de cada límite, cuántas veces se agotó y una estimación de si alcanza.
- **Historial**: elige la cuenta y luego su límite. Muestra el uso máximo por día, semana o mes, y las horas en que más lo usas.
- **Próximos resets y renovaciones**, y **Gastos**, con el plan y el precio que escribes en la página de cada cuenta.
- **Exportar**: un archivo CSV o JSON en Descargas, sin los nombres de tus cuentas.

## Alertas

En Ajustes eliges los porcentajes, los resets, los problemas y el horario de silencio. Windows muestra las
notificaciones solo si Argos se instaló con su instalador.

## Actualizaciones

Argos pregunta una vez si quieres buscar versiones nuevas cada día. Puedes cambiarlo en Ajustes o buscar en el momento.
Solo consulta a GitHub, e instala una versión solo tras tu clic y con una firma válida.

## Tus datos

Todo está en `%LOCALAPPDATA%\dev.argos.desktop`. Las claves y sesiones están en el Administrador de credenciales de
Windows. Argos no tiene servidor ni telemetría. Los programas oficiales hablan con sus propios proveedores.

## Desinstalar

Usa la Configuración de Windows. Argos restaura la configuración de Claude Code. Si además borras los datos, cierra las
sesiones que abrió. Una sesión de Copilot puede quedar en Windows, porque tu Copilot habitual podría usar la misma.

## Teclas

Ctrl+1 a 4 cambian de página · Ctrl+R sincroniza · Ctrl+N agrega una cuenta · Ctrl+K muestra todos los comandos.
