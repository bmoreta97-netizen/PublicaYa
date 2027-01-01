// Paso 3: sube el video (ya guardado en Storage por la app) a TikTok con la Content Posting API (FILE_UPLOAD),
// lo lee en streaming y BORRA el archivo temporal de Storage al terminar (con éxito o con error).
// Mientras la app de TikTok esté en Sandbox / sin auditar, TikTok solo permite publicar en privado (SELF_ONLY).
import { admin, cors, fail, Fail, json, userFrom } from "../_shared/util.ts";
import { needTikTok, TT_API, ttCheck, ttFail, ttFreshToken } from "../_shared/tiktok.ts";
import { getObject, headSize, MAX_SINGLE_FILE_BYTES, mimeOf, ownsKey, r2Client, type R2 } from "../_shared/r2.ts";

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const MAX_BYTES = 64 * 1024 * 1024; // hasta 64 MB TikTok admite el video en un solo trozo
const CHUNK = 64 * 1024 * 1024; // con R2 (hasta 150 MB) se sube por trozos: cada trozo 5-64 MB y el último hasta 128 MB (regla de TikTok)
const PRIVACY = ["SELF_ONLY", "PUBLIC_TO_EVERYONE", "MUTUAL_FOLLOW_FRIENDS", "FOLLOWER_OF_CREATOR"];

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  const sb = admin();
  let path = "", owned = false, body: ReadableStream<Uint8Array> | null = null;
  try {
    needTikTok();
    const user = await userFrom(req);
    if (!user) throw new Fail("no_session", "Inicia sesión en PublicaYa e inténtalo de nuevo.", 401);
    const b = await req.json().catch(() => ({}));
    // Datos del creador para la pantalla «Publicar en TikTok» (las guías de TikTok exigen mostrar su usuario y SUS opciones de privacidad antes de publicar).
    if (b.action === "creator_info") {
      const aid = String(b.account_id || "");
      const { data: a0 } = await sb.from("social_accounts").select("id,user_id,platform").eq("id", aid).maybeSingle();
      if (!a0 || a0.user_id !== user.id || a0.platform !== "tiktok") throw new Fail("no_account", "Esa cuenta de TikTok no está conectada. Conéctala de nuevo.", 404);
      const tk0 = await ttFreshToken(sb, aid);
      const r0 = await fetch(`${TT_API}/v2/post/publish/creator_info/query/`, { method: "POST", headers: { Authorization: `Bearer ${tk0}`, "Content-Type": "application/json; charset=UTF-8" }, body: "{}" });
      const ci = ttCheck(await r0.json().catch(() => ({})), r0.status);
      return json({
        ok: true,
        creator: {
          nickname: String(ci.creator_nickname || ""), username: String(ci.creator_username || ""), avatar: String(ci.creator_avatar_url || ""),
          privacy_level_options: Array.isArray(ci.privacy_level_options) ? ci.privacy_level_options : [],
          comment_disabled: !!ci.comment_disabled, duet_disabled: !!ci.duet_disabled, stitch_disabled: !!ci.stitch_disabled,
          max_video_post_duration_sec: Number(ci.max_video_post_duration_sec) || 0,
        },
      });
    }
    // El video viene de Cloudflare R2 (r2_key: lo borra la app con r2-delete cuando TODAS las redes terminan) o, como antes, de Supabase Storage (path).
    const r2key = String(b.r2_key || "");
    path = r2key ? "" : String(b.path || "");
    const accountId = String(b.account_id || "");
    if (!accountId || (!path && !r2key)) throw new Fail("bad_request", "Faltan datos de la subida.");
    if (r2key) { if (!ownsKey(user.id, r2key)) throw new Fail("forbidden", "Ese archivo no es tuyo.", 403); }
    else {
      if (!path.startsWith(user.id + "/") || path.includes("..")) throw new Fail("forbidden", "Ese archivo no es tuyo.", 403);
      owned = true; // el archivo es del usuario: se borrará de Storage al terminar
    }

    const { data: acc } = await sb.from("social_accounts").select("id,user_id,platform").eq("id", accountId).maybeSingle();
    if (!acc || acc.user_id !== user.id || acc.platform !== "tiktok") throw new Fail("no_account", "Esa cuenta de TikTok no está conectada. Conéctala de nuevo.", 404);

    // El video guardado en Storage (se lee en streaming, sin cargarlo entero en memoria)
    let src: Response | null = null, c: R2 | null = null, size = 0, type = "video/mp4";
    if (r2key) {
      c = r2Client();
      size = (await headSize(c, r2key)) || 0;
      if (!size) throw new Fail("file_missing", "El video no llegó al servidor. Vuelve a intentarlo.", 404);
      if (size > MAX_SINGLE_FILE_BYTES) throw new Fail("too_big", "El video pesa más de 150 MB. Comprímelo o usa uno más corto.", 413);
      type = mimeOf(r2key);
    } else {
      const signed = await sb.storage.from("media").createSignedUrl(path, 900);
      if (signed.error || !signed.data) throw new Fail("file_missing", "El video no llegó al servidor. Vuelve a intentarlo.", 404);
      src = await fetch(signed.data.signedUrl);
      body = src.body;
      size = Number(src.headers.get("content-length") || 0);
      if (!src.ok || !src.body || !size) throw new Fail("file_missing", "No se pudo leer el video guardado. Vuelve a intentarlo.", 404);
      if (size > MAX_BYTES) throw new Fail("too_big", "El video pesa más de 64 MB. Comprímelo o usa uno más corto.");
      const ct = src.headers.get("content-type") || "";
      type = /^video\/(mp4|quicktime|webm)$/.test(ct) ? ct : "video/mp4";
    }
    // Trozos: Supabase = 1 solo (≤ 64 MB, como antes). R2 = 1 si ≤ 64 MB, si no floor(size/64 MB) trozos de 64 MB y el último toma el resto (< 128 MB).
    const multi = !!r2key && size > CHUNK, count = multi ? Math.floor(size / CHUNK) : 1, chunk = multi ? CHUNK : size;

    const token = await ttFreshToken(sb, accountId);
    const auth = { Authorization: `Bearer ${token}`, "Content-Type": "application/json; charset=UTF-8" };

    // 1) datos del creador: opciones de privacidad permitidas (en Sandbox: solo SELF_ONLY)
    const cr = await fetch(`${TT_API}/v2/post/publish/creator_info/query/`, { method: "POST", headers: auth, body: "{}" });
    const info = ttCheck(await cr.json().catch(() => ({})), cr.status);
    const opts: string[] = Array.isArray(info.privacy_level_options) ? info.privacy_level_options : [];
    const title = String(b.title || "").replace(/[<>]/g, "").trim().slice(0, 2200);
    // b.ui === 2: pantalla «Publicar en TikTok» (el usuario eligió privacidad, interacción y contenido comercial). Sin esa pantalla (app antigua) se conserva el comportamiento de antes.
    const ui2 = b.ui === 2;
    let privacy: string, postInfo: Record<string, unknown>;
    if (ui2) {
      if (!PRIVACY.includes(b.privacy) || !opts.includes(b.privacy)) throw new Fail("privacy_option_mismatch", "La privacidad elegida no está permitida para esta cuenta de TikTok.");
      privacy = b.privacy;
      const brandContent = b.brand_content === true, brandOrganic = b.brand_organic === true;
      if (brandContent && privacy === "SELF_ONLY") throw new Fail("branded_private", "La visibilidad del contenido de marca no puede ser privada.");
      postInfo = {
        title, privacy_level: privacy,
        disable_comment: !(b.allow_comment === true) || !!info.comment_disabled,   // nada viene marcado por defecto y lo que el creador desactivó en TikTok no se puede activar
        disable_duet: !(b.allow_duet === true) || !!info.duet_disabled,
        disable_stitch: !(b.allow_stitch === true) || !!info.stitch_disabled,
        brand_content_toggle: brandContent, brand_organic_toggle: brandOrganic,
      };
    } else {
      const want = PRIVACY.includes(b.privacy) ? b.privacy : "SELF_ONLY"; // por defecto PRIVADO (modo prueba)
      privacy = opts.includes(want) ? want : opts.includes("SELF_ONLY") ? "SELF_ONLY" : opts[0] || "SELF_ONLY";
      postInfo = { title, privacy_level: privacy, disable_duet: !!info.duet_disabled, disable_comment: !!info.comment_disabled, disable_stitch: !!info.stitch_disabled };
    }

    // 2) iniciar la publicación directa (FILE_UPLOAD, un solo trozo)
    const init = await fetch(`${TT_API}/v2/post/publish/video/init/`, {
      method: "POST", headers: auth,
      body: JSON.stringify({
        post_info: postInfo,
        source_info: { source: "FILE_UPLOAD", video_size: size, chunk_size: chunk, total_chunk_count: count },
      }),
    });
    const d = ttCheck(await init.json().catch(() => ({})), init.status);
    if (!d.upload_url || !d.publish_id) throw new Fail("tiktok_error", "TikTok no devolvió la dirección de subida.", 502);

    // 3) enviar el video
    for (let i = 0; i < count; i++) {
      const start = i * chunk, end = i === count - 1 ? size - 1 : start + chunk - 1;
      // Supabase: el stream entero. R2: el trozo [start,end] (Range), sin cargarlo en memoria.
      const part = r2key ? await getObject(c!, r2key, multi ? [start, end] : undefined) : src!;
      if (!part.ok || !part.body) throw new Fail("file_missing", "No se pudo leer el video guardado. Vuelve a intentarlo.", 404);
      const put = await fetch(d.upload_url, {
        method: "PUT",
        headers: { "Content-Type": type, "Content-Length": String(end - start + 1), "Content-Range": `bytes ${start}-${end}/${size}` },
        body: part.body, duplex: "half",
      } as any);
      body = null;
      if (![200, 201, 206].includes(put.status)) {
        const t = await put.text().catch(() => "");
        throw new Fail("upload_failed", `TikTok no recibió el video completo (${put.status}). ${t.slice(0, 120)}`.trim(), 502);
      }
    }

    // 4) esperar un poco el resultado real (TikTok procesa el video)
    let status = "PROCESSING_UPLOAD", reason = "", postId: string | null = null;
    for (let i = 0; i < 8; i++) {
      await sleep(i ? 3000 : 1500);
      const sr = await fetch(`${TT_API}/v2/post/publish/status/fetch/`, { method: "POST", headers: auth, body: JSON.stringify({ publish_id: d.publish_id }) });
      const sj = await sr.json().catch(() => ({}));
      if (!sr.ok || (sj.error && sj.error.code && sj.error.code !== "ok")) continue; // un fallo al consultar no es un fallo de la publicación
      const sd = sj.data || {};
      status = sd.status || status;
      if (status === "FAILED") { reason = String(sd.fail_reason || ""); break; }
      if (status === "PUBLISH_COMPLETE" || status === "SEND_TO_USER_INBOX") { postId = (sd.publicaly_available_post_id || [])[0] || null; break; }
    }
    if (status === "FAILED") throw ttFail(reason || "internal", reason);

    const done = status === "PUBLISH_COMPLETE" || status === "SEND_TO_USER_INBOX";
    return json({
      ok: true, publish_id: d.publish_id, status, privacy, post_id: postId, url: "https://www.tiktok.com/",
      note: !done ? "TikTok sigue procesando el video: aparecerá en tu perfil en unos minutos."
        : status === "SEND_TO_USER_INBOX" ? "El video está en tus borradores de TikTok: ábrelo en la app para publicarlo."
        : privacy === "SELF_ONLY" ? "TikTok dejó el video como PRIVADO (solo tú lo ves): la app de TikTok aún está en modo de prueba." : undefined,
    });
  } catch (e) {
    try { await body?.cancel(); } catch (_) { /* ignorar */ }
    return fail(e);
  } finally {
    // el archivo temporal se borra siempre (si hay que reintentar, la app lo vuelve a subir)
    if (owned && path) await sb.storage.from("media").remove([path]).catch(() => {});
  }
});
