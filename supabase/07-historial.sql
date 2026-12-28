-- =====================================================================
-- PublicaYa · 07 · Historial y métricas en Supabase (para verlos en cualquier dispositivo)
-- Pégalo en Supabase → SQL Editor → New query → Run. Se puede ejecutar más de una vez.
-- La app (con la sesión del usuario) lee y escribe esta tabla directamente; RLS: cada quien solo ve y toca lo suyo.
-- Cada fila = una publicación del Historial. «nets» (jsonb) guarda lo de cada red: cuenta, enlace, id real del video,
-- vistas, me gusta, comentarios, retención, fecha de la última lectura de métricas y si fue eliminada de la red.
-- =====================================================================
create table if not exists public.publication_history (
  user_id     uuid   not null default auth.uid() references auth.users (id) on delete cascade,
  entry_id    bigint not null,                       -- id de la publicación en la app (marca de tiempo en ms)
  name        text   not null,
  date_text   text,                                  -- fecha mostrada en el Historial
  sched       jsonb,                                 -- si fue programada: {ts, at}
  nets        jsonb  not null default '[]'::jsonb,   -- redes + métricas + estado de borrado
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  primary key (user_id, entry_id)
);
create index if not exists publication_history_user_idx on public.publication_history (user_id, entry_id desc);

alter table public.publication_history enable row level security;

drop policy if exists "historial: ver"     on public.publication_history;
drop policy if exists "historial: crear"   on public.publication_history;
drop policy if exists "historial: editar"  on public.publication_history;
drop policy if exists "historial: borrar"  on public.publication_history;
create policy "historial: ver"    on public.publication_history for select using (user_id = auth.uid());
create policy "historial: crear"  on public.publication_history for insert with check (user_id = auth.uid());
create policy "historial: editar" on public.publication_history for update using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy "historial: borrar" on public.publication_history for delete using (user_id = auth.uid());

grant select, insert, update, delete on public.publication_history to authenticated;
