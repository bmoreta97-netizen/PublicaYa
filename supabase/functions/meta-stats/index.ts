// meta-stats: lee métricas REALES de Reels de Instagram y de videos/Reels de Páginas de Facebook con la Graph API.
//   Instagram (permiso instagram_manage_insights): media insights → views, likes, comments, ig_reels_avg_watch_time.
//   Facebook  (permisos read_insights + pages_read_engagement): video_insights → reproducciones, tiempo medio visto; nodo del video → likes, comentarios, duración.
// Retención (%) = tiempo medio de reproducción ÷ duración del video (tope 100). Si Meta no entrega el dato, sale null (nunca se inventa).
// Body: { account_id: uuid, items: [{ k, id, dur? }] }   (k = clave que devuelve tal cual; id = id del Reel/video; dur = duración en s, solo Instagram)
// → { ok:true, items:{ k:{views,likes,comments,ret} }, missing:[k], err?:{code,message} }
import { admin, cors, Fail, fail, json, open, userFrom } from "../_shared/util.ts";

const G = "https://graph.facebook.com/v23.0";
const PERM = new Set([10, 200, 283]); // faltan permisos de insights

type R = { ok: boolean; j: any };
async function gj(path: string, q: Record<string, string>, token: string): Promise<R> {
  const r = await fetch(`${G}/${path}?` + new URLSearchParams({ ...q, access_token: token }));
  const j = await r.json().catch(() => ({}));
  if (j?.error?.code === 190) throw new Fail("auth_expired", "Meta cerró el acceso a esta cuenta. Desconéctala y vuelve a conectarla.", 401);
  return { ok: r.ok && !j.error, j };
}
const errCode = (x: R) => Number(x.j?.error?.code || 0);
const missingNode = (x: R) => errCode(x) === 100 || errCode(x) === 803 || x.j?.error?.code === 33; // id borrado o inexistente

/** Valor numérico de un insight (period lifetime). Acepta values[0].value o total_value.value; si es objeto (reacciones) suma sus valores. */
function val(j: any): number | null {
  const d = j?.data?.[0];
  const v = d?.values?.[0]?.value ?? d?.total_value?.value;
  if (typeof v === "number") return v;
  if (v && typeof v === "object") return Object.values(v).reduce((a: number, b: any) => a + (Number(b) || 0), 0) as number;
  return null;
}
/** Prueba cada métrica en orden y devuelve la primera que Meta entrega (las que no aplican a ese tipo de video dan error y se ignoran). */
async function firstMetric(path: string, metrics: string[], token: string, extra: Record<string, string> = {}) {
  let perm = false;
  for (const m of metrics) {
    const x = await gj(path, { metric: m, ...extra }, token);
    if (x.ok) { const v = val(x.j); if (v != null) return { v, perm }; }
    else if (PERM.has(errCode(x))) perm = true;
  }
  return { v: null as number | null, perm };
}
const retOf = (avgMs: number | null, durS: number | null) =>
  avgMs != null && durS && durS > 0 ? Math.max(0, Math.min(100, Math.round((avgMs / 1000 / durS) * 1000) / 10)) : null;

async function igOne(id: string, token: string, dur: number | null) {
  const n = await gj(id, { fields: "like_count,comments_count" }, token);
  if (!n.ok) { if (missingNode(n)) return null; if (PERM.has(errCode(n))) return { perm: true, views: null, likes: null, comments: null, ret: null }; return { perm: false, views: null, likes: null, comments: null, ret: null }; }
  const [views, avg, likesI, comI] = await Promise.all([
    firstMetric(`${id}/insights`, ["views", "plays"], token),
    firstMetric(`${id}/insights`, ["ig_reels_avg_watch_time"], token),
    firstMetric(`${id}/insights`, ["likes"], token),
    firstMetric(`${id}/insights`, ["comments"], token),
  ]);
  const likes = n.j.like_count != null && n.j.like_count >= 0 ? Number(n.j.like_count) : likesI.v;
  const comments = n.j.comments_count != null ? Number(n.j.comments_count) : comI.v;
  return { perm: views.perm || avg.perm, views: views.v, likes, comments, ret: retOf(avg.v, dur) };
}

async function fbOne(id: string, token: string) {
  const n = await gj(id, { fields: "length,likes.summary(true).limit(0),comments.summary(true).limit(0)" }, token);
  if (!n.ok) { if (missingNode(n)) return null; return { perm: PERM.has(errCode(n)), views: null, likes: null, comments: null, ret: null }; }
  const [views, avg] = await Promise.all([
    firstMetric(`${id}/video_insights`, ["blue_reels_play_count", "total_video_views", "post_video_views"], token),
    firstMetric(`${id}/video_insights`, ["post_video_avg_time_watched", "total_video_avg_time_watched"], token),
  ]);
  const likes = n.j.likes?.summary?.total_count;
  const comments = n.j.comments?.summary?.total_count;
  return {
    perm: views.perm || avg.perm, views: views.v,
    likes: typeof likes === "number" ? likes : null, comments: typeof comments === "number" ? comments : null,
    ret: retOf(avg.v, Number(n.j.length) || null),
  };
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  try {
    const user = await userFrom(req);
    if (!user) throw new Fail("no_session", "Inicia sesión en PublicaYa e inténtalo de nuevo.", 401);
    const b = await req.json().catch(() => ({}));
    const accountId = String(b.account_id || "");
    const list = (Array.isArray(b.items) ? b.items : [])
      .map((x: any) => ({ k: String(x?.k || ""), id: String(x?.id || ""), dur: Number(x?.dur) > 0 ? Number(x.dur) : null }))
      .filter((x: any) => x.k && /^\d{5,}(_\d+)?$/.test(x.id)).slice(0, 30);
    if (!accountId || !list.length) throw new Fail("bad_request", "Faltan datos para consultar las estadísticas.");

    const sb = admin();
    const { data: acc } = await sb.from("social_accounts").select("id,user_id,platform").eq("id", accountId).maybeSingle();
    if (!acc || acc.user_id !== user.id || (acc.platform !== "instagram" && acc.platform !== "facebook")) {
      throw new Fail("no_account", "Esa cuenta de Meta no está conectada. Conéctala de nuevo.", 404);
    }
    const { data: t } = await sb.from("social_tokens").select("access_token_enc").eq("account_id", accountId).maybeSingle();
    if (!t) throw new Fail("auth_expired", "Esta cuenta no tiene permisos guardados. Desconéctala y vuelve a conectarla.", 401);
    const token = await open(t.access_token_enc);
    const one = acc.platform === "instagram" ? (x: any) => igOne(x.id, token, x.dur) : (x: any) => fbOne(x.id, token);

    const items: Record<string, { views: number | null; likes: number | null; comments: number | null; ret: number | null }> = {};
    const missing: string[] = [];
    let perm = 0, withData = 0;
    for (let i = 0; i < list.length; i += 6) { // de 6 en 6 para no saturar la API
      const part = list.slice(i, i + 6);
      const res = await Promise.all(part.map((x: any) => one(x).catch((e) => { if (e instanceof Fail) throw e; return { perm: false, views: null, likes: null, comments: null, ret: null }; })));
      res.forEach((r: any, j: number) => {
        if (!r) { missing.push(part[j].k); return; }
        if (r.perm) perm++;
        if (r.views != null || r.likes != null) withData++;
        items[part[j].k] = { views: r.views, likes: r.likes, comments: r.comments, ret: r.ret };
      });
    }
    const out: Record<string, unknown> = { ok: true, items, missing, fetched_at: new Date().toISOString() };
    if (perm && !withData) {
      out.err = {
        code: "scope_stats",
        message: acc.platform === "instagram"
          ? "Falta el permiso instagram_manage_insights. Actívalo en tu configuración de Facebook Login for Business y vuelve a conectar la cuenta."
          : "Faltan los permisos read_insights y pages_read_engagement. Actívalos en tu configuración de Facebook Login for Business y vuelve a conectar la cuenta.",
      };
    }
    return json(out);
  } catch (e) { return fail(e); }
});
