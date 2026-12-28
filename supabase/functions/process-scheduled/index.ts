// Publica en segundo plano los videos programados (tabla scheduled_posts) y avisa con una notificación push (FCM).
// La llama GitHub Actions cada 5 minutos con el encabezado x-cron-secret (secreto CRON_SECRET).
// Reutiliza youtube-upload, tiktok-upload y meta-publish llamándolas por HTTP en nombre del usuario
// (x-cron-secret + x-act-as, ver userFrom en _shared/util.ts), así no se duplica su lógica.
// Secretos (solo en Supabase → Edge Functions → Secrets): CRON_SECRET, FCM_PROJECT_ID, FCM_CLIENT_EMAIL, FCM_PRIVATE_KEY.
import { admin, cors, env, fail, Fail, json, safeEq } from "../_shared/util.ts";
import { deleteObject, keyOf, MAX_R2_BYTES, r2Client } from "../_shared/r2.ts";

const NAME: Record<string, string> = { youtube: "YouTube", tiktok: "TikTok", instagram: "Instagram", facebook: "Facebook", x: "X" };
const BUDGET_MS = 110_000; // margen bajo el límite de tiempo de la función; lo que no alcance queda 'pending' para la siguiente corrida
const MAX_PER_RUN = 10;

type Net = { pid: string; handle?: string; account_id?: string; privacy?: string; text?: { title?: string; desc?: string; tags?: string[] } };
type Res = { pid: string; handle: string; ok: boolean; error?: string; url?: string; id?: string; ttid?: string };

const short = (s: string, n = 90) => { s = String(s || "").replace(/\s+/g, " ").trim(); return s.length > n ? s.slice(0, n - 1) + "…" : s; };

/** Llama a otra función de PublicaYa en nombre del usuario. */
async function callFn(name: string, uid: string, body: unknown) {
  const r = await fetch(`${env("SUPABASE_URL")}/functions/v1/${name}`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-cron-secret": env("CRON_SECRET"), "x-act-as": uid, apikey: env("SUPABASE_ANON_KEY") || env("SUPABASE_SERVICE_ROLE_KEY") },
    body: JSON.stringify(body),
  });
  const j: any = await r.json().catch(() => ({}));
  return { status: r.status, j };
}

/* ───────────────────────── FCM HTTP v1 ───────────────────────── */
const b64u = (u: Uint8Array | string) => {
  const b = typeof u === "string" ? new TextEncoder().encode(u) : u;
  let s = ""; b.forEach((c) => (s += String.fromCharCode(c)));
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
};
let FCM_CACHE: { t: string; exp: number } | null = null;
async function fcmAccessToken(): Promise<string> {
  if (FCM_CACHE && FCM_CACHE.exp > Date.now() + 60_000) return FCM_CACHE.t;
  const email = env("FCM_CLIENT_EMAIL"), pem = env("FCM_PRIVATE_KEY").replace(/\\n/g, "\n").replace(/^"|"$/g, "");
  if (!email || !pem) throw new Error("Faltan FCM_CLIENT_EMAIL / FCM_PRIVATE_KEY");
  const der = Uint8Array.from(atob(pem.replace(/-----[^-]+-----/g, "").replace(/\s+/g, "")), (c) => c.charCodeAt(0));
  const key = await crypto.subtle.importKey("pkcs8", der, { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" }, false, ["sign"]);
  const now = Math.floor(Date.now() / 1000);
  const head = b64u(JSON.stringify({ alg: "RS256", typ: "JWT" }));
  const claim = b64u(JSON.stringify({ iss: email, scope: "https://www.googleapis.com/auth/firebase.messaging", aud: "https://oauth2.googleapis.com/token", iat: now, exp: now + 3600 }));
  const sig = new Uint8Array(await crypto.subtle.sign("RSASSA-PKCS1-v1_5", key, new TextEncoder().encode(head + "." + claim)));
  const r = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer", assertion: head + "." + claim + "." + b64u(sig) }),
  });
  const j: any = await r.json().catch(() => ({}));
  if (!r.ok || !j.access_token) throw new Error(`Google no dio token FCM: ${j.error_description || j.error || r.status}`);
  FCM_CACHE = { t: j.access_token, exp: Date.now() + (j.expires_in || 3600) * 1000 };
  return j.access_token;
}

async function push(sb: any, uid: string, title: string, body: string, data: Record<string, string> = {}) {
  try {
    const project = env("FCM_PROJECT_ID");
    if (!project) return;
    const { data: toks } = await sb.from("device_tokens").select("id,fcm_token").eq("user_id", uid);
    if (!toks?.length) return;
    const at = await fcmAccessToken();
    for (const t of toks) {
      const r = await fetch(`https://fcm.googleapis.com/v1/projects/${project}/messages:send`, {
        method: "POST", headers: { Authorization: `Bearer ${at}`, "Content-Type": "application/json" },
        body: JSON.stringify({ message: { token: t.fcm_token, notification: { title, body }, data, android: { priority: "HIGH", notification: { channel_id: "default" } } } }),
      });
      if (!r.ok) {
        const e: any = await r.json().catch(() => ({}));
        const st = e?.error?.status || "";
        if (r.status === 404 || st === "NOT_FOUND" || st === "UNREGISTERED" || (st === "INVALID_ARGUMENT" && r.status === 400)) await sb.from("device_tokens").delete().eq("id", t.id);
        else console.error("FCM", r.status, JSON.stringify(e).slice(0, 300));
      }
    }
  } catch (e) { console.error("push", (e as Error).message); }
}

/* ───────────────────────── publicación de un registro ───────────────────────── */
async function runOne(sb: any, row: any): Promise<Res[]> {
  const uid: string = row.user_id, nets: Net[] = Array.isArray(row.nets) ? row.nets : [];
  const base = `${uid}/sched/${row.id}`;
  const res: Res[] = [];
  const temp: string[] = [];
  let r2key = "";

  const txt = (n: Net) => ({ title: n.text?.title || row.title || "Video", desc: n.text?.desc ?? row.description ?? "", tags: n.text?.tags || [] });
  const copy = async (suffix: string) => {
    const dst = `${base}-${suffix}.mp4`;
    await sb.storage.from("media").remove([dst]);
    const { error } = await sb.storage.from("media").copy(row.video_path, dst);
    if (error) throw new Fail("file_missing", "No se encontró el video guardado para publicar. Vuelve a programarlo.", 404);
    temp.push(dst);
    return dst;
  };
  const errOf = (r: { status: number; j: any }) => short(r.j?.message || r.j?.error || `error ${r.status}`, 300);

  try {
    // ¿existe el video?
    const sg = await sb.storage.from("media").createSignedUrl(row.video_path, 900);
    if (sg.error || !sg.data) {
      for (const n of nets) res.push({ pid: n.pid, handle: n.handle || "", ok: false, error: "El video programado ya no está guardado. Vuelve a programarlo." });
      return res;
    }

    // YouTube y TikTok: una copia por red (sus funciones borran el archivo de Storage al terminar)
    for (const n of nets.filter((x) => x.pid === "youtube" || x.pid === "tiktok")) {
      const h = n.handle || "";
      try {
        if (!n.account_id) throw new Fail("no_account", `La cuenta de ${NAME[n.pid]} no estaba identificada. Vuelve a programarlo.`);
        const t = txt(n);
        if (n.pid === "youtube") {
          const path = await copy("yt");
          const r = await callFn("youtube-upload", uid, { account_id: n.account_id, path, title: t.title, description: t.desc, tags: t.tags, ...(n.privacy ? { privacy: n.privacy } : {}), shorts: true });
          if (r.status >= 300 || r.j?.ok === false) throw new Error(errOf(r));
          res.push({ pid: "youtube", handle: h, ok: true, url: r.j.url, id: r.j.video_id });
        } else {
          const path = await copy("tt");
          const r = await callFn("tiktok-upload", uid, { account_id: n.account_id, path, title: t.desc || t.title, ...(n.privacy ? { privacy: n.privacy } : {}) });
          if (r.status >= 300 || r.j?.ok === false) throw new Error(errOf(r));
          res.push({ pid: "tiktok", handle: h, ok: true, url: r.j.url, ttid: r.j.publish_id });
        }
      } catch (e) { res.push({ pid: n.pid, handle: h, ok: false, error: short((e as Error).message, 300) }); }
    }

    // Instagram + Facebook: una sola llamada a meta-publish con el video en R2
    const metas = nets.filter((x) => x.pid === "instagram" || x.pid === "facebook");
    if (metas.length) {
      try {
        const c = r2Client();
        const dl = await fetch(sg.data.signedUrl);
        if (!dl.ok) throw new Fail("file_missing", "No se pudo leer el video guardado.", 404);
        const buf = await dl.arrayBuffer();
        r2key = keyOf(uid, "mp4");
        const rv = await sb.rpc("r2_reserve", { p_key: r2key, p_size: buf.byteLength, p_max: MAX_R2_BYTES });
        if (rv.error || !rv.data?.ok) { r2key = ""; throw new Fail("r2_full", "El almacenamiento temporal está lleno. Inténtalo más tarde.", 507); }
        const put = await c.aws.fetch(`${c.base}/${r2key}`, { method: "PUT", headers: { "Content-Type": "video/mp4" }, body: buf });
        if (!put.ok) throw new Fail("r2_error", `R2 respondió ${put.status} al subir el video.`, 502);
        await sb.from("r2_temp_files").update({ status: "active", expires_at: new Date(Date.now() + 24 * 3600_000).toISOString() }).eq("object_key", r2key);
        const ig = metas.find((m) => m.pid === "instagram"), fb = metas.find((m) => m.pid === "facebook");
        const cap = (n?: Net) => { if (!n) return ""; const t = txt(n); return [t.desc || t.title, (t.tags || []).map((x) => "#" + String(x).replace(/^#/, "")).join(" ")].filter(Boolean).join("\n\n").slice(0, 2200); };
        const r = await callFn("meta-publish", uid, {
          r2_key: r2key, caption: cap(ig || fb), targets: metas.map((m) => m.pid), app_ws: row.workspace_id || "",
          instagram_account_id: ig?.account_id, facebook_account_id: fb?.account_id,
        });
        const out = r.j?.results || {};
        for (const n of metas) {
          const o = out[n.pid];
          if (o?.ok) res.push({ pid: n.pid, handle: n.handle || "", ok: true, url: o.url, id: o.id });
          else res.push({ pid: n.pid, handle: n.handle || "", ok: false, error: short(o?.error || r.j?.message || `error ${r.status}`, 300) });
        }
      } catch (e) {
        for (const n of metas) if (!res.find((x) => x.pid === n.pid)) res.push({ pid: n.pid, handle: n.handle || "", ok: false, error: short((e as Error).message, 300) });
      }
    }

    // X (u otra red) no se puede publicar desde el servidor
    for (const n of nets) if (!["youtube", "tiktok", "instagram", "facebook"].includes(n.pid))
      res.push({ pid: n.pid, handle: n.handle || "", ok: false, error: `${NAME[n.pid] || n.pid} solo se puede publicar desde la app.` });
    return res;
  } finally {
    // limpieza de copias y del objeto temporal de R2 (si meta-publish no lo borró ya)
    if (temp.length) await sb.storage.from("media").remove(temp).catch(() => {});
    if (r2key) {
      try { const ok = await deleteObject(r2Client(), r2key); if (ok) await sb.from("r2_temp_files").update({ status: "deleted" }).eq("object_key", r2key); } catch { /* caduca solo */ }
    }
  }
}

async function addHistory(sb: any, row: any, res: Res[]) {
  const okR = res.filter((r) => r.ok);
  if (!okR.length) return;
  const ts = Date.now();
  const when = new Date(row.scheduled_for);
  const date_text = when.toLocaleString("es-EC", { timeZone: "America/Guayaquil", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
  const { error } = await sb.from("publication_history").upsert({
    user_id: row.user_id, entry_id: ts, name: row.title || "Video programado", date_text,
    sched: { ts: when.getTime(), at: date_text, server: true },
    nets: okR.map((r) => ({ pid: r.pid, h: r.handle, url: r.url || "", vid: r.id || "", ttid: r.ttid || undefined, views: 0, likes: 0, comments: 0, ret: null, real: true, ts })),
    updated_at: new Date().toISOString(),
  }, { onConflict: "user_id,entry_id" });
  if (error) console.error("history", error.message);
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  try {
    const secret = env("CRON_SECRET");
    if (!secret) throw new Fail("not_configured", "Falta el secreto CRON_SECRET en Supabase.", 500);
    if (!safeEq(req.headers.get("x-cron-secret") || "", secret)) throw new Fail("forbidden", "No autorizado.", 403);

    const sb = admin();
    const t0 = Date.now();
    const { data: due, error } = await sb.from("scheduled_posts").select("*").eq("status", "pending").lte("scheduled_for", new Date().toISOString()).order("scheduled_for").limit(MAX_PER_RUN);
    if (error) throw new Fail("db_error", error.message, 500);

    const summary: any[] = [];
    for (const d of due || []) {
      if (Date.now() - t0 > BUDGET_MS) break;
      // a) reclamar el registro de forma atómica (si otra corrida lo tomó, no devuelve nada)
      const { data: row } = await sb.from("scheduled_posts").update({ status: "processing", error_message: null }).eq("id", d.id).eq("status", "pending").select("*").maybeSingle();
      if (!row) continue;
      let res: Res[] = [];
      try {
        res = await runOne(sb, row); // b)
      } catch (e) {
        res = (Array.isArray(row.nets) ? row.nets : []).map((n: Net) => ({ pid: n.pid, handle: n.handle || "", ok: false, error: short((e as Error).message, 300) }));
      }
      await addHistory(sb, row, res); // c)
      const bad = res.filter((r) => !r.ok), good = res.filter((r) => r.ok);
      if (!res.length) res.push({ pid: "", handle: "", ok: false, error: "No había redes para publicar." }), bad.push(res[0]);
      if (!bad.length) { // d)
        await sb.from("scheduled_posts").update({ status: "done", error_message: null }).eq("id", row.id);
        await sb.storage.from("media").remove([row.video_path]).catch(() => {});
        await push(sb, row.user_id, "PublicaYa ✓", `Tu video se publicó en ${good.map((r) => NAME[r.pid] || r.pid).join(", ")}.`, { type: "scheduled_done", id: row.id }); // e)
      } else {
        const msg = bad.map((r) => `${NAME[r.pid] || r.pid || "General"}: ${r.error}`).join(" | ");
        await sb.from("scheduled_posts").update({ status: "failed", error_message: msg }).eq("id", row.id);
        const names = bad.map((r) => NAME[r.pid] || r.pid || "las redes");
        await push(sb, row.user_id, "Error al publicar", `No se pudo subir a ${names.join(", ")}: ${short(bad[0].error || "error desconocido", 80)}.`, { type: "scheduled_failed", id: row.id });
      }
      summary.push({ id: row.id, ok: good.length, failed: bad.length });
    }
    return json({ ok: true, due: due?.length || 0, processed: summary });
  } catch (e) { return fail(e); }
});
