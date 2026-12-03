grant select, insert, update, delete on table
  public.modulaciones,
  public.modulacion_revisiones,
  public.eventos_auditoria,
  public.ejecuciones_sincronizacion
to service_role;

grant usage, select on all sequences in schema public to service_role;

grant execute on function public.registrar_evento_auditoria() to service_role;
grant execute on function public.actualizar_marca_temporal() to service_role;
