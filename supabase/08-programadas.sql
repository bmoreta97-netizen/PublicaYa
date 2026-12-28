-- Paso 8: publicaciones programadas en segundo plano + tokens de notificaciones push (FCM).
-- Ejecuta este archivo completo en Supabase → SQL Editor.

-- ── Tokens de dispositivo (FCM) ─────────────────────────────────────────
create table if not exists public.device_tokens (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null default auth.uid() references auth.users(id) on delete cascade,
  fcm_token   text not null,
  platform    text not null default 'android',
  updated_at  timestamptz not null default now(),
  unique (user_id, fcm_token)
);
alter table public.device_tokens enable row level security;
drop policy if exists "device_tokens own select" on public.device_tokens;
drop policy if exists "device_tokens own insert" on public.device_tokens;
drop policy if exists "device_tokens own update" on public.device_tokens;
drop policy if exists "device_tokens own delete" on public.device_tokens;
create policy "device_tokens own select" on public.device_tokens for select using (auth.uid() = user_id);
create policy "device_tokens own insert" on public.device_tokens for insert with check (auth.uid() = user_id);
create policy "device_tokens own update" on public.device_tokens for update using (auth.uid() = user_id) with check (auth.uid() = user_id);
create policy "device_tokens own delete" on public.device_tokens for delete using (auth.uid() = user_id);

-- ── Publicaciones programadas ───────────────────────────────────────────
-- workspace_id es texto: la app usa ids locales ("w1", ...) para sus espacios de trabajo.
-- nets: [{pid, handle, account_id, text:{title,desc,tags}}]
create table if not exists public.scheduled_posts (
  id             uuid primary key default gen_random_uuid(),
  user_id        uuid not null default auth.uid() references auth.users(id) on delete cascade,
  workspace_id   text,
  video_path     text not null,
  title          text,
  description    text,
  nets           jsonb not null default '[]'::jsonb,
  scheduled_for  timestamptz not null,
  status         text not null default 'pending' check (status in ('pending','processing','done','failed')),
  error_message  text,
  created_at     timestamptz not null default now()
);
create index if not exists scheduled_posts_due_idx on public.scheduled_posts (status, scheduled_for);
create index if not exists scheduled_posts_user_idx on public.scheduled_posts (user_id, scheduled_for);

alter table public.scheduled_posts enable row level security;
drop policy if exists "sched own select" on public.scheduled_posts;
drop policy if exists "sched own insert" on public.scheduled_posts;
drop policy if exists "sched own update" on public.scheduled_posts;
drop policy if exists "sched own delete" on public.scheduled_posts;
create policy "sched own select" on public.scheduled_posts for select using (auth.uid() = user_id);
-- el usuario solo crea filas pendientes; el estado lo avanza el servidor (service_role)
create policy "sched own insert" on public.scheduled_posts for insert with check (auth.uid() = user_id and status = 'pending');
-- el usuario puede editar solo mientras esté pendiente (p. ej. cambiar hora)
create policy "sched own update" on public.scheduled_posts for update using (auth.uid() = user_id and status = 'pending') with check (auth.uid() = user_id and status = 'pending');
create policy "sched own delete" on public.scheduled_posts for delete using (auth.uid() = user_id);
