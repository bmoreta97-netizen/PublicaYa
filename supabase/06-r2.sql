-- =====================================================================
-- PublicaYa · 06 · Almacenamiento temporal en Cloudflare R2 (tope duro de 8 GB)
-- Pégalo en Supabase → SQL Editor → New query → Run. Se puede ejecutar más de una vez.
-- Solo lo usan las funciones r2-upload y r2-delete (service_role). La app nunca toca esta tabla.
-- =====================================================================
create table if not exists public.r2_temp_files (
  id          uuid primary key default gen_random_uuid(),
  object_key  text not null unique,
  size_bytes  bigint not null check (size_bytes > 0),
  status      text not null default 'pending' check (status in ('pending', 'active', 'deleted')),
  created_at  timestamptz not null default now(),
  expires_at  timestamptz not null default (now() + interval '24 hours')
);
create index if not exists r2_temp_files_live_idx on public.r2_temp_files (status, expires_at);

-- RLS activo y SIN políticas: ni anon ni usuarios autenticados pueden leer o escribir; solo service_role.
alter table public.r2_temp_files enable row level security;

-- Reserva atómica: suma lo usado (pending/active no vencidos) y, si cabe, inserta la fila como 'pending'.
-- El candado evita que dos subidas simultáneas se "cuelen" a la vez pasando el tope.
-- Una reserva 'pending' dura 2 h (si la subida nunca se confirma, libera el cupo); al confirmar pasa a 24 h.
create or replace function public.r2_reserve(p_key text, p_size bigint, p_max bigint)
returns jsonb language plpgsql security definer set search_path = public as $$
declare used bigint;
begin
  perform pg_advisory_xact_lock(hashtext('r2_temp_files'));
  select coalesce(sum(size_bytes), 0) into used
    from public.r2_temp_files
   where status in ('pending', 'active') and expires_at > now();
  if used + p_size > p_max then
    return jsonb_build_object('ok', false, 'used', used);
  end if;
  insert into public.r2_temp_files (object_key, size_bytes, status, expires_at)
  values (p_key, p_size, 'pending', now() + interval '2 hours');
  return jsonb_build_object('ok', true, 'used', used + p_size);
end $$;
revoke all on function public.r2_reserve(text, bigint, bigint) from public, anon, authenticated;
grant execute on function public.r2_reserve(text, bigint, bigint) to service_role;
