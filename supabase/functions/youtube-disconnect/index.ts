// Desconecta una cuenta de YouTube: revoca el permiso en Google y borra la cuenta y sus tokens.
import { admin, cors, fail, Fail, json, open, userFrom } from "../_shared/util.ts";

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  try {
    const user = await userFrom(req);
    if (!user) throw new Fail("no_session", "Inicia sesión en PublicaYa e inténtalo de nuevo.", 401);
    const b = await req.json().catch(() => ({}));
    const id = String(b.account_id || "");
    const sb = admin();
    const { data: acc } = await sb.from("social_accounts").select("id,user_id,platform").eq("id", id).maybeSingle();
    if (!acc || acc.user_id !== user.id || acc.platform !== "youtube") throw new Fail("no_account", "Esa cuenta no existe o ya estaba desconectada.", 404);
    // revocar en Google (si falla no importa: igual se borra aquí)
    try {
      const { data: t } = await sb.from("social_tokens").select("refresh_token_enc,access_token_enc").eq("account_id", id).maybeSingle();
      const tok = t?.refresh_token_enc ? await open(t.refresh_token_enc) : t?.access_token_enc ? await open(t.access_token_enc) : "";
      if (tok) await fetch("https://oauth2.googleapis.com/revoke", { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ token: tok }) });
    } catch (_) { /* ignorar */ }
    const del = await sb.from("social_accounts").delete().eq("id", id);
    if (del.error) throw new Fail("db_error", del.error.message, 500);
    return json({ ok: true });
  } catch (e) { return fail(e); }
});
