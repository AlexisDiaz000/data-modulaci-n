# Arquitectura

## Componentes

- `index.js`: punto único de entrada.
- `src/server.js`: servidor local, API y cierre ordenado.
- `src/connection-manager.js`: dueño exclusivo del ciclo de vida de WhatsApp.
- `src/whatsapp.js`: captura, rescate, reenvío y eventos de WhatsApp.
- `src/network-proxy.js`: conexión alternativa cuando la red directa falla.
- `src/db.js`: persistencia SQLite en `data/modulaciones.sqlite`.
- `public/`: interfaz local.

## Regla principal

Solo puede existir un cliente de WhatsApp y un Chrome usando `sesion/session`. Todos los arranques, reinicios y cierres pasan por `ConnectionManager`.

Estados:

`detenido → iniciando → qr/autenticando → conectado`

En una desconexión recuperable:

`conectado → reconectando → reiniciando → iniciando`

Los intentos simultáneos se agrupan en una sola operación. Al apagar, se cancelan los temporizadores y se espera el cierre de Chrome.

## Red

El modo predeterminado es `auto`:

1. Abre `web.whatsapp.com` directamente.
2. Solo ante un error de red, cierra ese intento.
3. Inicia el proxy local en `127.0.0.1:3781` y prueba una vez por esa ruta.

Configuración opcional en `.env`:

```env
WHATSAPP_PROXY_MODE=auto
```

Valores:

- `auto`: directa y luego proxy.
- `off`: únicamente directa.
- `always`: siempre proxy.

El proxy escucha solo en la computadora local y se cierra junto con el bot.

## Flujo de datos

1. `message_create` recibe un mensaje.
2. Se valida grupo y palabra de activación.
3. Se normaliza texto y se intenta descargar la evidencia.
4. Se inserta una única fila por `message_id`.
5. Se reenvía si la configuración lo permite.
6. La IA completa campos únicamente si está habilitada y disponible.

El rescate y la recolección reutilizan el mismo procesamiento, por lo que un mensaje ya guardado se reconoce como duplicado.

## Protección frente a carreras

- Reiniciar está bloqueado durante recolección o reenvío.
- `start`, `restart` y `stop` están serializados.
- Un evento de un cliente viejo se ignora si ya no es el cliente actual.
- `pupPage.evaluate` solo se usa con una página activa.
- No se cierran pestañas ni se reescribe `node_modules` durante el arranque.

## Dependencias

`whatsapp-web.js` está fijado en `1.34.8`. El proyecto utiliza el paquete instalado sin parches en caliente. Cualquier cambio futuro debe aplicarse mediante una actualización probada o un parche versionado, nunca editando `node_modules` al iniciar.
