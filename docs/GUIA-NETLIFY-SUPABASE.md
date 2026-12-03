# Guía de la página de consulta

## Decisión de acceso

La consulta se publica en Vercel y se abre sin iniciar sesión. Quien tenga el
enlace puede ver fechas, DT, placas, clientes, novedades, estados y evidencias.
No puede crear, editar ni borrar registros. Esta apertura fue una decisión
explícita; las tablas internas, los identificadores de WhatsApp y la clave
secreta siguen fuera del navegador.

## Qué publica la página

La aplicación vive en `web/` y lee solo la vista `consulta_modulaciones`.
Las fotos salen del bucket privado `modulaciones-evidencias` mediante una URL
firmada que caduca a los cinco minutos.

Variables públicas de compilación, guardadas en `web/.env.production`:

```env
VITE_SUPABASE_URL=https://zxmlaupumlrdrgygnlma.supabase.co
VITE_SUPABASE_PUBLISHABLE_KEY=<clave publicable>
```

Nunca se configura `SUPABASE_SECRET_KEY`, `service_role` ni una clave
`sb_secret_...` en Vercel.

## Despliegue

El proyecto de Vercel usa el equipo `alexisdiaz000s-projects`, el repositorio
`AlexisDiaz000/data-modulaci-n` y el directorio raíz `web`. Cada cambio en
`main` vuelve a publicar la consulta.

La protección de acceso de Vercel debe permanecer desactivada: si se activa,
el enlace pide una cuenta de Vercel y deja de ser una consulta directa.

## Comprobaciones

- Una visita anónima lee la vista y abre una evidencia.
- Una escritura anónima recibe denegación.
- `eventos_auditoria`, `modulacion_revisiones` y `ejecuciones_sincronizacion`
  no se pueden consultar sin la clave secreta.
- El paquete publicado no contiene la clave secreta.
