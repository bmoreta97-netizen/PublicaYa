# TikTok en PublicaYa (modo Sandbox)

Misma arquitectura que YouTube: la app **no guarda ninguna clave**. El secreto de TikTok y los tokens viven en Supabase.

## 1. Una sola vez
1. **Secretos en Supabase** (Edge Functions → Secrets): `TIKTOK_CLIENT_KEY`, `TIKTOK_CLIENT_SECRET` y `PY_SECRET_KEY` (el mismo que usa YouTube).
2. **TikTok for Developers → tu app → Login Kit → Redirect URI:**
   `https://bvpddjyzjjirpgwyeuxw.supabase.co/functions/v1/tiktok-callback`
3. **Scopes:** `user.info.basic`, `video.upload`, `video.publish`.
4. **Sandbox → Target users:** agrega la cuenta de TikTok con la que vas a probar. Solo ella puede autorizar la app.
5. **SQL (opcional):** ejecuta `supabase/05-tiktok.sql` (guarda la foto de perfil). Necesita `03-youtube.sql` ya ejecutado.
6. **Desplegar:** GitHub → Actions → «Desplegar funciones de Supabase» → Run workflow. Despliega 5 funciones de TikTok:
   `tiktok-connect`, `tiktok-callback`, `tiktok-upload`, `tiktok-disconnect` y `tiktok-accounts` (esta última lista las cuentas conectadas para la pestaña Cuentas).
7. Sube `public/tiktok.js` y vuelve a compilar el APK.

## 2. Cómo funciona
- **Cuentas → Conectar TikTok:** abre TikTok en el navegador, autorizas y vuelves con `publicaya://auth?tt=ok`.
- **Estudio → Publicar con TikTok:** el video sube a Storage (`<user_id>/tt/...`), `tiktok-upload` lo envía a TikTok (FILE_UPLOAD, un solo trozo, hasta 50 MB) y **borra el archivo temporal** al terminar, con éxito o con error.
- **Historial:** queda registrado el `publish_id` real. TikTok no permite borrar videos por API y no devuelve vistas, así que esas celdas muestran «—».

## 3. Límites del Sandbox (de TikTok, no de PublicaYa)
- Todo se publica como **PRIVADO** (`SELF_ONLY`): solo tú lo ves.
- La cuenta de TikTok debe estar en **modo privado** (Perfil → Ajustes y privacidad → Privacidad → Cuenta privada). Si no, TikTok responde `unaudited_client_can_only_post_to_private_accounts` y la app lo explica.
- Para publicar en público hay que pasar la **auditoría** de TikTok; luego se pone `TT_PRIVACY:'PUBLIC_TO_EVERYONE'` en `public/config.js`.
- TikTok solo recibe **video**. Las imágenes mostrarán un aviso claro.
