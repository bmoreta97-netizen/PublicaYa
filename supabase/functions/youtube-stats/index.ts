// Lee las estadísticas REALES de tus videos de YouTube (viewCount y likeCount) con la API oficial (videos.list, part=statistics).
// Usa los tokens guardados (cifrados) en Supabase; el secreto de Google nunca llega a la app.
// Necesita el permiso de solo lectura youtube.readonly (se pide al conectar la cuenta; si conectaste antes, hay que reconectar).
import { admin, cors, fail, Fail, freshToken, json, needSecrets, userFrom } from "../_shared/util.ts";

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  try {
    needSecrets();
    const user = await userFrom(req);
    if (!user) throw new Fail("no_session", "Inicia sesión en PublicaYa e inténtalo de nuevo.", 401);
    const b = await req.json().catch(() => ({}));
    const accountId = String(b.account_id || "");
    const ids = [...new Set((Array.isArray(b.ids) ? b.ids : []).map(String).filter((x: string) => /^[\w-]{11}$/.test(x)))].slice(0, 50);
    if (!accountId || !ids.length) throw new Fail("bad_request", "Faltan datos para consultar las estadísticas.");

    const sb = admin();
    const { data: acc } = await sb.from("social_accounts").select("id,user_id,platform").eq("id", accountId).maybeSingle();
    if (!acc || acc.user_id !== user.id || acc.platform !== "youtube") throw new Fail("no_account", "Esa cuenta de YouTube no está conectada. Conéctala de nuevo.", 404);

    // ¿La cuenta se conectó con el permiso de lectura? Si no, hay que reconectar.
    const { data: tk } = await sb.from("social_tokens").select("scopes").eq("account_id", accountId).maybeSingle();
    const scopes: string[] = Array.isArray(tk?.scopes) ? tk!.scopes : [];
    if (!scopes.some((s) => /\/auth\/youtube(\.readonly|\.force-ssl)?$/.test(s))) {
      throw new Fail("scope_stats", "Falta el permiso de lectura de YouTube. Desconecta y vuelve a conectar tu cuenta para ver las visualizaciones y los me gustas reales.", 403);
    }

    const token = await freshToken(sb, accountId);
    const r = await fetch(`https://www.googleapis.com/youtube/v3/videos?part=statistics&maxResults=50&id=${ids.join(",")}`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    const j = await r.json().catch(() => null);
    if (!r.ok) {
      const reason = j?.error?.errors?.[0]?.reason || "";
      if (reason === "quotaExceeded") throw new Fail("quota_exceeded", "Se agotó el cupo diario de la API de YouTube. Inténtalo mañana.", 502);
      if (r.status === 401) throw new Fail("auth_expired", "Google cerró el acceso. Desconecta y vuelve a conectar tu cuenta de YouTube.", 401);
      if (r.status === 403) throw new Fail("scope_stats", "YouTube no permitió leer las estadísticas. Desconecta y vuelve a conectar tu cuenta.", 403);
      throw new Fail("youtube_error", `YouTube respondió con error ${r.status}${reason ? ` (${reason})` : ""}: ${j?.error?.message || "sin detalle"}`, 502);
    }

    // viewCount y likeCount reales. Si el canal oculta los "me gustas", YouTube no manda likeCount → null.
    const items: Record<string, { views: number; likes: number | null }> = {};
    for (const it of j?.items || []) {
      const s = it.statistics || {};
      items[it.id] = { views: Number(s.viewCount ?? 0), likes: s.likeCount != null ? Number(s.likeCount) : null };
    }
    const missing = ids.filter((x) => !(x in items)); // borrados, o aún sin procesar
    // Guarda las cifras leídas (best-effort: si aún no ejecutaste supabase/04-youtube-videos.sql, no pasa nada)
    const fetched_at = new Date().toISOString();
    await Promise.all(Object.entries(items).map(([vid, s]) =>
      sb.from("youtube_videos").update({ views: s.views, likes: s.likes, stats_at: fetched_at }).eq("user_id", user.id).eq("youtube_video_id", vid).then(() => {}, () => {}))).catch(() => {});
    return json({ ok: true, items, missing, fetched_at });
  } catch (e) { return fail(e); }
});
