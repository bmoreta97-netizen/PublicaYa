// Utilidades compartidas por las funciones de YouTube de PublicaYa.
// Los secretos se leen SOLO de Supabase → Edge Functions → Secrets. Nunca se escriben en el código.
import { createClient } from "npm:@supabase/supabase-js@2";

export const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, GET, OPTIONS",
  "Access-Control-Max-Age": "86400",
};
export const json = (b: unknown, s = 200) =>
  new Response(JSON.stringify(b), { status: s, headers: { ...cors, "Content-Type": "application/json" } });

/** Error con código legible por la app (la app lo traduce a un mensaje claro). */
export class Fail extends Error {
  code: string; status: number;
  constructor(code: string, message: string, status = 400) { super(message); this.code = code; this.status = status; }
}
export const fail = (e: any) =>
  json({ ok: false, code: typeof e?.code === "string" ? e.code : "error", message: e?.message || "Error inesperado" }, e?.status || 500);

export const env = (n: string) => Deno.env.get(n) || "";
export const REDIRECT_URI = () => `${env("SUPABASE_URL")}/functions/v1/oauth-callback`;
export const admin = () =>
  createClient(env("SUPABASE_URL"), env("SUPABASE_SERVICE_ROLE_KEY"), { auth: { persistSession: false } });

/** Comprueba que estén los 3 secretos obligatorios; si falta alguno, dice exactamente cuáles. */
export function needSecrets() {
  const miss = ["YT_CLIENT_ID", "YT_CLIENT_SECRET", "PY_SECRET_KEY"].filter((n) => !env(n));
  if (miss.length) throw new Fail("not_configured", `Falta configurar YouTube en Supabase. Secretos que faltan: ${miss.join(", ")}. Mira docs/YOUTUBE.md.`, 500);
}

/** Usuario de PublicaYa que hace la llamada (valida su sesión). */
export async function userFrom(req: Request) {
  // Llamada interna de process-scheduled: secreto de cron + id del usuario en nombre del cual se publica.
  const cron = env("CRON_SECRET"), given = req.headers.get("x-cron-secret") || "", as = req.headers.get("x-act-as") || "";
  if (cron && given && as && safeEq(given, cron)) {
    const { data, error } = await admin().auth.admin.getUserById(as);
    return error || !data.user ? null : data.user;
  }
  const jwt = (req.headers.get("Authorization") || "").replace(/^Bearer\s+/i, "");
  if (!jwt) return null;
  const { data, error } = await admin().auth.getUser(jwt);
  return error || !data.user ? null : data.user;
}

/** Prueba gratis de 7 días: se intenta la PRIMERA vez que el usuario vincula una cuenta de red (una sola vez por usuario).
 *  La decide start_trial() (supabase/10-anti-abuso.sql): exige una identidad de red real y rechaza identidades que ya usaron la prueba.
 *  Nunca rompe la vinculación: cualquier fallo solo se registra. */
export async function startTrialOnce(sb: any, uid: string) {
  try {
    if (!uid) return;
    const prev = await sb.from("subscriptions").select("id").eq("user_id", uid).eq("provider", "trial").limit(1);
    if (prev.data && prev.data.length) return; // ya tuvo (o tiene) su prueba: no se vuelve a intentar
    const { data, error } = await sb.rpc("start_trial", { p_uid: uid, p_days: 7 });
    if (error) console.error("start_trial:", error.message); else console.log("start_trial:", JSON.stringify(data));
  } catch (e: any) { console.error("start_trial:", e?.message || e); }
}

/** Comparación en tiempo constante (para secretos). */
export function safeEq(a: string, b: string) {
  if (a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}

/** A dónde puede volver el usuario después de Google: la app Android o las direcciones de ALLOWED_RETURNS. */
export function allowedReturn(ret: string) {
  if (ret === "publicaya://auth") return true;
  const extra = env("ALLOWED_RETURNS").split(",").map((s) => s.trim()).filter(Boolean);
  return extra.some((p) => ret === p || ret.startsWith(p));
}

/* ---------- cifrado de tokens (AES-GCM) y firma del "state" (HMAC), derivados de PY_SECRET_KEY ---------- */
const enc = new TextEncoder();
const b64 = (u: Uint8Array) => { let s = ""; u.forEach((c) => (s += String.fromCharCode(c))); return btoa(s); };
const unb64 = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
const b64u = (u: Uint8Array) => b64(u).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const unb64u = (s: string) => unb64(s.replace(/-/g, "+").replace(/_/g, "/") + "=".repeat((4 - (s.length % 4)) % 4));
async function key(label: string, usage: KeyUsage[], alg: any) {
  const raw = await crypto.subtle.digest("SHA-256", enc.encode(label + ":" + env("PY_SECRET_KEY")));
  return crypto.subtle.importKey("raw", raw, alg, false, usage);
}
export async function seal(text: string) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv }, await key("enc", ["encrypt"], { name: "AES-GCM" }), enc.encode(text)));
  return b64(iv) + "." + b64(ct);
}
export async function open(s: string) {
  const [i, c] = s.split(".");
  return new TextDecoder().decode(await crypto.subtle.decrypt({ name: "AES-GCM", iv: unb64(i) }, await key("enc", ["decrypt"], { name: "AES-GCM" }), unb64(c)));
}
export async function signState(p: Record<string, unknown>) {
  const body = b64u(enc.encode(JSON.stringify(p)));
  const sig = new Uint8Array(await crypto.subtle.sign("HMAC", await key("state", ["sign"], { name: "HMAC", hash: "SHA-256" }), enc.encode(body)));
  return body + "." + b64u(sig);
}
export async function readState(s: string): Promise<any | null> {
  const [body, sig] = (s || "").split(".");
  if (!body || !sig) return null;
  const ok = await crypto.subtle.verify("HMAC", await key("state", ["verify"], { name: "HMAC", hash: "SHA-256" }), unb64u(sig), enc.encode(body));
  if (!ok) return null;
  const p = JSON.parse(new TextDecoder().decode(unb64u(body)));
  return p.exp && p.exp > Date.now() ? p : null;
}

/** Token de acceso vigente de una cuenta: lo renueva con el refresh token si está por vencer. */
export async function freshToken(sb: any, accountId: string): Promise<string> {
  const { data: t } = await sb.from("social_tokens").select("*").eq("account_id", accountId).maybeSingle();
  if (!t) throw new Fail("auth_expired", "Esta cuenta de YouTube no tiene permisos guardados. Desconéctala y vuelve a conectarla.", 401);
  if (t.expires_at && new Date(t.expires_at).getTime() - Date.now() > 60_000) return await open(t.access_token_enc);
  if (!t.refresh_token_enc) throw new Fail("auth_expired", "Google cerró el acceso. Desconecta y vuelve a conectar tu cuenta de YouTube.", 401);
  const r = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ client_id: env("YT_CLIENT_ID"), client_secret: env("YT_CLIENT_SECRET"), refresh_token: await open(t.refresh_token_enc), grant_type: "refresh_token" }),
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) {
    if (j.error === "invalid_grant") throw new Fail("auth_expired", "Google canceló el permiso (en modo «Testing» caduca a los 7 días). Desconecta y vuelve a conectar tu cuenta de YouTube.", 401);
    throw new Fail("google_error", `Google rechazó la renovación del acceso: ${j.error_description || j.error || r.status}`, 502);
  }
  await sb.from("social_tokens").update({
    access_token_enc: await seal(j.access_token),
    expires_at: new Date(Date.now() + (j.expires_in || 3600) * 1000).toISOString(),
    updated_at: new Date().toISOString(),
  }).eq("account_id", accountId);
  return j.access_token;
}
