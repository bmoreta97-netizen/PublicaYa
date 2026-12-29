-- =====================================================================
-- PublicaYa · 09 · Eliminar cuenta de verdad (requisito de Google Play)
-- Pégalo en Supabase → SQL Editor → New query → Run. Se puede ejecutar más de una vez.
-- Lo usa la Edge Function «delete-account» (con la clave de servicio): borra los datos del usuario en TODAS las tablas de
-- public que tengan una columna user_id (scheduled_posts, device_tokens, publication_history, workspaces, social_accounts, posts…).
-- Después la función borra el usuario de Auth y sus archivos (Cloudflare R2 y Supabase Storage).
-- La app NUNCA llama a esta función directamente: solo service_role puede ejecutarla.
-- =====================================================================
create or replace function public.delete_user_data(p_uid uuid)
returns void language plpgsql security definer set search_path = public as $$
declare r record; pass int;
begin
  if p_uid is null then raise exception 'p_uid requerido'; end if;
  -- Varias pasadas: si una tabla depende de otra sin ON DELETE CASCADE, se reintenta cuando la otra ya se borró.
  for pass in 1..4 loop
    for r in
      select c.table_name
        from information_schema.columns c
        join information_schema.tables t on t.table_schema = c.table_schema and t.table_name = c.table_name
       where c.table_schema = 'public' and c.column_name = 'user_id' and t.table_type = 'BASE TABLE'
    loop
      begin
        execute format('delete from public.%I where user_id = $1', r.table_name) using p_uid;
      exception when foreign_key_violation then null;
      end;
    end loop;
  end loop;
  -- Tablas cuya clave es el id del usuario (perfil) y tablas sin user_id que cuelgan de él
  begin delete from public.profiles where id = p_uid; exception when undefined_table or undefined_column or foreign_key_violation then null; end;
  begin delete from public.r2_temp_files where object_key like p_uid::text || '/%'; exception when undefined_table then null; end;
end $$;

revoke all on function public.delete_user_data(uuid) from public, anon, authenticated;
grant execute on function public.delete_user_data(uuid) to service_role;
