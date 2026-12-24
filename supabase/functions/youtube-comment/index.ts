// youtube-comment · publica el «primer comentario» en un video de YouTube que PublicaYa acaba de subir (API commentThreads.insert).
// Entrada (POST, con la sesión del usuario):  { video_id: "<id de 11 caracteres>", text: "..." }
// Salida:  { ok:true, comment_id }  |  { ok:false, code, message }
// Es una llamada APARTE de la subida: si falla, el video ya está publicado y no se toca.
// Necesita el permiso youtube.force-ssl (el mismo que usa youtube-delete).
import { admin, cors, fail, Fail, freshToken, json, needSecrets, userFrom } from "../_shared/util.ts";

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  try {
    needSecrets();
    const user = await userFrom(req);
    if (!user) throw new Fail("no_session", "Inicia sesión en PublicaYa e inténtalo de nuevo.", 401);
    const b = await req.json().catch(() => ({}));
    const videoId = String(b?.video_id || "");
    const text = String(b?.text || "").replace(/[<>]/g, "").trim().slice(0, 9000);
    if (!/^[\w-]{11}$/.test(videoId)) throw new Fail("bad_request", "Falta el id del video de YouTube.", 400);
    if (!text) throw new Fail("bad_request", "El comentario está vacío.", 400);

    const sb = admin();
    // Cuentas candidatas: primero la que subió el video (si quedó guardada) y luego las demás de YouTube del usuario.
    const ids: string[] = [];
    const { data: row } = await sb.from("youtube_videos").select("account_id").eq("user_id", user.id).eq("youtube_video_id", videoId).maybeSingle();
    if (row?.account_id) ids.push(row.account_id);
    const { data: accs } = await sb.from("social_accounts").select("id").eq("user_id", user.id).eq("platform", "youtube");
    for (const a of accs || []) if (!ids.includes(a.id)) ids.push(a.id);
    if (!ids.length) throw new Fail("no_account", "No hay ninguna cuenta de YouTube conectada.", 404);

    let scope = false, last: Fail | null = null;
    for (const accountId of ids) {
      try {
        const token = await freshToken(sb, accountId);
        // Un video recién subido puede tardar unos segundos en aceptar comentarios: se reintenta una vez.
        for (let intento = 0; intento < 2; intento++) {
          const r = await fetch("https://www.googleapis.com/youtube/v3/commentThreads?part=snippet", {
            method: "POST",
            headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json; charset=UTF-8" },
            body: JSON.stringify({ snippet: { videoId, topLevelComment: { snippet: { textOriginal: text } } } }),
          });
          const j = await r.json().catch(() => ({}));
          if (r.ok) return json({ ok: true, comment_id: j?.id || null });
          const reason = String(j?.error?.errors?.[0]?.reason || "");
          const msg = String(j?.error?.message || r.status);
          if (r.status === 403 && /insufficient|scope/i.test(reason + " " + msg)) { scope = true; break; }
          if (reason === "commentsDisabled") throw new Fail("comments_disabled", "Los comentarios están desactivados en este video.", 403);
          if ((r.status === 404 || reason === "processingFailure" || reason === "videoNotFound") && intento === 0) { await sleep(4000); continue; }
          if (reason === "quotaExceeded") throw new Fail("quota_exceeded", "Se agotó el cupo diario de la API de YouTube. Inténtalo mañana.", 502);
          last = new Fail("google_error", `YouTube no permitió comentar: ${msg}`, 502);
          break;
        }
      } catch (e) {
        if (e instanceof Fail && (e.code === "comments_disabled" || e.code === "quota_exceeded")) throw e;
        last = e instanceof Fail ? e : new Fail("google_error", String((e as Error)?.message || e), 502);
      }
    }
    if (scope) throw new Fail("scope_missing", "Para comentar en YouTube hay que volver a conectar tu cuenta: desconéctala y conéctala otra vez para dar el permiso.", 403);
    throw last || new Fail("google_error", "No se pudo publicar el comentario en YouTube.", 502);
  } catch (e) {
    return fail(e);
  }
});
