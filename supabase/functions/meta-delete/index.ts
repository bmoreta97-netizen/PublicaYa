// meta-delete: borra un Reel/video publicado en Instagram o en una Página de Facebook (Graph API: DELETE /{id}).
// Entrada (POST, con la sesión del usuario): { platform: "instagram"|"facebook", id: "<id del Reel/video>", account_id: "<uuid de social_accounts>" }
// Salida:  { ok:true, deleted:true }  |  { ok:true, deleted:false, already:true }  (ya no existía)  |  { ok:false, code, message }
// Códigos: auth_expired · scope_missing (faltan permisos al conectar) · delete_unsupported (Meta no permite borrarlo por API) · meta_error
import { admin, cors, Fail, fail, json, open, userFrom } from "../_shared/util.ts";

const G = "https://graph.facebook.com/v23.0";
const NAME: Record<string, string> = { instagram: "Instagram", facebook: "Facebook" };
const IG_NO_DELETE = "Instagram no permite borrar Reels por API. Bórralo desde la app de Instagram y pulsa Quitar registro.";

async function call(path: string, token: string, method = "GET") {
  const r = await fetch(`${G}/${path}${path.includes("?") ? "&" : "?"}access_token=${encodeURIComponent(token)}`, { method });
  const j = await r.json().catch(() => ({}));
  return { ok: r.ok && !j.error && j.success !== false, j, code: Number(j?.error?.code || 0), msg: String(j?.error?.message || "") };
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  try {
    const user = await userFrom(req);
    if (!user) throw new Fail("no_session", "Inicia sesión en PublicaYa para borrar publicaciones.", 401);
    const b = await req.json().catch(() => ({}));
    const platform = String(b.platform || ""), id = String(b.id || ""), accountId = String(b.account_id || "");
    if (!NAME[platform] || !/^\d{5,}(_\d+)?$/.test(id) || !accountId) throw new Fail("bad_request", "Faltan datos para borrar la publicación.", 400);

    const sb = admin();
    const { data: acc } = await sb.from("social_accounts").select("id,user_id,platform").eq("id", accountId).maybeSingle();
    if (!acc || acc.user_id !== user.id || acc.platform !== platform) throw new Fail("no_account", `Esa cuenta de ${NAME[platform]} ya no está conectada. Conéctala de nuevo.`, 404);
    const { data: t } = await sb.from("social_tokens").select("access_token_enc").eq("account_id", accountId).maybeSingle();
    if (!t) throw new Fail("auth_expired", "Esta cuenta no tiene permisos guardados. Desconéctala y vuelve a conectarla.", 401);
    const token = await open(t.access_token_enc);

    const markGone = async () => { // el registro deja de figurar como publicado (si existe en post_targets; si no, no pasa nada)
      await sb.from("post_targets").update({ status: "removed", removed_at: new Date().toISOString() })
        .eq("user_id", user.id).eq("platform", platform).eq("external_id", id).then(() => {}, () => {});
    };

    const d = await call(id, token, "DELETE");
    if (d.ok) { await markGone(); return json({ ok: true, deleted: true }); }
    if (d.code === 190) throw new Fail("auth_expired", `Meta cerró el acceso a tu cuenta de ${NAME[platform]}. Desconéctala y vuelve a conectarla.`, 401);
    if (d.code === 10 || d.code === 200 || d.code === 299) {
      if (platform === "instagram") throw new Fail("delete_unsupported", IG_NO_DELETE, 422); // (#10) Insufficient permissions: no se pide reconectar
      throw new Fail("scope_missing", `Falta un permiso para borrar en ${NAME[platform]} (${d.msg || "permiso denegado"}). Desconecta y vuelve a conectar la cuenta aceptando todos los permisos.`, 403);
    }
    if (d.code === 100 || d.code === 803 || d.code === 33) {
      // «No existe» y «no se puede borrar así» llegan con el mismo error 100: se distingue comprobando si el objeto todavía se puede leer.
      const g = await call(`${id}?fields=id`, token);
      if (!g.ok && (g.code === 100 || g.code === 803 || g.code === 33)) { await markGone(); return json({ ok: true, deleted: false, already: true }); }
      if (g.ok) {
        throw new Fail("delete_unsupported", platform === "instagram"
          ? IG_NO_DELETE
          : "Facebook no permitió borrar este video por API. Bórralo desde tu Página de Facebook y pulsa Quitar registro.", 422);
      }
    }
    throw new Fail("meta_error", `${NAME[platform]} no permitió borrar la publicación: ${d.msg || "error " + d.code}`, 502);
  } catch (e) { return fail(e); }
});
