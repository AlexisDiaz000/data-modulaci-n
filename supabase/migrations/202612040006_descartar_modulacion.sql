alter table public.modulaciones
    add column if not exists descartada boolean not null default false;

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

    new.descartada := old.descartada;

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

grant update (descartada) on table public.modulaciones to authenticated;
grant select (descartada) on table public.modulaciones to anon;

drop policy if exists "Lectura anonima de consulta" on public.modulaciones;
create policy "Lectura anonima de consulta"
on public.modulaciones for select
to anon
using (not descartada);

drop policy if exists "Lectura autenticada de modulaciones" on public.modulaciones;
create policy "Lectura autenticada de modulaciones"
on public.modulaciones for select
to authenticated
using (not descartada);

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
from public.modulaciones
where not descartada;

revoke insert, update, delete, truncate, references, trigger
    on table public.modulaciones from anon;

notify pgrst, 'reload schema';
