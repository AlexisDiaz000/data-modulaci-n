# Registro de modulaciones

Aplicación local que conecta WhatsApp Web, archiva modulaciones del grupo principal, conserva evidencias, reenvía reportes y permite revisar los campos con IA.

## Inicio rápido

```powershell
npm install
npm start
```

Abre `http://127.0.0.1:3780`.

Usa una sola copia del bot. Para apagarlo, vuelve a la terminal y presiona `Ctrl + C`; espera el mensaje de cierre.

## Operación normal

1. Confirma que la pantalla diga **Conectado**.
2. Usa **Recolectar lo que falta** para volver a leer al menos los últimos 14 días. Un día ya archivado no tapa los días anteriores que quedaron vacíos.
3. Revisa las filas pendientes y el estado de la IA.
4. Usa **Otras acciones** solo para rescates, exportaciones o reenvíos por rango.

## Recuperación

Si aparece “browser is already running” o Chrome quedó abierto:

1. Cierra las demás terminales del bot.
2. Ejecuta `liberar-sesion.bat`.
3. Inicia una sola vez con `npm start`.

El liberador no borra el login, la base de datos ni las imágenes.

## Archivos que no deben borrarse

- `.env`: clave y configuración privada.
- `sesion/`: vínculo de WhatsApp.
- `data/`: base de datos.
- `archivo-modulaciones/`: evidencias descargadas.

## Documentación

- [Instalación](INSTALACION.md)
- [Manual de operación](docs/MANUAL-OPERACION.md)
- [Arquitectura](docs/ARQUITECTURA.md)
- [Auditoría, logros y pendientes](docs/AUDITORIA-ESTADO.md)
