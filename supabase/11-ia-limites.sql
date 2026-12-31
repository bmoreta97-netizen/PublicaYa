-- =====================================================================
-- PublicaYa · 11 · Límites de uso de IA por plan (usos/generaciones, nunca tokens)
-- Pégalo en Supabase → SQL Editor → New query → Run. Se puede ejecutar más de una vez.
-- Requiere schema.sql (profiles, subscriptions) y, para distinguir la prueba, 10-anti-abuso.sql.
--
-- REGLAS
--  Free / Prueba 7 días ........ 15 usos EN TOTAL (nunca se resetea) · máx. 3 por día
--  Pro Mensual ................. 100 usos por periodo de 30 días · máx. 15 por día
--  Pro Trimestral .............. 150 usos por periodo de 30 días · máx. 20 por día
--  Pro Anual ................... 200 usos por periodo de 30 días · máx. 25 por día
--  · El día se cuenta en hora de Ecuador (America/Guayaquil).
--  · El periodo de 30 días de Pro arranca en el primer uso y se renueva solo (así el plan anual no gasta todo en la primera semana).
--  · La prueba de 7 días (subscriptions.provider = 'trial') cuenta como Free.
--  · Solo service_role llama a ai_reserve / ai_refund (las Edge Functions de Gemini). La app solo lee su saldo con my_ai_quota().
--
-- plan_cycle: ciclo del plan Pro ('monthly' | 'quarterly' | 'yearly'). Hasta que el webhook de pagos lo escriba, todo Pro es 'monthly'.
--  Cuando conectes la pasarela, el webhook (service_role) debe hacer:  update profiles set plan_cycle = '...' where id = <user>;
-- =====================================================================

-- 1) Ciclo del plan Pro (nadie lo cambia desde la app: profiles ya tiene revocado el UPDATE para anon/authenticated)
alter table public.profiles add column if not exists plan_cycle text not null default 'monthly';
do $$ begin
  alter table public.profiles add constraint profiles_plan_cycle_chk check (plan_cycle in ('monthly', 'quarterly', 'yearly'));
exception when duplicate_object then null; end $$;

-- 2) Contadores por usuario. RLS activo y SIN políticas: la app no los lee ni los toca directamente.
create table if not exists public.ai_usage (
  user_id      uuid primary key references auth.users (id) on delete cascade,
  total_used   int  not null default 0,        -- Free / Prueba: usos totales (no se resetea)
  day          date,                           -- día (hora de Ecuador) al que pertenece day_used
  day_used     int  not null default 0,
  period_start timestamptz,                    -- Pro: inicio del periodo de 30 días en curso
  period_used  int  not null default 0,
  updated_at   timestamptz not null default now()
);
alter table public.ai_usage enable row level security;
revoke all on public.ai_usage from anon, authenticated;

-- 3) Límites del usuario según su plan real (la prueba NO cuenta como pago)
create or replace function public.ai_plan(p_uid uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare paid boolean; cyc text;
begin
  select exists (select 1 from public.subscriptions s
                  where s.user_id = p_uid and s.status in ('active', 'trialing') and s.provider <> 'trial'
                    and (s.current_period_end is null or s.current_period_end > now())) into paid;
  if not paid then
    return jsonb_build_object('tier', 'free', 'scope', 'total', 'limit', 15, 'day_limit', 3);
  end if;
  select plan_cycle into cyc from public.profiles where id = p_uid;
  return case coalesce(cyc, 'monthly')
    when 'yearly'    then jsonb_build_object('tier', 'pro', 'cycle', 'yearly',    'scope', 'month', 'limit', 200, 'day_limit', 25)
    when 'quarterly' then jsonb_build_object('tier', 'pro', 'cycle', 'quarterly', 'scope', 'month', 'limit', 150, 'day_limit', 20)
    else                  jsonb_build_object('tier', 'pro', 'cycle', 'monthly',   'scope', 'month', 'limit', 100, 'day_limit', 15)
  end;
end $$;
revoke all on function public.ai_plan(uuid) from public, anon, authenticated;
grant execute on function public.ai_plan(uuid) to service_role;

-- 4) Reserva UN uso antes de llamar a la IA (atómico). ok=false + reason: 'day' | 'month' | 'total'
create or replace function public.ai_reserve(p_uid uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  pl jsonb := public.ai_plan(p_uid);
  u public.ai_usage;
  today date := (now() at time zone 'America/Guayaquil')::date;
  lim int := (pl->>'limit')::int;
  dlim int := (pl->>'day_limit')::int;
  scope text := pl->>'scope';
  used int;
  resets timestamptz;
begin
  if p_uid is null then raise exception 'p_uid requerido'; end if;
  insert into public.ai_usage (user_id) values (p_uid) on conflict (user_id) do nothing;
  select * into u from public.ai_usage where user_id = p_uid for update;

  if u.day is distinct from today then u.day := today; u.day_used := 0; end if;   -- el contador diario se resetea solo
  if scope = 'month' then
    if u.period_start is null then
      u.period_start := now(); u.period_used := 0;
    elsif now() >= u.period_start + interval '30 days' then                        -- el mensual se renueva cada 30 días (solo Pro)
      u.period_start := u.period_start + interval '30 days' * floor(extract(epoch from (now() - u.period_start)) / 2592000)::double precision;
      u.period_used := 0;
    end if;
    used := u.period_used; resets := u.period_start + interval '30 days';
  else
    used := u.total_used; resets := null;
  end if;

  if used >= lim or u.day_used >= dlim then
    update public.ai_usage set day = u.day, day_used = u.day_used, period_start = u.period_start, period_used = u.period_used, updated_at = now()
     where user_id = p_uid;
    return jsonb_build_object('ok', false, 'reason', case when used >= lim then scope else 'day' end,
      'limit', lim, 'day_limit', dlim, 'resets_at', resets);
  end if;

  u.day_used := u.day_used + 1;
  if scope = 'month' then u.period_used := u.period_used + 1; used := u.period_used;
  else u.total_used := u.total_used + 1; used := u.total_used; end if;
  update public.ai_usage set total_used = u.total_used, day = u.day, day_used = u.day_used,
         period_start = u.period_start, period_used = u.period_used, updated_at = now() where user_id = p_uid;
  return jsonb_build_object('ok', true, 'scope', scope, 'limit', lim, 'used', used, 'remaining', lim - used,
    'day_limit', dlim, 'day_remaining', dlim - u.day_used,
    'day', u.day, 'period_start', u.period_start, 'resets_at', resets);
end $$;
revoke all on function public.ai_reserve(uuid) from public, anon, authenticated;
grant execute on function public.ai_reserve(uuid) to service_role;

-- 5) Devuelve el uso si la IA falló (solo si siguen en el mismo día / periodo en que se reservó)
create or replace function public.ai_refund(p_uid uuid, p_day date, p_period timestamptz, p_scope text) returns void
language plpgsql security definer set search_path = public as $$
begin
  update public.ai_usage set day_used = greatest(day_used - 1, 0), updated_at = now() where user_id = p_uid and day = p_day;
  if p_scope = 'month' then
    update public.ai_usage set period_used = greatest(period_used - 1, 0) where user_id = p_uid and period_start = p_period;
  else
    update public.ai_usage set total_used = greatest(total_used - 1, 0) where user_id = p_uid;
  end if;
end $$;
revoke all on function public.ai_refund(uuid, date, timestamptz, text) from public, anon, authenticated;
grant execute on function public.ai_refund(uuid, date, timestamptz, text) to service_role;

-- 6) Saldo para la app (solo lectura, sin consumir). El usuario solo ve el suyo.
create or replace function public.my_ai_quota() returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  uid uuid := auth.uid();
  pl jsonb; u public.ai_usage; scope text; lim int; dlim int; used int; dused int;
  today date := (now() at time zone 'America/Guayaquil')::date;
begin
  if uid is null then return null; end if;
  pl := public.ai_plan(uid); scope := pl->>'scope'; lim := (pl->>'limit')::int; dlim := (pl->>'day_limit')::int;
  select * into u from public.ai_usage where user_id = uid;
  dused := case when u.user_id is not null and u.day = today then u.day_used else 0 end;
  if scope = 'month' then
    used := case when u.user_id is null or u.period_start is null or now() >= u.period_start + interval '30 days' then 0 else u.period_used end;
  else
    used := coalesce(u.total_used, 0);
  end if;
  return jsonb_build_object('scope', scope, 'limit', lim, 'used', used, 'remaining', greatest(lim - used, 0),
    'day_limit', dlim, 'day_remaining', greatest(dlim - dused, 0));
end $$;
revoke all on function public.my_ai_quota() from public, anon;
grant execute on function public.my_ai_quota() to authenticated;

notify pgrst, 'reload schema';
