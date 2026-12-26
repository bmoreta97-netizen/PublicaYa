// Paso 3: sube el video (ya guardado en Storage por la app) a YouTube con la API oficial, en streaming.
// Los tokens salen de la base de datos (cifrados); el secreto de Google nunca llega a la app.
import { admin, cors, fail, Fail, freshToken, json, needSecrets, userFrom } from "../_shared/util.ts";
import { getObject, MAX_SINGLE_FILE_BYTES, mimeOf, ownsKey, r2Client } from "../_shared/r2.ts";

const REASON: Record<string, [string, string]> = {
  quotaExceeded: ["quota_exceeded", "Se agotó el cupo diario de la API de YouTube. Inténtalo mañana."],
  uploadLimitExceeded: ["upload_limit", "Tu canal llegó al límite de subidas de hoy. Inténtalo mañana."],
  youtubeSignupRequired: ["no_channel", "Esa cuenta de Google no tiene canal de YouTube. Créalo en youtube.com y vuelve a conectar."],
  insufficientPermissions: ["scope_missing", "Falta el permiso de subir videos. Desconecta y vuelve a conectar la cuenta."],
  forbidden: ["forbidden", "YouTube rechazó la subida (permisos o proyecto de Google sin verificar). Revisa la pantalla de consentimiento."],
  invalidTitle: ["bad_metadata", "El título no es válido para YouTube. Cámbialo (máx. 100 caracteres)."],
  invalidDescription: ["bad_metadata", "La descripción no es válida para YouTube. Revísala."],
  invalidTags: ["bad_metadata", "Los hashtags/etiquetas no son válidos para YouTube. Revísalos."],
  mediaBodyRequired: ["upload_failed", "YouTube no recibió el video completo. Inténtalo otra vez."],
};
function ytError(status: number, j: any) {
  const r = j?.error?.errors?.[0]?.reason || "";
  const m = REASON[r];
  if (m) return new Fail(m[0], m[1], 502);
  if (status === 401) return new Fail("auth_expired", "Google cerró el acceso. Desconecta y vuelve a conectar tu cuenta de YouTube.", 401);
  return new Fail("youtube_error", `YouTube respondió con error ${status}${r ? ` (${r})` : ""}: ${j?.error?.message || "sin detalle"}`, 502);
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  try {
    needSecrets();
    const user = await userFrom(req);
    if (!user) throw new Fail("no_session", "Inicia sesión en PublicaYa e inténtalo de nuevo.", 401);
    const b = await req.json().catch(() => ({}));
    // El video viene de Cloudflare R2 (r2_key: lo borra la app con r2-delete cuando TODAS las redes terminan) o, como antes, de Supabase Storage (path).
    const r2key = String(b.r2_key || ""), path = r2key ? "" : String(b.path || ""), accountId = String(b.account_id || "");
    if (!accountId || (!path && !r2key)) throw new Fail("bad_request", "Faltan datos de la subida.");
    if (r2key) { if (!ownsKey(user.id, r2key)) throw new Fail("forbidden", "Ese archivo no es tuyo.", 403); }
    else if (!path.startsWith(user.id + "/") || path.includes("..")) throw new Fail("forbidden", "Ese archivo no es tuyo.", 403);

    const sb = admin();
    const { data: acc } = await sb.from("social_accounts").select("id,user_id,platform").eq("id", accountId).maybeSingle();
    if (!acc || acc.user_id !== user.id || acc.platform !== "youtube") throw new Fail("no_account", "Esa cuenta de YouTube no está conectada. Conéctala de nuevo.", 404);

    // Datos del video (por defecto PRIVADO: más seguro mientras pruebas; se cambia con YT_PRIVACY en config.js)
    const privacy = ["private", "unlisted", "public"].includes(b.privacy) ? b.privacy : "private";
    const title = String(b.title || "Video").replace(/[<>]/g, "").trim().slice(0, 100) || "Video";
    let desc = String(b.description || "").replace(/[<>]/g, "").slice(0, 4900);
    if (b.shorts !== false && !/#shorts/i.test(title + desc)) desc = (desc ? desc + "\n\n" : "") + "#Shorts";
    const tags = (Array.isArray(b.tags) ? b.tags : []).map((t: any) => String(t).replace(/[<>,]/g, "").slice(0, 30)).filter(Boolean).slice(0, 15);

    // El video guardado en Storage (se lee en streaming, sin cargarlo entero en memoria)
    let src: Response;
    if (r2key) {
      src = await getObject(r2Client(), r2key);
    } else {
      const signed = await sb.storage.from("media").createSignedUrl(path, 900);
      if (signed.error || !signed.data) throw new Fail("file_missing", "El video no llegó al servidor. Vuelve a intentarlo.", 404);
      src = await fetch(signed.data.signedUrl);
    }
    const size = Number(src.headers.get("content-length") || 0);
    if (!src.ok || !src.body || !size) throw new Fail("file_missing", "No se pudo leer el video guardado. Vuelve a intentarlo.", 404);
    if (r2key && size > MAX_SINGLE_FILE_BYTES) throw new Fail("too_big", "El video pesa más de 150 MB.", 413);
    const ct = r2key ? mimeOf(r2key) : (src.headers.get("content-type") || "");
    const type = ct.startsWith("video/") ? ct : "video/mp4";

    const token = await freshToken(sb, accountId);

    // 1) abrir la subida reanudable
    const init = await fetch("https://www.googleapis.com/upload/youtube/v3/videos?uploadType=resumable&part=snippet,status", {
      method: "POST",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json; charset=UTF-8", "X-Upload-Content-Length": String(size), "X-Upload-Content-Type": type },
      body: JSON.stringify({ snippet: { title, description: desc, tags, categoryId: "22" }, status: { privacyStatus: privacy, selfDeclaredMadeForKids: false } }),
    });
    if (!init.ok) throw ytError(init.status, await init.json().catch(() => null));
    const session = init.headers.get("location");
    if (!session) throw new Fail("youtube_error", "YouTube no devolvió la dirección de subida.", 502);

    // 2) enviar el video
    const put = await fetch(session, { method: "PUT", headers: { "Content-Type": type, "Content-Length": String(size) }, body: src.body, duplex: "half" } as any);
    const j = await put.json().catch(() => null);
    if (!put.ok || !j?.id) throw ytError(put.status, j);

    if (!r2key) await sb.storage.from("media").remove([path]).catch(() => {});   // con R2 NO se borra aquí: otras redes pueden necesitar el mismo archivo
    const real = j.status?.privacyStatus || privacy;
    // Guarda el id real del video (best-effort: si aún no ejecutaste supabase/04-youtube-videos.sql, la subida NO se ve afectada)
    await sb.from("youtube_videos").upsert({ user_id: user.id, account_id: accountId, youtube_video_id: j.id, title, privacy: real }, { onConflict: "user_id,youtube_video_id" }).then(() => {}, () => {});
    return json({
      ok: true, video_id: j.id, url: `https://www.youtube.com/shorts/${j.id}`, watch_url: `https://www.youtube.com/watch?v=${j.id}`, privacy: real,
      note: real !== privacy ? "YouTube dejó el video en privado: tu proyecto de Google aún no está verificado para publicar en público." : undefined,
    });
  } catch (e) { return fail(e); }
});
