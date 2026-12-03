create or replace view public.consulta_modulaciones
with (security_invoker = true) as
select
    id,
    fecha,
    hora,
    dt,
    placa,
    cliente,
    novedad,
    cantidad,
    estado,
    ia_estado,
    ia_nota,
    completo,
    sin_imagen,
    fallo_descarga,
    evidencia_ruta,
    evidencia_mime
from public.modulaciones;

grant select on table public.consulta_modulaciones to anon, authenticated;

grant select (
    id,
    fecha,
    hora,
    dt,
    placa,
    cliente,
    novedad,
    cantidad,
    estado,
    ia_estado,
    ia_nota,
    completo,
    sin_imagen,
    fallo_descarga,
    evidencia_ruta,
    evidencia_mime
) on table public.modulaciones to anon;

revoke insert, update, delete, truncate, references, trigger
    on table public.modulaciones from anon;
revoke insert, update, delete on table public.consulta_modulaciones from anon;
revoke all on table public.modulacion_revisiones from anon;
revoke all on table public.eventos_auditoria from anon;
revoke all on table public.ejecuciones_sincronizacion from anon;

drop policy if exists "Lectura anonima de consulta" on public.modulaciones;
create policy "Lectura anonima de consulta"
on public.modulaciones for select
to anon
using (true);

drop policy if exists "Lectura anonima de evidencias" on storage.objects;
create policy "Lectura anonima de evidencias"
on storage.objects for select
to anon
using (bucket_id = 'modulaciones-evidencias');

notify pgrst, 'reload schema';
