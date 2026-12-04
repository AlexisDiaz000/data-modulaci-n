# Manual de operación

## Encender

1. Abre PowerShell en la carpeta `BOT-REENVIO`.
2. Ejecuta `npm start`.
3. Espera `WhatsApp conectado`.
4. Abre `http://127.0.0.1:3780`.
5. Deja abiertas la terminal y la ventana de WhatsApp que controla el bot.

No ejecutes una segunda copia.

## Apagar

1. En la terminal del bot presiona `Ctrl + C`.
2. Espera `Registro cerrado sin dejar la sesión abierta`.
3. Después puedes cerrar la terminal.

No cierres primero Chrome ni termines Node desde el Administrador de tareas salvo que el programa esté bloqueado.

## Recolectar días faltantes

La pantalla indica la última fecha archivada.

1. Confirma **Conectado**.
2. Pulsa **Recolectar lo que falta**.
3. Espera el mensaje final.
4. Comprueba el mes actual y las filas nuevas.

La operación vuelve a leer al menos los últimos 14 días. Si el archivo está más atrasado, empieza en la fecha más antigua guardada. Un día con registros no oculta los días anteriores que quedaron vacíos. También entra un mensaje sin la palabra «modulación» cuando trae un DT o una placa junto con cliente, novedad o cantidad. Los `message_id` evitan duplicados.

## Reiniciar WhatsApp

Usa **Ajustes → Reiniciar WhatsApp** una sola vez. Mientras el estado diga iniciando, autenticando o reconectando, el botón permanece deshabilitado.

El reinicio se bloquea si hay una recolección en curso.

## Liberar una sesión trabada

Síntomas:

- “The browser is already running”.
- Chrome quedó abierto sin que el registro responda.
- El puerto 3780 pertenece a una copia anterior del bot.

Procedimiento:

1. Cierra las demás terminales que hayas abierto para el bot.
2. Ejecuta `liberar-sesion.bat`.
3. Confirma que diga que no borró el login ni los datos.
4. Ejecuta `npm start` una sola vez.

El script:

- detiene el Node que escucha en `127.0.0.1:3780`;
- cierra únicamente Chrome que usa `sesion/session`;
- elimina archivos temporales de bloqueo después de verificar que Chrome cerró.

## Vincular otro número

Haz antes una copia de `sesion/`.

1. Apaga el bot.
2. Borra `sesion/session` solo si realmente vas a cambiar el número.
3. Ejecuta `npm start`.
4. Escanea el QR desde WhatsApp → Dispositivos vinculados.

No borres `data/` ni `archivo-modulaciones/`.

## Problemas frecuentes

### Conectando durante varios minutos

- Abre `https://web.whatsapp.com` en el navegador normal.
- Comprueba la red.
- Usa Reiniciar una vez.
- Si persiste, apaga y ejecuta `liberar-sesion.bat`.

### Error de sesión

Lee el mensaje de recuperación en la pantalla. No pulses Reiniciar repetidamente: las solicitudes simultáneas ya se agrupan, pero no aceleran la conexión.

### La IA no revisa

La captura de WhatsApp continúa aunque el modelo gratuito esté ocupado. La fila queda en **Sin revisar** y puede organizarse después.

### No aparecen mensajes nuevos

- Confirma el grupo principal en Ajustes.
- Confirma que el mensaje contiene una palabra configurada.
- Usa **Recolectar lo que falta**.

## Respaldo

Con el bot apagado, respalda:

- `.env`
- `sesion/`
- `data/`
- `archivo-modulaciones/`

`node_modules/` no necesita respaldo; se reconstruye con `npm install`.

## Sincronización con Supabase

La pantalla muestra **En nube** y **Por subir**. El bot intenta enviar la cola
al guardar, al editar y cada minuto. Si Supabase o internet fallan, la fila
permanece local y WhatsApp sigue funcionando.

Para configurar una computadora:

1. Copia `.env.example` como `.env` si todavía no existe.
2. Completa `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY` y
   `SUPABASE_SECRET_KEY`.
3. La clave secreta se obtiene en Supabase y no debe copiarse a documentación,
   capturas, GitHub ni Netlify.
4. Reinicia el bot.

Operaciones:

```powershell
# Ver la cola sin enviar nada
npm run supabase:dry-run

# Enviar registros pendientes y evidencias
npm run supabase:sync

# Comparar cola, registros remotos y archivos
npm run supabase:validate
```

También se puede usar **Otras acciones → Sincronizar nube**. Un error no requiere
recolectar WhatsApp otra vez: corrige la red o credencial y vuelve a sincronizar.

Estados:

- `pendiente`: espera el primer envío o una edición reciente;
- `sincronizando`: envío en curso;
- `sincronizado`: Supabase confirmó el upsert;
- `error`: se conserva localmente y se reintentará.

No borres `data/modulaciones.sqlite` después de sincronizar: sigue siendo la cola
y el respaldo operativo local.
