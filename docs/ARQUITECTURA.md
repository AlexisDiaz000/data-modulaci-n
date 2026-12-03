# Arquitectura

## Componentes

- `index.js`: punto único de entrada.
- `src/server.js`: servidor local, API y cierre ordenado.
- `src/connection-manager.js`: dueño exclusivo del ciclo de vida de WhatsApp.
- `src/whatsapp.js`: captura, rescate, reenvío y eventos de WhatsApp.
- `src/network-proxy.js`: conexión alternativa cuando la red directa falla.
- `src/db.js`: persistencia SQLite en `data/modulaciones.sqlite`.
- `src/supabase/`: cliente remoto, compresión y sincronización.
- `supabase/migrations/`: esquema, RLS, auditoría y Storage versionados.
- `scripts/supabase-sync.js`: backfill y verificación manual.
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
7. El cambio entra en la cola SQLite y se intenta sincronizar en segundo plano.

El rescate y la recolección reutilizan el mismo procesamiento, por lo que un mensaje ya guardado se reconoce como duplicado.

## Persistencia híbrida

SQLite sigue siendo la fuente operativa del recolector: WhatsApp puede guardar y
consultar registros aunque no haya internet o Supabase esté caído. Cada fila
mantiene `sync_estado`, número de intentos, último error y fecha de confirmación.

Supabase es el repositorio consolidado para auditoría:

- `modulaciones`: una fila única por `message_id`;
- `modulacion_revisiones`: historial funcional para la futura web;
- `eventos_auditoria`: copia automática antes de actualizar o eliminar;
- `ejecuciones_sincronizacion`: métricas de cada envío;
- bucket privado `modulaciones-evidencias`.

La sincronización sube primero la evidencia y después hace `upsert` del registro.
Las imágenes se autorrotan, limitan a 1600 px y convierten a WebP calidad 72. El
original nunca se elimina del computador. La ruta remota usa el SHA-256 del WebP,
por lo que los reintentos son idempotentes.

Una edición local vuelve a marcar la fila como pendiente. Una eliminación crea
una marca local hasta que registro y archivo remotos se eliminan. La captura de
WhatsApp no espera ninguna de estas operaciones.

## Seguridad de Supabase

- La clave secreta vive solo en `.env`; nunca se entrega al navegador.
- La clave publicable no puede escribir tablas ni Storage.
- RLS permite lectura únicamente a usuarios `authenticated`.
- El bucket no es público.
- La futura web deberá iniciar sesión con Supabase Auth y usar exclusivamente la
  clave publicable.

## Protección frente a carreras

- Reiniciar está bloqueado durante recolección o reenvío.
- `start`, `restart` y `stop` están serializados.
- Un evento de un cliente viejo se ignora si ya no es el cliente actual.
- `pupPage.evaluate` solo se usa con una página activa.
- No se cierran pestañas ni se reescribe `node_modules` durante el arranque.

## Dependencias

`whatsapp-web.js` está fijado en `1.34.8`. El proyecto utiliza el paquete instalado sin parches en caliente. Cualquier cambio futuro debe aplicarse mediante una actualización probada o un parche versionado, nunca editando `node_modules` al iniciar.
