// Lista las cuentas de TikTok realmente conectadas por el usuario (para mostrarlas en la pestaña Cuentas).
import { admin, cors, fail, Fail, json, userFrom } from "../_shared/util.ts";

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  try {
    const user = await userFrom(req);
    if (!user) throw new Fail("no_session", "Inicia sesión en PublicaYa e inténtalo de nuevo.", 401);
    const sb = admin();
    let q = await sb.from("social_accounts").select("id,handle,app_ws,avatar_url").eq("user_id", user.id).eq("platform", "tiktok").order("created_at");
    if (q.error && /avatar_url/.test(q.error.message || "")) q = await sb.from("social_accounts").select("id,handle,app_ws").eq("user_id", user.id).eq("platform", "tiktok").order("created_at");
    if (q.error) throw new Fail(/app_ws/.test(q.error.message) ? "db_setup" : "db_error", /app_ws/.test(q.error.message) ? "Falta ejecutar supabase/03-youtube.sql." : q.error.message, 500);
    return json({ ok: true, accounts: q.data || [] });
  } catch (e) { return fail(e); }
});
