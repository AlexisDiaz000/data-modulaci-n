alter table public.modulaciones
    add column if not exists campos_auditor text[] not null default '{}'::text[];

create or replace function public.conservar_edicion_auditor()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
declare
    campos text[] := coalesce(old.campos_auditor, '{}'::text[]);
begin
    if tg_op <> 'UPDATE' then
        return new;
    end if;
    if coalesce(auth.role(), '') is distinct from 'service_role'
       and current_user is distinct from 'service_role' then
        return new;
    end if;

    if 'fecha' = any (campos) then new.fecha := old.fecha; end if;
    if 'hora' = any (campos) then new.hora := old.hora; end if;
    if 'fecha' = any (campos) or 'hora' = any (campos) or 'fecha_hora' = any (campos) then
        new.fecha_hora := old.fecha_hora;
    end if;
    if 'dt' = any (campos) then new.dt := old.dt; end if;
    if 'placa' = any (campos) then new.placa := old.placa; end if;
    if 'cliente' = any (campos) then new.cliente := old.cliente; end if;
    if 'novedad' = any (campos) then new.novedad := old.novedad; end if;
    if 'cantidad' = any (campos) then new.cantidad := old.cantidad; end if;
    if 'estado' = any (campos) then new.estado := old.estado; end if;
    if 'ia_nota' = any (campos) then new.ia_nota := old.ia_nota; end if;
    if 'ia_estado' = any (campos) then new.ia_estado := old.ia_estado; end if;
    if 'evidencia' = any (campos) then
        new.evidencia_ruta := old.evidencia_ruta;
        new.evidencia_mime := old.evidencia_mime;
        new.evidencia_sha256 := old.evidencia_sha256;
        new.evidencia_bytes_original := old.evidencia_bytes_original;
        new.evidencia_bytes_comprimida := old.evidencia_bytes_comprimida;
        new.sin_imagen := old.sin_imagen;
        new.fallo_descarga := old.fallo_descarga;
    end if;
    if coalesce(array_length(campos, 1), 0) > 0 then
        new.completo := old.completo;
        new.campos_auditor := old.campos_auditor;
    end if;
    return new;
end;
$$;

drop trigger if exists modulaciones_01_conservar_auditor on public.modulaciones;
create trigger modulaciones_01_conservar_auditor
before update on public.modulaciones
for each row execute function public.conservar_edicion_auditor();

revoke all on function public.conservar_edicion_auditor() from public, anon, authenticated;
grant execute on function public.conservar_edicion_auditor() to authenticated, service_role;
grant execute on function public.actualizar_marca_temporal() to authenticated;
grant execute on function public.registrar_evento_auditoria() to authenticated;

grant usage, select on sequence public.modulaciones_id_seq to authenticated;

grant insert (
    message_id,
    fecha,
    hora,
    fecha_hora,
    dt,
    placa,
    cliente,
    novedad,
    cantidad,
    texto_completo,
    sin_imagen,
    fallo_descarga,
    completo,
    fuente,
    estado,
    ia_nota,
    ia_estado,
    evidencia_ruta,
    evidencia_mime,
    evidencia_sha256,
    evidencia_bytes_original,
    evidencia_bytes_comprimida,
    campos_auditor
) on table public.modulaciones to authenticated;

grant update (
    fecha,
    hora,
    fecha_hora,
    dt,
    placa,
    cliente,
    novedad,
    cantidad,
    sin_imagen,
    fallo_descarga,
    completo,
    estado,
    ia_nota,
    ia_estado,
    evidencia_ruta,
    evidencia_mime,
    evidencia_sha256,
    evidencia_bytes_original,
    evidencia_bytes_comprimida,
    campos_auditor
) on table public.modulaciones to authenticated;

drop policy if exists "El auditor agrega modulaciones" on public.modulaciones;
create policy "El auditor agrega modulaciones"
on public.modulaciones
for insert
to authenticated
with check (
    fuente = 'manual'
    and message_id ~ '^manual-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
    and chat_id = ''
    and chat_nombre = ''
);

drop policy if exists "El auditor completa modulaciones" on public.modulaciones;
create policy "El auditor completa modulaciones"
on public.modulaciones
for update
to authenticated
using (true)
with check (true);

drop policy if exists "El auditor sube evidencias" on storage.objects;
create policy "El auditor sube evidencias"
on storage.objects
for insert
to authenticated
with check (
    bucket_id = 'modulaciones-evidencias'
    and name ~ '^auditor/[0-9]{4}-[0-9]{2}/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.webp$'
);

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
    evidencia_mime,
    fuente,
    campos_auditor
from public.modulaciones;

grant select (fuente, campos_auditor) on table public.modulaciones to anon;

revoke insert, update, delete, truncate, references, trigger
    on table public.modulaciones from anon;

notify pgrst, 'reload schema';
