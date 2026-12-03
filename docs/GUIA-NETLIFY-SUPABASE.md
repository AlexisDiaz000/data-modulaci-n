# Guía para la página de auditoría

## Alcance de la siguiente etapa

La página será una aplicación de consulta desplegada en Netlify. Leerá
directamente Supabase y no dependerá de que el bot o la computadora local estén
encendidos. Esta etapa deja los datos preparados, pero no publica todavía la
interfaz.

## Modelo de acceso

1. Crear cada auditor en **Supabase → Authentication → Users**.
2. La página inicia sesión con Supabase Auth.
3. RLS permite consultar tablas y evidencias solo con una sesión autenticada.
4. Las imágenes se muestran mediante URL firmada de corta duración.
5. La página no permite escribir hasta definir roles y flujos de aprobación.

Nunca se debe configurar `SUPABASE_SECRET_KEY`, `service_role` ni una clave
`sb_secret_...` en Netlify. Las variables públicas serán:

```env
VITE_SUPABASE_URL=https://zxmlaupumlrdrgygnlma.supabase.co
VITE_SUPABASE_PUBLISHABLE_KEY=<clave publicable>
```

## Pantallas recomendadas

- Inicio de sesión.
- Resumen por mes, estado, IA, faltantes y sincronización.
- Tabla con búsqueda y filtros de fecha.
- Detalle de una modulación con evidencia.
- Historial de revisiones y eventos de auditoría.
- Estado de las últimas ejecuciones de sincronización.

## Despliegue

1. Crear la aplicación web en una carpeta separada del recolector.
2. Conectar el repositorio a Netlify.
3. Añadir únicamente URL y clave publicable a las variables del sitio.
4. Configurar la URL de Netlify en **Authentication → URL Configuration** de
   Supabase.
5. Añadir las rutas de retorno de inicio de sesión.
6. Probar que una visita anónima no puede leer tablas ni Storage.
7. Probar con un auditor autenticado y cerrar sesión.

## Controles antes de publicar

- Mantener el bucket `modulaciones-evidencias` como privado.
- Aplicar una política de contraseñas y MFA para administradores.
- No guardar tokens de sesión en logs.
- Limitar las URLs firmadas a pocos minutos.
- Añadir encabezados CSP, `X-Content-Type-Options` y `Referrer-Policy`.
- Revisar que ningún bundle contenga la clave secreta.
- Crear respaldo y política de retención antes de dar acceso a terceros.
