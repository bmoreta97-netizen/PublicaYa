-- =====================================================================
-- PublicaYa · datos de cada cliente (workspaces, cuentas, historial, programadas...)
-- Pégalo en Supabase → SQL Editor → New query → Run.
-- Se puede ejecutar más de una vez sin problema.
-- =====================================================================

create table if not exists public.user_state (
  user_id    uuid not null default auth.uid() references auth.users (id) on delete cascade,
  key        text not null check (key in ('py_ws','py_acc','py_history','py_sched','py_used','py_notifs')),
  value      jsonb,
  updated_at timestamptz not null default now(),
  primary key (user_id, key),
  check (pg_column_size(value) < 2000000)          -- tope de ~2 MB por dato
);

alter table public.user_state enable row level security;

drop policy if exists "estado: ver lo mío"    on public.user_state;
drop policy if exists "estado: crear lo mío"  on public.user_state;
drop policy if exists "estado: editar lo mío" on public.user_state;
drop policy if exists "estado: borrar lo mío" on public.user_state;
create policy "estado: ver lo mío"    on public.user_state for select using (user_id = auth.uid());
create policy "estado: crear lo mío"  on public.user_state for insert with check (user_id = auth.uid());
create policy "estado: editar lo mío" on public.user_state for update using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy "estado: borrar lo mío" on public.user_state for delete using (user_id = auth.uid());

-- Solo usuarios con sesión iniciada; nadie anónimo
revoke all on public.user_state from anon;
grant select, insert, update, delete on public.user_state to authenticated;

-- ---------------------------------------------------------------------
-- Para probar el plan Pro con un cliente real (cámbiale el correo):
--   insert into public.subscriptions (user_id, provider, status)
--   select id, 'manual', 'active' from auth.users where email = 'cliente@correo.com';
-- Para quitárselo:
--   update public.subscriptions set status = 'canceled'
--    where user_id = (select id from auth.users where email = 'cliente@correo.com');
-- ---------------------------------------------------------------------
