// youtube-delete · borra un video de YouTube del usuario (API videos.delete).
// Entrada (POST, con la sesión del usuario):  { id: "<id del video de YouTube, 11 caracteres>" }
// Salida:  { ok:true, deleted:true }  |  { ok:true, deleted:false, already:true }  (ya no existía)  |  { ok:false, code, message }
// Necesita que la cuenta se haya conectado con el permiso de YouTube que incluye borrar (youtube.force-ssl).
// Las cuentas conectadas antes de añadir ese permiso deben desconectarse y volver a conectarse UNA vez.
import { cors, json, fail, Fail, admin, needSecrets, userFrom, freshToken } from "../_shared/util.ts";

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  try {
    needSecrets();
    const user = await userFrom(req);
    if (!user) throw new Fail("auth_required", "Inicia sesión para borrar videos.", 401);
    const body = await req.json().catch(() => ({}));
    const id = String(body?.id || "");
    if (!/^[\w-]{11}$/.test(id)) throw new Fail("bad_request", "Falta el id del video de YouTube.", 400);

    const sb = admin();
    // Cuentas candidatas: primero la que subió el video (si quedó guardada) y luego las demás del usuario.
    const ids: string[] = [];
    const { data: row } = await sb.from("youtube_videos").select("account_id").eq("user_id", user.id).eq("youtube_video_id", id).maybeSingle();
    if (row?.account_id) ids.push(row.account_id);
    const { data: accs } = await sb.from("social_accounts").select("id").eq("user_id", user.id);
    for (const a of accs || []) if (!ids.includes(a.id)) ids.push(a.id);
    if (!ids.length) throw new Fail("no_account", "No hay ninguna cuenta de YouTube conectada.", 404);

    let notFound = 0, scope = false, last: Fail | null = null;
    for (const accountId of ids) {
      try {
        const token = await freshToken(sb, accountId);
        const r = await fetch(`https://www.googleapis.com/youtube/v3/videos?id=${encodeURIComponent(id)}`, {
          method: "DELETE", headers: { Authorization: `Bearer ${token}` },
        });
        if (r.status === 204 || r.status === 200) {
          // Se quita también el registro guardado en el servidor (si la tabla existe; si no, no pasa nada).
          await sb.from("youtube_videos").delete().eq("user_id", user.id).eq("youtube_video_id", id).then(() => {}, () => {});
          return json({ ok: true, deleted: true });
        }
        const j = await r.json().catch(() => ({}));
        const reason = String(j?.error?.errors?.[0]?.reason || "");
        if (r.status === 404 || reason === "videoNotFound") { notFound++; continue; }
        if (r.status === 403 && /insufficient|scope/i.test(reason + " " + (j?.error?.message || ""))) { scope = true; continue; }
        last = new Fail("google_error", `YouTube no permitió borrar el video: ${j?.error?.message || r.status}`, 502);
      } catch (e) {
        if (e instanceof Fail) last = e; else last = new Fail("google_error", String((e as Error)?.message || e), 502);
      }
    }
    if (scope) throw new Fail("scope_missing", "Para borrar videos de YouTube hay que volver a conectar tu cuenta: desconéctala y conéctala otra vez para dar el permiso de borrado.", 403);
    if (notFound === ids.length) return json({ ok: true, deleted: false, already: true }); // en ninguna cuenta existe: ya estaba borrado
    throw last || new Fail("google_error", "No se pudo borrar el video en YouTube.", 502);
  } catch (e) {
    return fail(e);
  }
});
