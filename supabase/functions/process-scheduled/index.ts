// Publica en segundo plano los videos programados (tabla scheduled_posts) y avisa con una notificación push (FCM).
// El video temporal vive en Cloudflare R2 (scheduled_posts.video_path = clave del objeto en R2); NUNCA en Supabase Storage.
// La llama GitHub Actions cada 5 minutos con el encabezado x-cron-secret (secreto CRON_SECRET).
// Reutiliza youtube-upload, tiktok-upload y meta-publish llamándolas por HTTP en nombre del usuario
// (x-cron-secret + x-act-as, ver userFrom en _shared/util.ts), así no se duplica su lógica.
// Secretos (solo en Supabase → Edge Functions → Secrets): CRON_SECRET, FCM_PROJECT_ID, FCM_CLIENT_EMAIL, FCM_PRIVATE_KEY.
import { admin, cors, env, fail, Fail, json, safeEq } from "../_shared/util.ts";
import { deleteObject, headSize, keyOf, MAX_R2_BYTES, ownsKey, r2Client } from "../_shared/r2.ts";

const NAME: Record<string, string> = { youtube: "YouTube", tiktok: "TikTok", instagram: "Instagram", facebook: "Facebook", x: "X" };
const BUDGET_MS = 40_000; // no se empieza un registro nuevo pasado este tiempo (queda 'pending' para la siguiente corrida)
const ROW_MS = 100_000; // máximo que se espera a las redes de un registro; pasado esto se cierra el registro igual (BUDGET_MS + ROW_MS queda bajo el límite de la función)
const MAX_PER_RUN = 10;

type Net = { pid: string; handle?: string; account_id?: string; privacy?: string; text?: { title?: string; desc?: string; tags?: string[] } };
type Res = { pid: string; handle: string; ok: boolean; error?: string; url?: string; id?: string; ttid?: string };

const short = (s: string, n = 90) => { s = String(s || "").replace(/\s+/g, " ").trim(); return s.length > n ? s.slice(0, n - 1) + "…" : s; };

/** tags siempre como arreglo: arreglo tal cual; texto ("#a #b" o "a,b") separado por comas/espacios; otro tipo → []. */
const tagList = (v: unknown): string[] =>
  Array.isArray(v) ? v.map((x) => String(x)).filter(Boolean) : typeof v === "string" ? v.split(/[,\s]+/).filter(Boolean) : [];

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
// El video se lee directamente de R2 con su clave (row.video_path). youtube-upload y tiktok-upload NO lo borran;
// meta-publish lo borra solo si TODAS sus redes salen bien, por eso Meta va al final.
async function runOne(row: any): Promise<Res[]> {
  const uid: string = row.user_id, nets: Net[] = Array.isArray(row.nets) ? row.nets : [];
  const key = String(row.video_path || "");
  const res: Res[] = [];
  const txt = (n: Net) => ({ title: n.text?.title || row.title || "Video", desc: n.text?.desc ?? row.description ?? "", tags: tagList(n.text?.tags) });
  const errOf = (r: { status: number; j: any }) => short(r.j?.message || r.j?.error || `error ${r.status}`, 300);
  const failAll = (msg: string) => nets.map((n) => ({ pid: n.pid, handle: n.handle || "", ok: false, error: msg }));

  if (!key || !ownsKey(uid, key)) return failAll("La ruta del video programado no es válida. Vuelve a programarlo.");
  let size: number | null = null;
  try { size = await headSize(r2Client(), key); } catch (e) { return failAll(`No se pudo leer el video en R2: ${short((e as Error).message, 200)}`); }
  if (!size) return failAll("El video programado ya no está en R2 (venció o se borró). Vuelve a programarlo.");

  // Todas las redes salen EN PARALELO (Promise.allSettled); cada una guarda su resultado en `res` y un fallo no frena a las demás.
  const tasks: Promise<void>[] = [];
  let metaCopy = ""; // copia del video para meta-publish (borra el objeto que recibe cuando todo sale bien: así no le quita el video a YouTube/TikTok)

  // YouTube y TikTok leen el video de R2 por su clave
  for (const n of nets.filter((x) => x.pid === "youtube" || x.pid === "tiktok")) tasks.push((async () => {
    const h = n.handle || "";
    try {
      if (!n.account_id) throw new Fail("no_account", `La cuenta de ${NAME[n.pid]} no estaba identificada. Vuelve a programarlo.`);
      const t = txt(n);
      if (n.pid === "youtube") {
        const r = await callFn("youtube-upload", uid, { account_id: n.account_id, r2_key: key, title: t.title, description: t.desc, tags: t.tags, ...(n.privacy ? { privacy: n.privacy } : {}), shorts: true });
        if (r.status >= 300 || r.j?.ok === false) throw new Error(errOf(r));
        res.push({ pid: "youtube", handle: h, ok: true, url: r.j.url, id: r.j.video_id });
      } else {
        const r = await callFn("tiktok-upload", uid, { account_id: n.account_id, r2_key: key, title: t.desc || t.title, ...(n.privacy ? { privacy: n.privacy } : {}) });
        if (r.status >= 300 || r.j?.ok === false) throw new Error(errOf(r));
        res.push({ pid: "tiktok", handle: h, ok: true, url: r.j.url, ttid: r.j.publish_id });
      }
    } catch (e) { res.push({ pid: n.pid, handle: h, ok: false, error: short((e as Error).message, 300) }); }
  })());

  // Instagram + Facebook: una sola llamada a meta-publish (descarga el video con una URL firmada de R2)
  const metas = nets.filter((x) => x.pid === "instagram" || x.pid === "facebook");
  if (metas.length) tasks.push((async () => {
    try {
      // copia dentro de R2 (server-side, sin descargar) con su propia reserva de cupo
      const c = r2Client(), copyKey = keyOf(uid, "mp4");
      const rv = await admin().rpc("r2_reserve", { p_key: copyKey, p_size: size, p_max: MAX_R2_BYTES });
      if (rv.error || !rv.data?.ok) throw new Fail("r2_full", "El almacenamiento temporal está lleno. Inténtalo más tarde.", 507);
      metaCopy = copyKey;
      const cp = await c.aws.fetch(`${c.base}/${copyKey}`, { method: "PUT", headers: { "x-amz-copy-source": `/${env("R2_BUCKET_NAME")}/${key}` } });
      const cb = await cp.text().catch(() => "");
      if (!cp.ok || /<Error>/i.test(cb)) throw new Fail("r2_error", `R2 no pudo preparar la copia para Meta (${cp.status}).`, 502);
      await admin().from("r2_temp_files").update({ status: "active", expires_at: new Date(Date.now() + 2 * 3600e3).toISOString() }).eq("object_key", copyKey);
      const ig = metas.find((m) => m.pid === "instagram"), fb = metas.find((m) => m.pid === "facebook");
      const cap = (n?: Net) => { if (!n) return ""; const t = txt(n); return [t.desc || t.title, (t.tags || []).map((x) => "#" + String(x).replace(/^#/, "")).join(" ")].filter(Boolean).join("\n\n").slice(0, 2200); };
      const r = await callFn("meta-publish", uid, {
        r2_key: copyKey, caption: cap(ig || fb), targets: metas.map((m) => m.pid), app_ws: row.workspace_id || "",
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
  })());

  // X (u otra red) no se puede publicar desde el servidor
  for (const n of nets) if (!["youtube", "tiktok", "instagram", "facebook"].includes(n.pid))
    res.push({ pid: n.pid, handle: n.handle || "", ok: false, error: `${NAME[n.pid] || n.pid} solo se puede publicar desde la app.` });

  // Se espera a todas (o hasta ROW_MS). Lo que no respondió a tiempo se marca como fallo sin confirmar, para poder cerrar el registro igual.
  let timer = 0;
  await Promise.race([Promise.allSettled(tasks), new Promise((r) => { timer = setTimeout(r, ROW_MS) as unknown as number; })]);
  clearTimeout(timer);
  const out = res.slice(); // las tareas rezagadas ya no modifican este resultado
  for (const n of nets) if (!out.some((x) => x.pid === n.pid))
    out.push({ pid: n.pid, handle: n.handle || "", ok: false, error: `${NAME[n.pid] || n.pid} no confirmó a tiempo. Revisa tu cuenta por si ya se publicó.` });
  if (metaCopy) await dropR2(admin(), metaCopy); // la copia de Meta (si meta-publish ya la borró, no pasa nada)
  return out;
}

/** Borra el video de R2 y libera su cupo en r2_temp_files. */
async function dropR2(sb: any, key: string) {
  try {
    if (await deleteObject(r2Client(), key)) await sb.from("r2_temp_files").update({ status: "deleted" }).eq("object_key", key);
  } catch (e) { console.error("r2 delete", (e as Error).message); /* si falla, vence solo */ }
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
        res = await runOne(row); // b) redes en paralelo
      } catch (e) {
        res = (Array.isArray(row.nets) ? row.nets : []).map((n: Net) => ({ pid: n.pid, handle: n.handle || "", ok: false, error: short((e as Error).message, 300) }));
      }
      const bad = res.filter((r) => !r.ok), good = res.filter((r) => r.ok);
      if (!res.length) { const g = { pid: "", handle: "", ok: false, error: "No había redes para publicar." }; res.push(g); bad.push(g); }
      // Primero lo más importante (estado y aviso); cada paso va aislado para que un fallo no impida los siguientes.
      const step = async (f: () => Promise<unknown>) => { try { await f(); } catch (e) { console.error("paso", (e as Error).message); } };
      if (!bad.length) { // d)
        await step(() => sb.from("scheduled_posts").update({ status: "done", error_message: null }).eq("id", row.id));
        await step(() => addHistory(sb, row, res)); // c)
        await step(() => dropR2(sb, row.video_path)); // se borra de R2
        await step(() => push(sb, row.user_id, "PublicaYa ✓", `Tu video se publicó en ${good.map((r) => NAME[r.pid] || r.pid).join(", ")}.`, { type: "scheduled_done", id: row.id })); // e)
      } else {
        const msg = bad.map((r) => `${NAME[r.pid] || r.pid || "General"}: ${r.error}`).join(" | ");
        await step(() => sb.from("scheduled_posts").update({ status: "failed", error_message: msg }).eq("id", row.id));
        await step(() => addHistory(sb, row, res)); // las redes que sí salieron bien quedan en el historial
        // el video no se borra aún (por si lo revisas), pero se acorta su vida en R2 a 24 h para no ocupar cupo
        await step(() => sb.from("r2_temp_files").update({ expires_at: new Date(Date.now() + 24 * 3600e3).toISOString() }).eq("object_key", row.video_path).eq("status", "active"));
        const names = bad.map((r) => NAME[r.pid] || r.pid || "las redes");
        await step(() => push(sb, row.user_id, "Error al publicar", `No se pudo subir a ${names.join(", ")}: ${short(bad[0].error || "error desconocido", 80)}.`, { type: "scheduled_failed", id: row.id }));
      }
      summary.push({ id: row.id, ok: good.length, failed: bad.length });
    }
    return json({ ok: true, due: due?.length || 0, processed: summary });
  } catch (e) { return fail(e); }
});
