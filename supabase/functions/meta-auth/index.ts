// meta-auth: devuelve la URL de autorización de Facebook Login for Business (Instagram + Facebook).
// Secretos (solo en Supabase): META_APP_ID, META_CONFIG_ID, META_REDIRECT_URI, PY_SECRET_KEY.
// Body: { app_ws?: string, ret?: string }  →  { ok:true, url }
import { allowedReturn, cors, env, Fail, fail, json, signState, userFrom } from "../_shared/util.ts";

export const GRAPH_VERSION = "v23.0";

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  try {
    const user = await userFrom(req);
    if (!user) throw new Fail("no_session", "Inicia sesión en PublicaYa para conectar Meta.", 401);

    const miss = ["META_APP_ID", "META_CONFIG_ID", "META_REDIRECT_URI", "PY_SECRET_KEY"].filter((n) => !env(n));
    if (miss.length) throw new Fail("not_configured", `Falta configurar Meta en Supabase. Secretos que faltan: ${miss.join(", ")}.`, 500);

    const b = await req.json().catch(() => ({}));
    const app_ws = typeof b.app_ws === "string" ? b.app_ws.slice(0, 40) : "";
    const ret = typeof b.ret === "string" ? b.ret : "";
    if (ret && !allowedReturn(ret)) throw new Fail("bad_return", "Dirección de retorno no permitida.", 400);

    // state firmado (HMAC) con el user_id autenticado; caduca en 10 min
    const state = await signState({ user_id: user.id, app_ws, ret, exp: Date.now() + 10 * 60_000 });

    const q = new URLSearchParams({
      client_id: env("META_APP_ID"),
      redirect_uri: env("META_REDIRECT_URI"),
      state,
      config_id: env("META_CONFIG_ID"),
      response_type: "code",
      override_default_response_type: "true",
    });
    return json({ ok: true, url: `https://www.facebook.com/${GRAPH_VERSION}/dialog/oauth?${q}` });
  } catch (e) { return fail(e); }
});
