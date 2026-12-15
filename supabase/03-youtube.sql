-- =====================================================================
-- PublicaYa · preparación para YouTube real
-- Pégalo en Supabase → SQL Editor → New query → Run. Se puede ejecutar más de una vez.
-- =====================================================================
-- Guarda a qué workspace de la app (w1, w2...) pertenece cada cuenta conectada.
alter table public.social_accounts add column if not exists app_ws text;
