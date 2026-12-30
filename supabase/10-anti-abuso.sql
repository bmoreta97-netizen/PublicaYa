-- =====================================================================
-- PublicaYa · 10 · Anti-abuso: una cuenta de red = un usuario, y la prueba de 7 días se usa una sola vez por identidad de red
-- Pégalo en Supabase → SQL Editor → New query → Run. Se puede ejecutar más de una vez.
-- Requiere schema.sql (social_accounts, subscriptions, sync_plan).
--
-- QUÉ HACE
--  a) Un trigger impide que la MISMA cuenta de YouTube / TikTok / Instagram / Facebook (platform + external_id) esté vinculada
--     a dos usuarios de PublicaYa al mismo tiempo. Si se desvincula (o se elimina la cuenta), queda libre. Error: 'account_in_use'.
--  b) Tabla network_identities: guarda SOLO el hash (sha256) de «red:id» y la fecha en que esa identidad usó la prueba gratis.
--     NO guarda tokens, correo, nombre, user_id ni el id en claro. No tiene columna user_id a propósito: «Eliminar cuenta»
--     (delete_user_data) no la toca y el dato sigue sin poder atribuirse a una persona. Es lo único que se conserva tras eliminar la cuenta
--     (prevención de fraude). Hay que decirlo en la política de privacidad (ver public/privacidad.html).
--     Las identidades que NUNCA usaron la prueba se borran solas al desvincular o eliminar la cuenta.
--  c) start_trial(uid): única puerta para dar los 7 días. Exige ≥ 1 cuenta de red vinculada, rechaza si alguna de esas identidades ya usó
--     la prueba (aunque sea de una cuenta de PublicaYa que ya no existe) y, si procede, la marca y crea la suscripción 'trialing' (sync_plan
--     pasa el perfil a Pro). expire_trials() la cierra al vencer (la llama process-scheduled cada 5 min).
--     Solo service_role puede ejecutarlas: la app NUNCA las llama directamente.
--  Límite honesto: X se comparte con el menú del teléfono (sin OAuth ni id estable), así que no se puede verificar.
-- =====================================================================

-- 0) ANTES de crear el trigger: ¿ya hay cuentas de red repetidas entre usuarios distintos? (debe salir vacío; si no, resuélvelo a mano)
--    select platform, external_id, count(distinct user_id) from public.social_accounts
--     where external_id is not null group by 1, 2 having count(distinct user_id) > 1;

-- 1) Hash de identidad (versión fija: no cambiar el prefijo o se pierde la memoria de quién usó la prueba)
create or replace function public.identity_hash(p_platform text, p_external_id text)
returns text language sql immutable as $$
  select encode(sha256(convert_to('publicaya:v1:' || lower(p_platform) || ':' || p_external_id, 'UTF8')), 'hex')
$$;

-- 2) Memoria mínima (solo hash). RLS activo y SIN políticas: ni anon ni usuarios la ven; solo service_role y las funciones de abajo.
create table if not exists public.network_identities (
  id_hash        text primary key,
  platform       public.platform not null,
  first_seen_at  timestamptz not null default now(),
  trial_used_at  timestamptz                          -- null = esta identidad nunca usó la prueba de 7 días
);
alter table public.network_identities enable row level security;
revoke all on public.network_identities from anon, authenticated;

create index if not exists social_accounts_identity_idx on public.social_accounts (platform, external_id) where external_id is not null;

-- 3) a) Una cuenta de red solo puede estar vinculada a un usuario a la vez
create or replace function public.guard_social_identity() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.external_id is null or new.external_id = '' then return new; end if;
  -- candado por identidad: dos vinculaciones simultáneas de usuarios distintos no se cuelan a la vez
  perform pg_advisory_xact_lock(hashtextextended(new.platform::text || ':' || new.external_id, 0));
  if exists (select 1 from public.social_accounts a
              where a.platform = new.platform and a.external_id = new.external_id
                and a.user_id <> new.user_id and a.id is distinct from new.id) then
    raise exception 'account_in_use' using hint = 'Esa cuenta ya está vinculada a otro usuario de PublicaYa.';
  end if;
  insert into public.network_identities (id_hash, platform)
  values (public.identity_hash(new.platform::text, new.external_id), new.platform)
  on conflict (id_hash) do nothing;
  return new;
end $$;
drop trigger if exists social_accounts_identity on public.social_accounts;
create trigger social_accounts_identity before insert or update of external_id on public.social_accounts
  for each row execute function public.guard_social_identity();

-- Al desvincular / eliminar la cuenta: se olvida la identidad si NUNCA usó la prueba (solo se conserva lo necesario contra el abuso)
create or replace function public.forget_unused_identity() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if old.external_id is not null and old.external_id <> '' then
    delete from public.network_identities
     where id_hash = public.identity_hash(old.platform::text, old.external_id) and trial_used_at is null;
  end if;
  return old;
end $$;
drop trigger if exists social_accounts_forget on public.social_accounts;
create trigger social_accounts_forget after delete on public.social_accounts
  for each row execute function public.forget_unused_identity();

-- Cuentas que ya estaban vinculadas antes de este archivo
insert into public.network_identities (id_hash, platform)
select distinct public.identity_hash(platform::text, external_id), platform
  from public.social_accounts where external_id is not null and external_id <> ''
on conflict (id_hash) do nothing;

-- 4) b) Prueba gratis de 7 días: una sola vez por identidad de red
create or replace function public.start_trial(p_uid uuid, p_days int default 7) returns jsonb
language plpgsql security definer set search_path = public as $$
declare hashes text[]; ends timestamptz := now() + make_interval(days => greatest(p_days, 1));
begin
  if p_uid is null then raise exception 'p_uid requerido'; end if;
  perform pg_advisory_xact_lock(hashtextextended('trial:' || p_uid::text, 0));
  if exists (select 1 from public.subscriptions
              where user_id = p_uid and status in ('active', 'trialing') and (current_period_end is null or current_period_end > now())) then
    return jsonb_build_object('allowed', false, 'reason', 'already_pro');
  end if;
  -- identidades reales vinculadas hoy por este usuario (se asegura su fila en la memoria)
  insert into public.network_identities (id_hash, platform)
  select distinct public.identity_hash(a.platform::text, a.external_id), a.platform
    from public.social_accounts a where a.user_id = p_uid and a.external_id is not null and a.external_id <> ''
  on conflict (id_hash) do nothing;
  select array_agg(distinct public.identity_hash(a.platform::text, a.external_id)) into hashes
    from public.social_accounts a where a.user_id = p_uid and a.external_id is not null and a.external_id <> '';
  if hashes is null then
    return jsonb_build_object('allowed', false, 'reason', 'needs_account');   -- sin una red vinculada no se puede comprobar la identidad
  end if;
  perform 1 from public.network_identities where id_hash = any(hashes) for update;
  if exists (select 1 from public.network_identities where id_hash = any(hashes) and trial_used_at is not null) then
    return jsonb_build_object('allowed', false, 'reason', 'trial_already_used');
  end if;
  update public.network_identities set trial_used_at = now() where id_hash = any(hashes);
  insert into public.subscriptions (user_id, provider, status, current_period_end) values (p_uid, 'trial', 'trialing', ends);  -- sync_plan → perfil Pro
  return jsonb_build_object('allowed', true, 'reason', 'ok', 'ends_at', ends);
end $$;
revoke all on function public.start_trial(uuid, int) from public, anon, authenticated;
grant execute on function public.start_trial(uuid, int) to service_role;

-- Cierra las pruebas vencidas (el trigger sync_plan devuelve el perfil a Free si no tiene otra suscripción activa)
create or replace function public.expire_trials() returns int
language plpgsql security definer set search_path = public as $$
declare n int;
begin
  update public.subscriptions set status = 'canceled', updated_at = now()
   where provider = 'trial' and status = 'trialing' and current_period_end <= now();
  get diagnostics n = row_count;
  return n;
end $$;
revoke all on function public.expire_trials() from public, anon, authenticated;
grant execute on function public.expire_trials() to service_role;

notify pgrst, 'reload schema';
