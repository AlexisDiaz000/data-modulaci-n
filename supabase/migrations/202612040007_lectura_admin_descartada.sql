drop policy if exists "Lectura autenticada de modulaciones" on public.modulaciones;
create policy "Lectura autenticada de modulaciones"
on public.modulaciones for select
to authenticated
using (true);

notify pgrst, 'reload schema';
