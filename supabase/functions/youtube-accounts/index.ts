// Lista las cuentas de YouTube realmente conectadas por el usuario (para mostrarlas en la pestaña Cuentas).
import { admin, cors, fail, Fail, json, userFrom } from "../_shared/util.ts";

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  try {
    const user = await userFrom(req);
    if (!user) throw new Fail("no_session", "Inicia sesión en PublicaYa e inténtalo de nuevo.", 401);
    const { data, error } = await admin().from("social_accounts").select("id,handle,app_ws").eq("user_id", user.id).eq("platform", "youtube").order("created_at");
    if (error) throw new Fail(/app_ws/.test(error.message) ? "db_setup" : "db_error", /app_ws/.test(error.message) ? "Falta ejecutar supabase/03-youtube.sql." : error.message, 500);
    return json({ ok: true, accounts: data || [] });
  } catch (e) { return fail(e); }
});
