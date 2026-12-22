# Guía de uso

[English](user-guide.md)

Cupo muestra cuánto te queda en cada suscripción de IA y cuándo se restablece cada límite. Solo observa: nunca cambia de
cuenta ni envía un prompt.

## Instalar

Ejecuta el instalador. No necesita permisos de administrador. Las primeras versiones no tienen firma de editor, así que
Windows SmartScreen puede avisarte. Descárgalo solo de las versiones publicadas del proyecto y, si tienes dudas, compara
su SHA-256 con el publicado.

## Agregar tus cuentas

Pulsa Ctrl+N y elige el proveedor.

| Proveedor | Antes | Qué ocurre |
|---|---|---|
| Claude | Usa Claude Code en este PC | Ves la línea que Cupo agrega a la configuración de Claude Code y la aceptas. Los valores llegan cuando Claude Code responde |
| Codex | `npm install -g @openai/codex` | Se abre la página de OpenAI. Una sesión por cuenta |
| GitHub Copilot | `winget install GitHub.Copilot` | Se abre la página de GitHub y pide el código que muestra Cupo |
| Antigravity | `agy` 1.6.1 o posterior, con la sesión iniciada | No hay que iniciar sesión |
| OpenCode Go | Crea una clave para Cupo | Windows te pide la clave |
| Gemini web y otros | - | Escribes los valores |

Para la segunda cuenta de un proveedor, entra con la otra cuenta en el navegador o usa una ventana privada.

## Leer los números

- **% libre** es lo que queda del límite más ajustado. "Desconocido" es desconocido, nunca 0% ni 100%.
- Cada cuenta muestra la antigüedad de sus valores. Si un límite ya se restableció y su valor nuevo no ha llegado, lo dice.
- Claude no tiene horario de consulta. Sus valores envejecen si no usas Claude Code.

## Alertas

En Ajustes eliges los porcentajes, los resets, los problemas y el horario de silencio. Windows muestra las
notificaciones solo si Cupo se instaló con su instalador.

## Tus datos

Todo está en `%LOCALAPPDATA%\dev.cupo.desktop`. Las claves y sesiones están en el Administrador de credenciales de
Windows. Cupo no tiene servidor ni telemetría. Los programas oficiales hablan con sus propios proveedores.

## Desinstalar

Usa la Configuración de Windows. Cupo restaura la configuración de Claude Code. Si además borras los datos, cierra las
sesiones que abrió. Una sesión de Copilot puede quedar en Windows, porque tu Copilot habitual podría usar la misma.

## Teclas

Ctrl+1, 2, 3 cambian de página · Ctrl+R sincroniza · Ctrl+N agrega una cuenta · Ctrl+K muestra todos los comandos.
