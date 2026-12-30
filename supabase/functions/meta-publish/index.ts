// meta-publish: publica un Reel en Instagram y/o en una Página de Facebook a partir de un video temporal en R2.
// Si TODOS los destinos pedidos quedan confirmados, borra el archivo de R2 (conserva IDs para métricas).
// Body: { r2_key?: string, video_url?: string, caption?: string, targets: ("instagram"|"facebook")[],
//         instagram_account_id?: uuid, facebook_account_id?: uuid, app_ws?: string, post_id?: uuid }
// → { ok, results:{instagram?:{ok,id,url,error}, facebook?:{...}}, r2_deleted:boolean }
import { admin, cors, Fail, fail, json, open, userFrom } from "../_shared/util.ts";
import { deleteObject, ownsKey, presignGet, r2Client } from "../_shared/r2.ts";

const G = "https://graph.facebook.com/v23.0";
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const BUDGET_MS = 110_000; // las Edge Functions cortan ~150 s

class MetaErr extends Error { code: string; constructor(code: string, m: string) { super(m); this.code = code; } }
async function gx(url: string, init?: RequestInit) {
  const r = await fetch(url, init);
  const j = await r.json().catch(() => ({}));
  if (!r.ok || j.error) {
    const e = j?.error || {};
    // meta_transient = límite de uso / servicio caído / error 5xx de Meta: es seguro reintentar (process-scheduled y la app lo reintentan solos)
    const transient = e.is_transient === true || r.status === 429 || r.status >= 500 || [2, 4, 17, 32, 341, 613].includes(e.code);
    const code = e.code === 190 ? "auth_expired" : transient ? "meta_transient" : "meta_error";
    const msg = code === "auth_expired"
      ? "Meta cerró el acceso a esta cuenta. Desconéctala y vuelve a conectarla."
      : (e.error_user_msg || e.message || `Meta respondió ${r.status}`);
    throw new MetaErr(code, msg);
  }
  return j;
}
const form = (o: Record<string, string>) => ({
  method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" }, body: new URLSearchParams(o),
});

async function tokenOf(sb: any, accountId: string) {
  const { data: t } = await sb.from("social_tokens").select("access_token_enc").eq("account_id", accountId).maybeSingle();
  if (!t) throw new MetaErr("auth_expired", "Esta cuenta no tiene permisos guardados. Desconéctala y vuelve a conectarla.");
  return await open(t.access_token_enc);
}

/** Instagram: container REELS → polling de status_code → media_publish. */
async function publishIG(igId: string, token: string, videoUrl: string, caption: string, t0: number) {
  const c = await gx(`${G}/${igId}/media`, form({
    media_type: "REELS", video_url: videoUrl, caption, share_to_feed: "true", access_token: token,
  }));
  for (;;) {
    if (Date.now() - t0 > BUDGET_MS) throw new MetaErr("timeout", "Instagram sigue procesando el video. Revisa tu perfil en unos minutos antes de reintentar.");
    const s = await gx(`${G}/${c.id}?` + new URLSearchParams({ fields: "status_code,status", access_token: token }));
    if (s.status_code === "FINISHED") break;
    if (s.status_code === "ERROR" || s.status_code === "EXPIRED") throw new MetaErr("meta_error", `Instagram no pudo procesar el video (${s.status || s.status_code}).`);
    await sleep(3000);
  }
  const p = await gx(`${G}/${igId}/media_publish`, form({ creation_id: c.id, access_token: token }));
  let url: string | null = null;
  try { url = (await gx(`${G}/${p.id}?` + new URLSearchParams({ fields: "permalink", access_token: token }))).permalink || null; } catch { /* opcional */ }
  return { id: String(p.id), url };
}

/** Facebook: Reel de Página (start → file_url → esperar subida → finish). Si Reels no está disponible, usa /videos. */
async function publishFB(pageId: string, token: string, videoUrl: string, caption: string, t0: number) {
  let videoId: string;
  try {
    const st = await gx(`${G}/${pageId}/video_reels`, form({ upload_phase: "start", access_token: token }));
    videoId = String(st.video_id);
    const up = await fetch(st.upload_url, { method: "POST", headers: { Authorization: `OAuth ${token}`, file_url: videoUrl } });
    const uj = await up.json().catch(() => ({}));
    if (!up.ok || uj.error) throw new MetaErr("meta_error", uj?.error?.message || `Facebook no pudo descargar el video (${up.status}).`);
    for (;;) { // esperar a que Meta termine de DESCARGAR el archivo (después ya se puede borrar de R2)
      if (Date.now() - t0 > BUDGET_MS) throw new MetaErr("timeout", "Facebook sigue recibiendo el video. Revisa tu Página en unos minutos antes de reintentar.");
      const s = await gx(`${G}/${videoId}?` + new URLSearchParams({ fields: "status", access_token: token }));
      const ph = s.status?.uploading_phase?.status;
      if (ph === "complete") break;
      if (ph === "error") throw new MetaErr("meta_error", "Facebook no pudo recibir el video.");
      await sleep(3000);
    }
    await gx(`${G}/${pageId}/video_reels`, form({
      upload_phase: "finish", video_id: videoId, video_state: "PUBLISHED", description: caption, access_token: token,
    }));
  } catch (e: any) {
    if (e?.code === "auth_expired" || e?.code === "timeout") throw e;
    // Alternativa: video normal de Página con file_url (Meta lo descarga y publica)
    const v = await gx(`${G}/${pageId}/videos`, form({ file_url: videoUrl, description: caption, access_token: token }));
    videoId = String(v.id);
  }
  return { id: videoId, url: `https://www.facebook.com/reel/${videoId}` };
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  try {
    const user = await userFrom(req);
    if (!user) throw new Fail("no_session", "Inicia sesión en PublicaYa para publicar.", 401);
    const b = await req.json().catch(() => ({}));
    const targets: string[] = [...new Set((Array.isArray(b.targets) ? b.targets : []).filter((t: string) => t === "instagram" || t === "facebook"))] as string[];
    if (!targets.length) throw new Fail("bad_request", "Elige Instagram, Facebook o ambos.", 400);
    const caption = typeof b.caption === "string" ? b.caption.slice(0, 2200) : "";
    const sb = admin();
    const c = r2Client();

    // Clave R2 (propia del usuario) y URL que verá Meta
    let key: string = typeof b.r2_key === "string" ? b.r2_key : "";
    if (!key && typeof b.video_url === "string") { // deducir la clave desde una URL de R2
      const i = b.video_url.indexOf(c.base.split("/").pop()! + "/");
      key = i >= 0 ? decodeURIComponent(b.video_url.slice(i + c.base.split("/").pop()!.length + 1).split("?")[0]) : "";
    }
    if (!key || !ownsKey(user.id, key)) throw new Fail("bad_request", "Falta el video temporal (r2_key) o no es tuyo.", 400);
    const videoUrl = await presignGet(c, key, 3600); // el bucket no es público: URL firmada de 1 h

    // Cuentas del usuario
    const pick = async (platform: "instagram" | "facebook", id?: string) => {
      let q = sb.from("social_accounts").select("id, external_id, handle").eq("user_id", user.id).eq("platform", platform);
      if (id) q = q.eq("id", id); else if (b.app_ws) q = q.eq("app_ws", b.app_ws);
      const { data } = await q.order("created_at").limit(1).maybeSingle();
      if (!data?.external_id) throw new MetaErr("not_connected", `No hay una cuenta de ${platform === "instagram" ? "Instagram" : "Facebook"} conectada.`);
      return data;
    };

    const t0 = Date.now();
    const run = async (platform: "instagram" | "facebook") => {
      const acc = await pick(platform, platform === "instagram" ? b.instagram_account_id : b.facebook_account_id);
      const token = await tokenOf(sb, acc.id);
      const r = platform === "instagram"
        ? await publishIG(acc.external_id, token, videoUrl, caption, t0)
        : await publishFB(acc.external_id, token, videoUrl, caption, t0);
      return { account_id: acc.id, ...r };
    };
    const settled = await Promise.allSettled(targets.map((t) => run(t as any)));

    const results: Record<string, any> = {};
    let allOk = true;
    settled.forEach((s, i) => {
      const t = targets[i];
      if (s.status === "fulfilled") results[t] = { ok: true, ...s.value };
      else { allOk = false; results[t] = { ok: false, code: (s.reason as any)?.code || "error", error: (s.reason as any)?.message || "Error inesperado" }; }
    });

    // Guardar IDs para métricas (si la app mandó post_id). Mejor esfuerzo: nunca rompe la respuesta.
    if (b.post_id) {
      for (const t of targets) {
        const r = results[t];
        try {
          await sb.from("post_targets").upsert({
            post_id: b.post_id, user_id: user.id, account_id: r.account_id ?? null, platform: t,
            status: r.ok ? "published" : "failed", external_id: r.id ?? null, external_url: r.url ?? null,
            published_at: r.ok ? new Date().toISOString() : null,
          });
        } catch { /* ignorar */ }
      }
    }

    // Borrar de R2 SOLO si todo lo pedido salió bien
    let r2_deleted = false;
    if (allOk) {
      try {
        r2_deleted = await deleteObject(c, key);
        if (r2_deleted) await sb.from("r2_temp_files").update({ status: "deleted" }).eq("object_key", key);
      } catch { /* el ciclo de vida de R2 lo limpiará */ }
    }
    return json({ ok: allOk, results, r2_deleted, ...(allOk ? {} : { code: "partial_or_failed", message: "Alguna red no se pudo publicar. El video temporal se conserva para reintentar." }) }, allOk ? 200 : 207);
  } catch (e) { return fail(e); }
});
