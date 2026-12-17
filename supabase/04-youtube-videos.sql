-- =====================================================================
-- PublicaYa · 04 · videos de YouTube (id real del video + últimas métricas)
-- Pégalo en Supabase → SQL Editor → New query → Run. Se puede ejecutar más de una vez.
-- Es OPCIONAL para que la app funcione (el id y las cifras ya viajan dentro del historial de cada usuario);
-- esta tabla los guarda también en el servidor, para no perderlos si se cambia de teléfono.
-- =====================================================================
create table if not exists public.youtube_videos (
  id                uuid primary key default gen_random_uuid(),
  user_id           uuid not null references auth.users (id) on delete cascade,
  account_id        uuid references public.social_accounts (id) on delete set null,
  youtube_video_id  text not null check (youtube_video_id ~ '^[A-Za-z0-9_-]{11}$'),
  title             text,
  privacy           text,
  views             bigint,                 -- viewCount real (videos.list part=statistics)
  likes             bigint,                 -- likeCount real; null = el canal oculta los "me gusta"
  stats_at          timestamptz,            -- cuándo se leyeron las cifras
  published_at      timestamptz not null default now(),
  unique (user_id, youtube_video_id)
);
create index if not exists youtube_videos_user_idx on public.youtube_videos (user_id, published_at desc);

alter table public.youtube_videos enable row level security;

-- Cada usuario solo ve y borra lo suyo. Sin políticas de insert/update: solo escriben las Edge Functions (service_role).
drop policy if exists "yt videos: ver los míos"   on public.youtube_videos;
drop policy if exists "yt videos: borrar los míos" on public.youtube_videos;
create policy "yt videos: ver los míos"    on public.youtube_videos for select using (user_id = auth.uid());
create policy "yt videos: borrar los míos" on public.youtube_videos for delete using (user_id = auth.uid());
