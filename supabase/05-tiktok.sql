-- =====================================================================
-- PublicaYa · 05 · TikTok real
-- Pégalo en Supabase → SQL Editor → New query → Run. Se puede ejecutar más de una vez.
-- Es OPCIONAL: guarda la foto de perfil (avatar_url) de la cuenta de TikTok conectada.
-- Sin esto, TikTok funciona igual; las funciones detectan que falta la columna y la omiten.
-- (También necesita supabase/03-youtube.sql, que crea la columna app_ws.)
-- =====================================================================
alter table public.social_accounts add column if not exists avatar_url text;
