# Auditoría y estado del proyecto

Fecha de revisión: 2 de diciembre de 2026.

## Problemas encontrados

1. Arranque, reconexión automática y botón de reinicio podían abrir clientes simultáneos.
2. Varias copias competían por `sesion/session`.
3. `liberar-sesion.bat` cerraba Chrome, pero dejaba Node activo y capaz de abrirlo otra vez.
4. El arranque reescribía `node_modules/whatsapp-web.js/src/Client.js`.
5. Código personalizado cerraba pestañas mientras Puppeteer las utilizaba, causando `detached Frame` y `Target closed`.
6. `buscar-grupo.js` e `index.legacy.js` podían abrir la misma sesión.
7. No había cierre ordenado ni pruebas del ciclo de vida.
8. La documentación describía el bot anterior y pasos ya inexistentes.

## Hitos logrados

- Implementado un dueño único para la sesión de WhatsApp.
- Arranques y reinicios simultáneos se agrupan.
- Reconexiones tienen espera limitada y cancelable.
- Conexión directa como ruta principal; proxy local solo como respaldo.
- Eliminadas las modificaciones automáticas de dependencias.
- Restaurado `whatsapp-web.js` oficial y fijado en la versión `1.34.8`.
- Añadido cierre de WhatsApp, Chrome, proxy y servidor.
- Reemplazada la liberación de sesión por una rutina dirigida al proceso correcto.
- Eliminados `buscar-grupo.js` e `index.legacy.js`.
- Agregadas pruebas del ciclo de vida.
- Conservados `.env`, `sesion/`, `data/` y `archivo-modulaciones/`.

## Verificación realizada

- WhatsApp conectó con la sesión existente y el número configurado.
- La conexión activa utilizó modo `direct`.
- Tres solicitudes simultáneas de reinicio generaron un solo reinicio.
- Después del reinicio se observó un Node y una raíz de Chrome para la sesión.
- El liberador terminó correctamente sin borrar el login.
- El servidor respondió con `SKIP_WHATSAPP=1`.
- Las siete pruebas automatizadas pasaron.
- Durante la validación entraron mensajes nuevos en tiempo real, confirmando captura y persistencia.
- La recolección final encontró 4 modulaciones nuevas, reconoció 2 duplicadas y terminó sin fallos.
- El archivo quedó actualizado al 2 de diciembre con 126 registros.

## Auditoría de dependencias

Antes de las actualizaciones compatibles, `npm audit` reportó 23 vulnerabilidades: 1 crítica, 15 altas y 7 moderadas.

Después de `npm audit fix` sin `--force`:

- se eliminó la vulnerabilidad crítica;
- quedaron 18 vulnerabilidades transitivas: 11 altas y 7 moderadas;
- las restantes pertenecen principalmente al árbol de Puppeteer/`whatsapp-web.js` y a ExcelJS;
- `npm audit` propone cambios regresivos o incompatibles para eliminarlas.

No se ejecutó `npm audit fix --force` porque pretende cambiar `whatsapp-web.js` y ExcelJS a versiones que pueden romper conexión y exportación. Deben revisarse cuando exista una actualización compatible probada.

## Consolidación en Supabase

Fecha de carga inicial: 3 de diciembre de 2026.

- 128 registros locales sincronizados y 128 registros remotos.
- 26 evidencias comprimidas a WebP y subidas al bucket privado.
- Tamaño original: 9.101.635 bytes. Tamaño comprimido: 3.749.942 bytes.
- Fallos de la carga: 0.
- Una visita anónima recibe HTTP 401.
- Las 11 pruebas automáticas pasaron.

## Tareas pendientes

1. Mantener pública la consulta de Vercel, limitada la edición a la clave del administrador y privada la clave del recolector.
2. Evaluar una versión futura de `whatsapp-web.js` que actualice Puppeteer sin regresiones.
3. Evaluar reemplazo o actualización mayor de ExcelJS para corregir su dependencia de `uuid`.
4. Ejecutar una prueba mensual de recuperación: apagar, liberar, iniciar y recolectar.
5. Añadir respaldo automático de `data/` y `archivo-modulaciones/`.
6. Considerar migrar desde automatización de WhatsApp Web a una API oficial si el proceso se vuelve crítico para la operación.

## Limitaciones conocidas

- WhatsApp Web puede cambiar sin aviso.
- La disponibilidad de mensajes históricos depende de lo que WhatsApp entregue al navegador.
- El modelo gratuito de IA puede estar ocupado; esto no debe detener la captura.
- La aplicación debe ejecutarse en una sola computadora y una sola instancia.
