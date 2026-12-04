# Guía de la página de consulta

## Decisión de acceso

La consulta se publica en Vercel y se abre sin iniciar sesión. Quien tenga el
enlace puede ver fechas, DT, placas, clientes, novedades, estados y evidencias.
Esa apertura fue una decisión explícita.

Completar vacíos, añadir una modulación, subir una foto o quitar una modulación
de la consulta exige la clave del administrador. Una visita anónima sigue sin
poder crear, editar ni borrar. Las tablas
internas, los identificadores de WhatsApp y la clave secreta del recolector
siguen fuera del navegador. La clave del administrador no es esa clave secreta.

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

## Edición del administrador

En el detalle, el administrador corrige fecha, hora, DT, placa, cliente,
cantidad, novedad, estado, revisión y nota, y puede adjuntar una foto. También
puede añadir una modulación que el recolector no trajo, o quitar de la consulta
una que no corresponde. Esa baja no la vuelve a publicar la sincronización.

Esas correcciones quedan marcadas. Cuando el computador vuelve a sincronizar
el mismo mensaje de WhatsApp, conserva los campos que el administrador ya llenó.
Las modulaciones añadidas a mano no salen del recolector local, así que la
sincronización no las pisa ni las borra.

La clave de acceso queda solo en el computador, en `web/.auditor-acceso`,
fuera de Git. El correo de esa cuenta es `auditor@consulta-modulaciones.app`.

## Despliegue

El proyecto de Vercel usa el equipo `alexisdiaz000s-projects`, el repositorio
`AlexisDiaz000/data-modulaci-n` y el directorio raíz `web`. Cada cambio en
`main` vuelve a publicar la consulta.

La protección de acceso de Vercel debe permanecer desactivada: si se activa,
el enlace pide una cuenta de Vercel y deja de ser una consulta directa.

## Comprobaciones

- Una visita anónima lee la vista y abre una evidencia.
- Una escritura anónima recibe denegación.
- El administrador, con su clave, puede añadir una modulación, completar campos y subir una foto.
- Una sincronización posterior del recolector no borra los campos que el administrador ya corrigió.
- `eventos_auditoria`, `modulacion_revisiones` y `ejecuciones_sincronizacion`
  no se pueden consultar sin la clave secreta.
- El paquete publicado no contiene la clave secreta.
