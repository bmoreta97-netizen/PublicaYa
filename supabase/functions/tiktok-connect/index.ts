// Paso 1 de la conexión con TikTok: devuelve la dirección de TikTok donde el usuario autoriza a PublicaYa.
// Misma arquitectura que youtube-connect: la app abre esa dirección en el navegador y TikTok vuelve a tiktok-callback.
import { allowedReturn, cors, env, fail, Fail, json, signState, userFrom } from "../_shared/util.ts";
import { needTikTok, TT_REDIRECT, TT_SCOPES } from "../_shared/tiktok.ts";

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  try {
    needTikTok();
    const user = await userFrom(req);
    if (!user) throw new Fail("no_session", "Inicia sesión en PublicaYa e inténtalo de nuevo.", 401);
    const b = await req.json().catch(() => ({}));
    const ret = String(b.ret || "publicaya://auth");
    if (!allowedReturn(ret)) throw new Fail("bad_return", "Esa dirección de retorno no está permitida. Agrégala en el secreto ALLOWED_RETURNS.", 400);
    // "state" firmado: lleva el user_id (uid), el workspace de la app y a dónde volver; caduca en 10 minutos.
    const state = await signState({ uid: user.id, aws: String(b.app_ws || "w1").slice(0, 40), ret, exp: Date.now() + 10 * 60_000, n: crypto.randomUUID() });
    const p = new URLSearchParams({
      client_key: env("TIKTOK_CLIENT_KEY"), scope: TT_SCOPES, response_type: "code", redirect_uri: TT_REDIRECT(), state,
    });
    return json({ ok: true, url: "https://www.tiktok.com/v2/auth/authorize/?" + p });
  } catch (e) { return fail(e); }
});
