// Desconecta una cuenta de TikTok: revoca el permiso en TikTok (si se puede) y borra la cuenta y sus tokens de social_accounts.
import { admin, cors, env, fail, Fail, json, open, userFrom } from "../_shared/util.ts";
import { TT_API } from "../_shared/tiktok.ts";

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  try {
    const user = await userFrom(req);
    if (!user) throw new Fail("no_session", "Inicia sesión en PublicaYa e inténtalo de nuevo.", 401);
    const b = await req.json().catch(() => ({}));
    const id = String(b.account_id || "");
    const sb = admin();
    const { data: acc } = await sb.from("social_accounts").select("id,user_id,platform").eq("id", id).maybeSingle();
    if (!acc || acc.user_id !== user.id || acc.platform !== "tiktok") throw new Fail("no_account", "Esa cuenta no existe o ya estaba desconectada.", 404);
    // revocar en TikTok (si falla no importa: igual se borra aquí)
    try {
      const { data: t } = await sb.from("social_tokens").select("access_token_enc").eq("account_id", id).maybeSingle();
      const tok = t?.access_token_enc ? await open(t.access_token_enc) : "";
      if (tok) await fetch(`${TT_API}/v2/oauth/revoke/`, {
        method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({ client_key: env("TIKTOK_CLIENT_KEY"), client_secret: env("TIKTOK_CLIENT_SECRET"), token: tok }),
      });
    } catch (_) { /* ignorar */ }
    const del = await sb.from("social_accounts").delete().eq("id", id); // social_tokens se borra en cascada
    if (del.error) throw new Fail("db_error", del.error.message, 500);
    return json({ ok: true });
  } catch (e) { return fail(e); }
});
