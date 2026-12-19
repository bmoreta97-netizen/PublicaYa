// Paso 1 de la conexión: devuelve la dirección de Google donde el usuario autoriza a PublicaYa.
import { allowedReturn, cors, env, fail, Fail, json, needSecrets, REDIRECT_URI, signState, userFrom } from "../_shared/util.ts";

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  try {
    needSecrets();
    const user = await userFrom(req);
    if (!user) throw new Fail("no_session", "Inicia sesión en PublicaYa e inténtalo de nuevo.", 401);
    const b = await req.json().catch(() => ({}));
    const ret = String(b.ret || "publicaya://auth");
    if (!allowedReturn(ret)) throw new Fail("bad_return", "Esa dirección de retorno no está permitida. Agrégala en el secreto ALLOWED_RETURNS (ver docs/YOUTUBE.md).", 400);
    const state = await signState({ uid: user.id, aws: String(b.app_ws || "w1").slice(0, 40), ret, exp: Date.now() + 10 * 60_000, n: crypto.randomUUID() });
    const p = new URLSearchParams({
      client_id: env("YT_CLIENT_ID"), redirect_uri: REDIRECT_URI(), response_type: "code",
      // youtube.force-ssl = permite BORRAR videos (videos.delete); lo usa la función youtube-delete.
      // AVISO: las cuentas conectadas ANTES de añadir este permiso tienen un token sin él. Deben desconectarse y volver a
      // conectarse UNA vez (pestaña Cuentas) para que Google emita un token nuevo con permiso de borrado.
      scope: "https://www.googleapis.com/auth/youtube.upload https://www.googleapis.com/auth/youtube.readonly https://www.googleapis.com/auth/youtube.force-ssl openid email profile",
      access_type: "offline", prompt: "consent select_account", include_granted_scopes: "true", state,
    });
    return json({ ok: true, url: "https://accounts.google.com/o/oauth2/v2/auth?" + p });
  } catch (e) { return fail(e); }
});
