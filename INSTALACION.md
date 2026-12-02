# Instalación

## Requisitos

- Windows 10 u 11.
- Node.js LTS.
- Una conexión que permita abrir `https://web.whatsapp.com`.
- El celular con acceso a WhatsApp para la primera vinculación.

## Preparar el proyecto

Abre PowerShell en:

```text
C:\Users\USUARIO\Desktop\BOT-REENVIO\BOT-REENVIO
```

Instala dependencias:

```powershell
npm install
```

No edites archivos dentro de `node_modules`.

## Configuración privada

Crea o conserva `.env` en la raíz:

```env
OPENROUTER_API_KEY=
OPENROUTER_MODEL=google/gemma-4-31b-it:free
WHATSAPP_PROXY_MODE=auto
```

`OPENROUTER_API_KEY` es opcional: sin ella la captura funciona y el parser usa reglas locales.

`WHATSAPP_PROXY_MODE` puede ser:

- `auto`: conexión directa y proxy de respaldo.
- `off`: solo directa.
- `always`: siempre mediante el proxy local.

## Primer arranque

```powershell
npm start
```

Abre:

```text
http://127.0.0.1:3780
```

Si aparece un QR:

1. WhatsApp en el celular.
2. Ajustes.
3. Dispositivos vinculados.
4. Vincular un dispositivo.
5. Escanea el QR.

La sesión queda en `sesion/`. En los siguientes arranques no debería pedir QR.

## Elegir grupos

1. En la aplicación abre **Ajustes**.
2. Selecciona **Grupo principal**.
3. Selecciona **Grupo de reportes**.
4. Guarda.

No se necesita `buscar-grupo.js`; fue retirado porque podía competir por la sesión.

## Arranque diario

```powershell
npm start
```

Usa una sola terminal. Espera `WhatsApp conectado` y no cierres la ventana controlada de Chrome.

## Apagado diario

Presiona `Ctrl + C` en la terminal y espera el cierre.

## Actualización

Con el bot apagado:

```powershell
npm install
npm test
```

Después inicia normalmente.

## Recuperación

Si la sesión queda ocupada:

1. Ejecuta `liberar-sesion.bat`.
2. Inicia una sola copia con `npm start`.

No borres la carpeta `sesion` salvo que quieras vincular otro número.

## Datos que deben conservarse

| Ruta | Contenido |
|---|---|
| `.env` | Configuración privada |
| `sesion/` | Vínculo de WhatsApp |
| `data/` | Base SQLite |
| `archivo-modulaciones/` | Evidencias |

`node_modules/` es regenerable con `npm install`.

Consulta el procedimiento diario y problemas frecuentes en [docs/MANUAL-OPERACION.md](docs/MANUAL-OPERACION.md).
