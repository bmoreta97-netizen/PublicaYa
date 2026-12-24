// youtube-comment · publica el «primer comentario» en un video de YouTube que PublicaYa acaba de subir (API commentThreads.insert).
// Entrada (POST, con la sesión del usuario):  { video_id: "<id de 11 caracteres>", text: "..." }
// Salida:  { ok:true, comment_id }  |  { ok:false, code, message }
// Es una llamada APARTE de la subida: si falla, el video ya está publicado y no se toca.
// Necesita el permiso youtube.force-ssl (el mismo que usa youtube-delete).
import { admin, cors, fail, Fail, freshToken, json, needSecrets, userFrom } from "../_shared/util.ts";

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const corto = (s: string[]) => s.map((x) => x.split("/").pop()).join(", ") || "ninguno";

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
    const { data: row } = await sb.from("youtube_videos").select("account_id").eq("user_id", user.id).eq("youtube_video_id", videoId).maybeSingle();
    const { data: accs } = await sb.from("social_accounts").select("id,handle,external_id").eq("user_id", user.id).eq("platform", "youtube").order("created_at");
    const list: any[] = accs || [];
    const owner = row?.account_id ? list.find((a) => a.id === row.account_id) : null;

    // Orden de prueba:
    //  1) la cuenta que subió el video;
    //  2) las demás filas de ESA MISMA persona de Google (mismo external_id): si la fila que subió el video quedó vieja o repetida,
    //     la fila reconectada, que sí tiene el permiso, la sustituye (antes se probaba SOLO la primera y el aviso de reconectar no se iba nunca);
    //  3) si no se sabe quién lo subió (o esa cuenta ya no existe), todas las cuentas de YouTube del usuario.
    const ordered: any[] = [];
    const push = (a: any) => { if (a && !ordered.includes(a)) ordered.push(a); };
    if (owner) { push(owner); list.filter((a) => a.external_id && a.external_id === owner.external_id).forEach(push); }
    else list.forEach(push);
    if (!ordered.length) throw new Fail("no_account", "No hay ninguna cuenta de YouTube conectada.", 404);

    const sinScope: string[] = [];   // cuentas a las que les falta el permiso de comentar (con lo que tienen guardado)
    let googleRechazo = false;       // Google dijo «permisos insuficientes» aunque la base los muestre
    let last: Fail | null = null;    // último error REAL (no de permisos)
    const detallesGoogle: string[] = [];   // reason + message TEXTUALES de cada 401/403 que devolvió Google
    for (const acc of ordered) {
      const nombre = acc.handle || acc.id;
      try {
        // ¿El token guardado tiene el permiso de comentar? (se guarda al conectar). Si no, ni se llama a Google.
        const { data: tkRow } = await sb.from("social_tokens").select("scopes").eq("account_id", acc.id).maybeSingle();
        const sc: string[] = Array.isArray(tkRow?.scopes) ? tkRow!.scopes : [];
        if (sc.length && !sc.some((s) => s.endsWith("/youtube.force-ssl"))) { sinScope.push(`${nombre} (permisos guardados: ${corto(sc)})`); continue; }
        const token = await freshToken(sb, acc.id);
        // Un video recién subido puede tardar unos segundos en aceptar comentarios: se reintenta una vez.
        for (let intento = 0; intento < 2; intento++) {
          const r = await fetch("https://www.googleapis.com/youtube/v3/commentThreads?part=snippet", {
            method: "POST",
            headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json; charset=UTF-8" },
            body: JSON.stringify({ snippet: { videoId, topLevelComment: { snippet: { textOriginal: text } } } }),
          });
          // Se lee el body como texto para poder registrarlo COMPLETO aunque Google no mande JSON válido.
          const raw = await r.text().catch(() => "");
          let j: any = {};
          try { j = raw ? JSON.parse(raw) : {}; } catch { j = {}; }
          if (r.ok) return json({ ok: true, comment_id: j?.id || null });
          const reason = String(j?.error?.errors?.[0]?.reason || "");
          const msg = String(j?.error?.message || r.status);
          // 401/403: se registra en los logs el body COMPLETO que respondió Google y se manda a la app el reason y el message tal cual.
          const authErr = r.status === 401 || r.status === 403;
          const detalle = `Google ${r.status} · reason: ${reason || "(sin reason)"} · message: ${j?.error?.message ?? "(sin message)"}`;
          if (authErr) {
            console.error(`youtube-comment: Google respondió ${r.status} (cuenta ${nombre}, video ${videoId}) body completo:`, raw || "(cuerpo vacío)");
            detallesGoogle.push(`${nombre}: ${detalle}`);
          }
          if (r.status === 403 && /insufficient|scope/i.test(reason + " " + msg)) { googleRechazo = true; sinScope.push(`${nombre} (Google rechazó el permiso; en la base figura: ${corto(sc)})`); break; }
          if (reason === "commentsDisabled") throw new Fail("comments_disabled", `Los comentarios están desactivados en este video. (${detalle})`, 403);
          if ((r.status === 404 || reason === "processingFailure" || reason === "videoNotFound") && intento === 0) { await sleep(4000); continue; }
          if (reason === "quotaExceeded") throw new Fail("quota_exceeded", `Se agotó el cupo diario de la API de YouTube. Inténtalo mañana.${authErr ? ` (${detalle})` : ""}`, 502);
          last = new Fail("google_error", authErr ? `YouTube no permitió comentar. ${detalle}` : `YouTube no permitió comentar: ${msg}`, 502);
          break;
        }
      } catch (e) {
        if (e instanceof Fail && (e.code === "comments_disabled" || e.code === "quota_exceeded")) throw e;
        last = e instanceof Fail ? e : new Fail("google_error", String((e as Error)?.message || e), 502);
      }
    }

    // Un error REAL de Google (video no encontrado, token vencido…) no se disfraza de «reconecta con más permisos».
    if (last) throw last;
    if (sinScope.length) {
      throw new Fail("scope_missing", (googleRechazo
        ? `Google rechazó el permiso de comentar: ${sinScope.join("; ")}. Entra a myaccount.google.com/permissions, quita PublicaYa, y vuelve a conectar la cuenta marcando TODOS los permisos de YouTube (incluido «Administrar tu cuenta de YouTube»).`
        : `Esta cuenta se conectó sin el permiso de comentar: ${sinScope.join("; ")}. Desconéctala y conéctala otra vez, y en la pantalla de Google marca TODOS los permisos de YouTube (incluido «Administrar tu cuenta de YouTube»).`)
        + (detallesGoogle.length ? ` Respuesta de Google: ${detallesGoogle.join(" | ")}` : ""), 403);
    }
    throw new Fail("google_error", "No se pudo publicar el comentario en YouTube.", 502);
  } catch (e) {
    return fail(e);
  }
});
