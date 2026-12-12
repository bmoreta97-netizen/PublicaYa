-- =====================================================================
-- PublicaYa · esquema de base de datos para Supabase (PostgreSQL)
-- Pégalo completo en: Supabase → SQL Editor → New query → Run
-- Es seguro ejecutarlo una sola vez en un proyecto nuevo.
-- =====================================================================

-- ---------- Tipos ----------
create type public.plan_tier     as enum ('free', 'pro');
create type public.platform      as enum ('tiktok', 'instagram', 'youtube', 'facebook', 'x');
create type public.post_kind     as enum ('video', 'image');
create type public.post_status   as enum ('scheduled', 'processing', 'published', 'partial', 'failed', 'cancelled');
create type public.target_status as enum ('pending', 'processing', 'published', 'failed', 'removed');

-- ---------- Perfiles (1 fila por usuario; el plan lo cambia SOLO el servidor) ----------
create table public.profiles (
  id               uuid primary key references auth.users (id) on delete cascade,
  email            text,
  plan             public.plan_tier not null default 'free',
  free_posts_used  int  not null default 0,          -- Free: 3 publicaciones de prueba
  created_at       timestamptz not null default now()
);

-- ¿Es Pro este usuario? (se usa en límites y métricas)
create function public.is_pro(uid uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((select plan = 'pro' from public.profiles where id = uid), false)
$$;

-- ---------- Suscripciones (las escribe el webhook de pagos con service_role) ----------
create table public.subscriptions (
  id                       uuid primary key default gen_random_uuid(),
  user_id                  uuid not null references auth.users (id) on delete cascade,
  provider                 text not null,                 -- 'lemonsqueezy' | 'stripe'
  provider_customer_id     text,
  provider_subscription_id text unique,
  status                   text not null,                 -- active, trialing, past_due, canceled...
  current_period_end       timestamptz,
  created_at               timestamptz not null default now(),
  updated_at               timestamptz not null default now()
);
create index on public.subscriptions (user_id);

-- El plan del perfil se calcula solo a partir de la suscripción
create function public.sync_plan() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  update public.profiles p
     set plan = case when exists (
           select 1 from public.subscriptions s
            where s.user_id = new.user_id
              and s.status in ('active', 'trialing')
              and (s.current_period_end is null or s.current_period_end > now())
         ) then 'pro'::public.plan_tier else 'free'::public.plan_tier end
   where p.id = new.user_id;
  return new;
end $$;
create trigger subscriptions_sync_plan
  after insert or update on public.subscriptions
  for each row execute function public.sync_plan();

-- ---------- Workspaces (Free: 1 · Pro: los que quiera) ----------
create table public.workspaces (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null default auth.uid() references auth.users (id) on delete cascade,
  name       text not null check (char_length(name) between 1 and 60),
  created_at timestamptz not null default now()
);
create index on public.workspaces (user_id);

create function public.limit_workspaces() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_pro(new.user_id)
     and (select count(*) from public.workspaces where user_id = new.user_id) >= 1 then
    raise exception 'plan_limit_workspaces' using hint = 'El plan Free permite 1 workspace.';
  end if;
  return new;
end $$;
create trigger workspaces_limit before insert on public.workspaces
  for each row execute function public.limit_workspaces();

-- Al registrarse: crea perfil + workspace "Personal"
create function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into public.profiles (id, email) values (new.id, new.email);
  insert into public.workspaces (user_id, name) values (new.id, 'Personal');
  return new;
end $$;
create trigger on_auth_user_created after insert on auth.users
  for each row execute function public.handle_new_user();

-- ---------- Cuentas de redes conectadas ----------
-- Las crea la Edge Function de OAuth (service_role). El cliente solo las lee o desconecta.
create table public.social_accounts (
  id           uuid primary key default gen_random_uuid(),
  user_id      uuid not null references auth.users (id) on delete cascade,
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  platform     public.platform not null,
  handle       text not null,                -- "@mi_cuenta"
  external_id  text,                         -- id de la cuenta en la red
  created_at   timestamptz not null default now(),
  unique (workspace_id, platform, handle)
);
create index on public.social_accounts (user_id);
create index on public.social_accounts (workspace_id);

create function public.limit_accounts() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_pro(new.user_id) and exists (
       select 1 from public.social_accounts
        where workspace_id = new.workspace_id and platform = new.platform) then
    raise exception 'plan_limit_accounts' using hint = 'El plan Free permite 1 cuenta por red.';
  end if;
  return new;
end $$;
create trigger social_accounts_limit before insert on public.social_accounts
  for each row execute function public.limit_accounts();

-- Tokens OAuth: NUNCA legibles desde la app. Solo service_role (Edge Functions).
-- Guárdalos cifrados (la Edge Function los cifra con una clave guardada en Secrets).
create table public.social_tokens (
  account_id        uuid primary key references public.social_accounts (id) on delete cascade,
  access_token_enc  text not null,
  refresh_token_enc text,
  expires_at        timestamptz,
  scopes            text[],
  updated_at        timestamptz not null default now()
);

-- ---------- Publicaciones ----------
create table public.posts (
  id               uuid primary key default gen_random_uuid(),
  user_id          uuid not null default auth.uid() references auth.users (id) on delete cascade,
  workspace_id     uuid not null references public.workspaces (id) on delete cascade,
  kind             public.post_kind not null,
  title            text not null default '',
  description      text not null default '',
  hashtags         text not null default '',
  text_by_platform jsonb not null default '{}',   -- { "tiktok": {title,desc,tags}, ... }
  media_paths      text[] not null default '{}',   -- rutas en Storage: <user_id>/<post_id>/archivo
  cover_path       text,
  options          jsonb not null default '{}',   -- { ffmpeg: true, subtitles: {size,color,pos} }
  status           public.post_status not null default 'processing',
  scheduled_at     timestamptz,
  timezone         text,
  created_at       timestamptz not null default now(),
  published_at     timestamptz,
  check (status <> 'scheduled' or scheduled_at is not null)
);
create index on public.posts (user_id, created_at desc);
create index posts_due_idx on public.posts (scheduled_at) where status = 'scheduled';

-- Free: 3 publicaciones de prueba (cuenta también las programadas)
create function public.limit_posts() returns trigger
language plpgsql security definer set search_path = public as $$
declare used int;
begin
  if public.is_pro(new.user_id) then return new; end if;
  select free_posts_used into used from public.profiles where id = new.user_id for update;
  if used >= 3 then
    raise exception 'plan_limit_posts' using hint = 'El plan Free permite 3 publicaciones de prueba.';
  end if;
  update public.profiles set free_posts_used = used + 1 where id = new.user_id;
  return new;
end $$;
create trigger posts_limit before insert on public.posts
  for each row execute function public.limit_posts();

-- Resultado por red de cada publicación
create table public.post_targets (
  id                  uuid primary key default gen_random_uuid(),
  post_id             uuid not null references public.posts (id) on delete cascade,
  user_id             uuid not null default auth.uid() references auth.users (id) on delete cascade,
  account_id          uuid not null references public.social_accounts (id) on delete cascade,
  platform            public.platform not null,
  status              public.target_status not null default 'pending',
  attempts            int not null default 0,
  last_error          text,
  external_id         text,
  external_url        text,
  views               bigint,            -- métrica: SOLO Pro (ver vista my_post_targets)
  retention_pct       numeric(5,2),      -- métrica: SOLO Pro
  published_at        timestamptz,
  removed_at          timestamptz,
  metrics_updated_at  timestamptz,
  unique (post_id, account_id)
);
create index on public.post_targets (user_id);
create index on public.post_targets (post_id);

-- Vista para la app: las métricas salen vacías si el usuario es Free
create view public.my_post_targets as
select t.id, t.post_id, t.account_id, t.platform, t.status, t.attempts, t.last_error,
       t.external_url, t.published_at, t.removed_at,
       case when public.is_pro(auth.uid()) then t.views         end as views,
       case when public.is_pro(auth.uid()) then t.retention_pct end as retention_pct
  from public.post_targets t
 where t.user_id = auth.uid();

-- Avisos persistentes (fallos de publicaciones programadas, etc.). Los crea el servidor.
create table public.notifications (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null references auth.users (id) on delete cascade,
  message    text not null,
  created_at timestamptz not null default now(),
  read_at    timestamptz
);
create index on public.notifications (user_id, created_at desc);

-- ---------- Cola de programadas: la usa la Edge Function publish-due ----------
create function public.claim_due_posts(batch int default 10) returns setof public.posts
language sql security definer set search_path = public as $$
  update public.posts set status = 'processing'
   where id in (select id from public.posts
                 where status = 'scheduled' and scheduled_at <= now()
                 order by scheduled_at
                 for update skip locked
                 limit batch)
  returning *;
$$;
revoke all on function public.claim_due_posts(int) from public, anon, authenticated;

-- =====================================================================
-- SEGURIDAD (RLS): cada usuario solo ve y toca lo suyo
-- =====================================================================
alter table public.profiles        enable row level security;
alter table public.subscriptions   enable row level security;
alter table public.workspaces      enable row level security;
alter table public.social_accounts enable row level security;
alter table public.social_tokens   enable row level security;   -- sin políticas = nadie desde la app
alter table public.posts           enable row level security;
alter table public.post_targets    enable row level security;
alter table public.notifications   enable row level security;

create policy "perfil: ver el mío"        on public.profiles      for select using (id = auth.uid());
create policy "suscripción: ver la mía"   on public.subscriptions for select using (user_id = auth.uid());

create policy "workspaces: ver"     on public.workspaces for select using (user_id = auth.uid());
create policy "workspaces: crear"   on public.workspaces for insert with check (user_id = auth.uid());
create policy "workspaces: editar"  on public.workspaces for update using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy "workspaces: borrar"  on public.workspaces for delete using (user_id = auth.uid());

create policy "cuentas: ver"      on public.social_accounts for select using (user_id = auth.uid());
create policy "cuentas: borrar"   on public.social_accounts for delete using (user_id = auth.uid());

create policy "posts: ver"     on public.posts for select using (user_id = auth.uid());
create policy "posts: crear"   on public.posts for insert with check (
  user_id = auth.uid()
  and status in ('processing', 'scheduled')     -- el cliente no puede marcarla como "publicada"
  and exists (select 1 from public.workspaces w where w.id = workspace_id and w.user_id = auth.uid()));
create policy "posts: cancelar programada" on public.posts for update
  using (user_id = auth.uid() and status = 'scheduled')
  with check (user_id = auth.uid() and status in ('scheduled', 'cancelled'));
create policy "posts: borrar"  on public.posts for delete using (user_id = auth.uid());

create policy "destinos: ver"   on public.post_targets for select using (user_id = auth.uid());
create policy "destinos: crear" on public.post_targets for insert with check (
  user_id = auth.uid()
  and exists (select 1 from public.posts p          where p.id = post_id    and p.user_id = auth.uid())
  and exists (select 1 from public.social_accounts a where a.id = account_id and a.user_id = auth.uid()));

create policy "avisos: ver"      on public.notifications for select using (user_id = auth.uid());
create policy "avisos: marcar"   on public.notifications for update using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy "avisos: borrar"   on public.notifications for delete using (user_id = auth.uid());

-- Las métricas (views, retention_pct) no se pueden leer directo de la tabla: la app usa my_post_targets
revoke select on public.post_targets from anon, authenticated;
grant  select (id, post_id, user_id, account_id, platform, status, attempts, last_error,
               external_id, external_url, published_at, removed_at, metrics_updated_at)
       on public.post_targets to authenticated;
grant  select on public.my_post_targets to authenticated;

-- Tokens y suscripciones: nada de escritura desde la app
revoke all on public.social_tokens from anon, authenticated;
revoke insert, update, delete on public.subscriptions, public.profiles from anon, authenticated;

-- =====================================================================
-- STORAGE: bucket privado "media" (videos, imágenes, portadas)
-- Cada usuario solo accede a su carpeta: media/<user_id>/...
-- =====================================================================
insert into storage.buckets (id, name, public, file_size_limit)
values ('media', 'media', false, 52428800)   -- 50 MB (límite del plan gratis de Supabase; súbelo si pasas a Pro)
on conflict (id) do nothing;

create policy "media: ver lo mío"    on storage.objects for select to authenticated
  using (bucket_id = 'media' and (storage.foldername(name))[1] = auth.uid()::text);
create policy "media: subir a lo mío" on storage.objects for insert to authenticated
  with check (bucket_id = 'media' and (storage.foldername(name))[1] = auth.uid()::text);
create policy "media: borrar lo mío"  on storage.objects for delete to authenticated
  using (bucket_id = 'media' and (storage.foldername(name))[1] = auth.uid()::text);

-- =====================================================================
-- PROGRAMACIÓN (opcional, cuando tengas la Edge Function "publish-due"):
-- activa las extensiones pg_cron y pg_net en Database → Extensions y luego:
--
-- select cron.schedule('publish-due', '* * * * *', $$
--   select net.http_post(
--     url     := 'https://TU-PROYECTO.supabase.co/functions/v1/publish-due',
--     headers := jsonb_build_object('Authorization','Bearer '||current_setting('app.settings.cron_secret', true))
--   );
-- $$);
-- =====================================================================
