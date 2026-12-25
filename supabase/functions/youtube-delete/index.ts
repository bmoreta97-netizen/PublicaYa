// youtube-delete · borra un video de YouTube del usuario (API videos.delete).
// Entrada (POST, con la sesión del usuario):  { id: "<id del video de YouTube, 11 caracteres>" }
// Salida:  { ok:true, deleted:true }  |  { ok:true, deleted:false, already:true }  (ya no existía)  |  { ok:false, code, message }
// Necesita que la cuenta se haya conectado con el permiso de YouTube que incluye borrar (youtube.force-ssl).
// Las cuentas conectadas antes de añadir ese permiso deben desconectarse y volver a conectarse UNA vez.
import { cors, json, fail, Fail, admin, needSecrets, userFrom, freshToken } from "../_shared/util.ts";

const corto = (s: string[]) => s.map((x) => x.split("/").pop()).join(", ") || "ninguno";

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
    const { data: row } = await sb.from("youtube_videos").select("account_id").eq("user_id", user.id).eq("youtube_video_id", id).maybeSingle();
    // SOLO cuentas de YouTube (antes se leían todas las cuentas del usuario, también las de otras redes).
    const { data: accs } = await sb.from("social_accounts").select("id,handle,external_id").eq("user_id", user.id).eq("platform", "youtube").order("created_at");
    const list: any[] = accs || [];
    const owner = row?.account_id ? list.find((a) => a.id === row.account_id) : null;

    // Orden de prueba:
    //  1) la cuenta que subió el video;
    //  2) las demás filas de ESA MISMA persona de Google (mismo external_id): si la fila que lo subió quedó vieja o repetida, la reconectada la sustituye;
    //  3) si no se sabe quién lo subió (o esa cuenta ya no existe), todas las cuentas de YouTube del usuario.
    const ordered: any[] = [];
    const push = (a: any) => { if (a && !ordered.includes(a)) ordered.push(a); };
    if (owner) { push(owner); list.filter((a) => a.external_id && a.external_id === owner.external_id).forEach(push); }
    else list.forEach(push);
    if (!ordered.length) throw new Fail("no_account", "No hay ninguna cuenta de YouTube conectada.", 404);

    const sinScope: string[] = [];          // cuentas sin el permiso de borrar (con lo que tienen guardado)
    const detallesGoogle: string[] = [];    // status + reason + message TEXTUALES de cada 401/403 de Google
    let googleRechazo = false;              // Google dijo «permisos insuficientes» aunque la base los muestre
    let last: Fail | null = null;           // último error REAL (no de permisos)
    let attempted = 0, notFound = 0;        // cuántas cuentas llegaron a Google y cuántas respondieron «no existe»

    for (const acc of ordered) {
      const nombre = acc.handle || acc.id;
      try {
        // ¿El token guardado tiene el permiso de borrar? (se guarda al conectar). Si no, ni se llama a Google.
        const { data: tkRow } = await sb.from("social_tokens").select("scopes").eq("account_id", acc.id).maybeSingle();
        const sc: string[] = Array.isArray(tkRow?.scopes) ? tkRow!.scopes : [];
        if (sc.length && !sc.some((s) => s.endsWith("/youtube.force-ssl"))) { sinScope.push(`${nombre} (permisos guardados: ${corto(sc)})`); continue; }

        const token = await freshToken(sb, acc.id);
        const r = await fetch(`https://www.googleapis.com/youtube/v3/videos?id=${encodeURIComponent(id)}`, {
          method: "DELETE", headers: { Authorization: `Bearer ${token}` },
        });
        attempted++;
        if (r.status === 204 || r.status === 200) {
          // Se quita también el registro guardado en el servidor (si la tabla existe; si no, no pasa nada).
          await sb.from("youtube_videos").delete().eq("user_id", user.id).eq("youtube_video_id", id).then(() => {}, () => {});
          return json({ ok: true, deleted: true });
        }
        // Body como texto: se registra COMPLETO aunque Google no mande JSON válido.
        const raw = await r.text().catch(() => "");
        let j: any = {};
        try { j = raw ? JSON.parse(raw) : {}; } catch { j = {}; }
        const reason = String(j?.error?.errors?.[0]?.reason || "");
        const msg = String(j?.error?.message || r.status);
        const authErr = r.status === 401 || r.status === 403;
        const detalle = `Google ${r.status} · reason: ${reason || "(sin reason)"} · message: ${j?.error?.message ?? "(sin message)"}`;
        if (authErr) {
          console.error(`youtube-delete: Google respondió ${r.status} (cuenta ${nombre}, video ${id}) body completo:`, raw || "(cuerpo vacío)");
          detallesGoogle.push(`${nombre}: ${detalle}`);
        }
        if (r.status === 404 || reason === "videoNotFound") {
          notFound++;
          // La cuenta que lo subió (o su misma persona de Google) dice que no existe: ya estaba borrado.
          if (owner) return json({ ok: true, deleted: false, already: true });
          continue;
        }
        if (r.status === 403 && /insufficient|scope/i.test(reason + " " + msg)) { googleRechazo = true; sinScope.push(`${nombre} (Google rechazó el permiso; en la base figura: ${corto(sc)})`); continue; }
        if (reason === "quotaExceeded") throw new Fail("quota_exceeded", `Se agotó el cupo diario de la API de YouTube. Inténtalo mañana.${authErr ? ` (${detalle})` : ""}`, 502);
        last = new Fail("google_error", authErr ? `YouTube no permitió borrar el video. ${detalle}` : `YouTube no permitió borrar el video: ${msg}`, 502);
      } catch (e) {
        if (e instanceof Fail && e.code === "quota_exceeded") throw e;
        last = e instanceof Fail ? e : new Fail("google_error", String((e as Error)?.message || e), 502);
      }
    }

    // Un error REAL de Google (cuota, fallo temporal, token vencido…) no se disfraza de «reconecta con más permisos».
    if (last) throw last;
    if (sinScope.length) {
      throw new Fail("scope_missing", (googleRechazo
        ? `Google rechazó el permiso de borrar: ${sinScope.join("; ")}. Entra a myaccount.google.com/permissions, quita PublicaYa, y vuelve a conectar la cuenta marcando TODOS los permisos de YouTube (incluido «Administrar tu cuenta de YouTube»).`
        : `Esta cuenta se conectó sin el permiso de borrar videos: ${sinScope.join("; ")}. Desconéctala y conéctala otra vez, y en la pantalla de Google marca TODOS los permisos de YouTube (incluido «Administrar tu cuenta de YouTube»).`)
        + (detallesGoogle.length ? ` Respuesta de Google: ${detallesGoogle.join(" | ")}` : ""), 403);
    }
    // Si el dueño del video no se conoce, solo se da por borrado cuando TODAS las cuentas probadas responden «no existe».
    if (attempted > 0 && notFound === attempted) return json({ ok: true, deleted: false, already: true });
    throw new Fail("google_error", "No se pudo borrar el video en YouTube.", 502);
  } catch (e) {
    return fail(e);
  }
});
