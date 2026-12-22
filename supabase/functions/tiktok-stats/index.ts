// Lee las cifras REALES de tus videos de TikTok (visualizaciones, me gusta y comentarios) con la API oficial (Display API).
// Usa los tokens guardados (cifrados) en Supabase y los renueva con el refresh token si están vencidos, igual que tiktok-upload.
// Necesita el permiso video.list (se pide al conectar la cuenta; si conectaste antes, hay que reconectar).
//
// LÍMITE DE TIKTOK: /v2/video/list/ solo devuelve videos PÚBLICOS. Mientras la app esté en Sandbox todo se publica en
// privado (SELF_ONLY), así que esos videos no aparecen y salen como "missing". Cuando la app se audite y publiques en público, aparecen solos.
//
// Cómo se encuentra cada video:
//   A) si la app ya conoce el id del video (vid, lo guarda tras la primera lectura) → /v2/video/query/ (exacto);
//   B) si no, se lee la lista /v2/video/list/ y se empareja por la hora de publicación (y el texto como desempate).
import { admin, cors, fail, Fail, json, userFrom } from "../_shared/util.ts";
import { needTikTok, TT_API, ttCheck, ttFreshToken } from "../_shared/tiktok.ts";

const FIELDS = "id,create_time,title,video_description,share_url,view_count,like_count,comment_count,share_count";
const ID = /^\d{8,25}$/;
const HARD = new Set(["auth_expired", "scope_missing", "rate_limit"]); // errores que sí deben avisar al usuario
type Item = { k: string; ts: number; title: string; vid: string };

const num = (v: unknown) => (v == null || v === "" || isNaN(Number(v)) ? null : Number(v));
const norm = (s: unknown) => String(s ?? "").toLowerCase().replace(/\s+/g, " ").trim();
const pack = (v: any) => ({
  video_id: String(v.id), views: Number(v.view_count ?? 0), likes: num(v.like_count), comments: num(v.comment_count),
  shares: num(v.share_count), url: v.share_url ? String(v.share_url) : null,
});

async function post(path: string, token: string, body: unknown) {
  const r = await fetch(`${TT_API}${path}?fields=${FIELDS}`, {
    method: "POST", headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json; charset=UTF-8" }, body: JSON.stringify(body),
  });
  return ttCheck(await r.json().catch(() => ({})), r.status);
}

/** Lista los videos públicos más recientes (de 20 en 20, hasta 6 páginas) y se detiene al pasar de la fecha mínima. */
async function listVideos(token: string, minTs: number) {
  const out: any[] = [];
  let cursor: number | undefined;
  for (let p = 0; p < 6; p++) {
    const d = await post("/v2/video/list/", token, { max_count: 20, ...(cursor ? { cursor } : {}) });
    const vs: any[] = Array.isArray(d.videos) ? d.videos : [];
    out.push(...vs);
    if (!d.has_more || !vs.length) break;
    if (Math.min(...vs.map((v) => Number(v.create_time) || 0)) < minTs) break; // ya llegamos a videos más viejos que los que buscamos
    cursor = Number(d.cursor) || undefined;
    if (!cursor) break;
  }
  return out;
}

/** Empareja cada publicación con el video de TikTok creado más cerca de su hora (el texto desempata). */
function match(items: Item[], vids: any[]) {
  const used = new Set<string>(), res = new Map<string, any>();
  for (const it of [...items].sort((a, b) => a.ts - b.ts)) {
    const t = it.ts / 1000, want = norm(it.title).slice(0, 30);
    let best: any = null, bs = Infinity;
    for (const v of vids) {
      if (used.has(String(v.id))) continue;
      const dt = (Number(v.create_time) || 0) - t; // el video se crea poco ANTES de que la app marque "Publicado"
      if (dt < -1800 || dt > 300) continue;
      let s = Math.abs(dt);
      const txt = norm(v.title || v.video_description);
      if (want && txt && (txt.startsWith(want) || want.startsWith(txt.slice(0, 30)))) s -= 3600;
      if (s < bs) { bs = s; best = v; }
    }
    if (best) { used.add(String(best.id)); res.set(it.k, best); }
  }
  return res;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  try {
    needTikTok();
    const user = await userFrom(req);
    if (!user) throw new Fail("no_session", "Inicia sesión en PublicaYa e inténtalo de nuevo.", 401);
    const b = await req.json().catch(() => ({}));
    const accountId = String(b.account_id || "");
    const items: Item[] = (Array.isArray(b.items) ? b.items : []).slice(0, 50).map((x: any) => ({
      k: String(x?.k || "").slice(0, 120), ts: Number(x?.ts) || 0, title: String(x?.title || "").slice(0, 120), vid: String(x?.vid || "").slice(0, 30),
    })).filter((x: Item) => x.k);
    if (!accountId || !items.length) throw new Fail("bad_request", "Faltan datos para consultar las estadísticas.");

    const sb = admin();
    const { data: acc } = await sb.from("social_accounts").select("id,user_id,platform").eq("id", accountId).maybeSingle();
    if (!acc || acc.user_id !== user.id || acc.platform !== "tiktok") throw new Fail("no_account", "Esa cuenta de TikTok no está conectada. Conéctala de nuevo.", 404);

    // ¿La cuenta se conectó con el permiso video.list? Si no, hay que reconectar.
    const { data: tk } = await sb.from("social_tokens").select("scopes").eq("account_id", accountId).maybeSingle();
    const scopes: string[] = Array.isArray(tk?.scopes) ? tk!.scopes : [];
    if (!scopes.includes("video.list")) {
      throw new Fail("scope_stats", "Falta el permiso de lectura de TikTok. Desconecta y vuelve a conectar tu cuenta para ver las visualizaciones, los me gusta y los comentarios.", 403);
    }

    const token = await ttFreshToken(sb, accountId);
    const got: Record<string, ReturnType<typeof pack>> = {};

    // A) videos con id conocido → consulta exacta (hasta 20 por llamada)
    const known = items.filter((i) => ID.test(i.vid));
    for (let i = 0; i < known.length; i += 20) {
      const chunk = known.slice(i, i + 20);
      try {
        const d = await post("/v2/video/query/", token, { filters: { video_ids: chunk.map((x) => x.vid) } });
        const byId = new Map<string, any>((Array.isArray(d.videos) ? d.videos : []).map((v: any) => [String(v.id), v]));
        for (const it of chunk) { const v = byId.get(it.vid); if (v) got[it.k] = pack(v); }
      } catch (e: any) { if (e instanceof Fail && HARD.has(e.code)) throw e; /* un id inválido o borrado no debe romper el resto */ }
    }

    // B) el resto → se busca en la lista de videos públicos por la hora de publicación
    const rest = items.filter((i) => !got[i.k] && i.ts > 0);
    let listed = 0;
    if (rest.length) {
      const vids = await listVideos(token, Math.min(...rest.map((i) => i.ts)) / 1000 - 1800);
      listed = vids.length;
      for (const [k, v] of match(rest, vids)) got[k] = pack(v);
    }

    const missing = items.filter((i) => !got[i.k]).map((i) => i.k);
    return json({ ok: true, items: got, missing, listed, fetched_at: new Date().toISOString() });
  } catch (e) { return fail(e); }
});
