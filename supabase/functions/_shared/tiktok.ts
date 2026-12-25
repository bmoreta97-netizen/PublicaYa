// Utilidades compartidas por las funciones de TikTok de PublicaYa (no toca _shared/util.ts: lo reutiliza).
// Los secretos se leen SOLO de Supabase → Edge Functions → Secrets: TIKTOK_CLIENT_KEY, TIKTOK_CLIENT_SECRET y PY_SECRET_KEY.
import { env, Fail, open, seal } from "./util.ts";

export const TT_REDIRECT = () => `${env("SUPABASE_URL")}/functions/v1/tiktok-callback`;
export const TT_SCOPES = "user.info.basic,video.upload,video.publish,video.list"; // video.list = leer visualizaciones, me gusta y comentarios (tiktok-stats)
export const TT_API = "https://open.tiktokapis.com";

/** Comprueba los secretos obligatorios; si falta alguno, dice exactamente cuáles. */
export function needTikTok() {
  const miss = ["TIKTOK_CLIENT_KEY", "TIKTOK_CLIENT_SECRET", "PY_SECRET_KEY"].filter((n) => !env(n));
  if (miss.length) throw new Fail("not_configured", `Falta configurar TikTok en Supabase. Secretos que faltan: ${miss.join(", ")}.`, 500);
}

/** Códigos de error de TikTok → [código para la app, mensaje en español]. */
const REASON: Record<string, [string, string]> = {
  access_token_invalid: ["auth_expired", "TikTok cerró el acceso a tu cuenta. Desconéctala y vuelve a conectarla."],
  token_not_authorized_for_specified_scopes: ["scope_missing", "Falta un permiso de TikTok. Desconecta y vuelve a conectar la cuenta marcando todos los permisos."],
  scope_not_authorized: ["scope_missing", "Falta un permiso de TikTok. Desconecta y vuelve a conectar la cuenta marcando todos los permisos."],
  rate_limit_exceeded: ["rate_limit", "TikTok limitó las solicitudes por ahora. Espera unos minutos e inténtalo otra vez."],
  spam_risk_too_many_posts: ["daily_limit", "Esta cuenta llegó al límite de publicaciones de hoy en TikTok. Inténtalo mañana."],
  spam_risk_user_banned_from_posting: ["banned", "TikTok no permite publicar a esta cuenta por ahora."],
  spam_risk_account_banned_from_posting: ["banned", "TikTok no permite publicar a esta cuenta por ahora."],
  spam_risk_text: ["bad_metadata", "TikTok rechazó el texto por riesgo de spam. Cámbialo e inténtalo otra vez."],
  spam_risk: ["bad_metadata", "TikTok rechazó la publicación por riesgo de spam."],
  reached_active_user_cap: ["user_cap", "La app de TikTok alcanzó su límite diario de usuarios. Inténtalo mañana."],
  unaudited_client_can_only_post_to_private_accounts: ["private_only", "En modo de prueba TikTok solo deja publicar a cuentas PRIVADAS. En TikTok: Perfil → Ajustes y privacidad → Privacidad → Cuenta privada, y vuelve a intentarlo."],
  privacy_level_option_mismatch: ["privacy", "La privacidad elegida no está permitida para esta cuenta de TikTok."],
  file_format_check_failed: ["bad_video", "TikTok no aceptó el formato del video. Usa MP4 (H.264 + AAC)."],
  duration_check_failed: ["bad_video", "La duración del video no es válida para TikTok."],
  frame_rate_check_failed: ["bad_video", "TikTok no aceptó los fotogramas por segundo del video (entre 23 y 60 fps)."],
  picture_size_check_failed: ["bad_video", "TikTok no aceptó la resolución del video."],
  invalid_param: ["bad_metadata", "TikTok rechazó algún dato de la publicación (texto o video). Revísalos."],
  invalid_file_upload: ["upload_failed", "TikTok no recibió el video completo. Inténtalo otra vez."],
  url_ownership_unverified: ["tiktok_error", "TikTok no pudo verificar la dirección de subida."],
  publish_cancelled: ["tiktok_error", "La publicación se canceló en TikTok."],
  auth_removed: ["auth_expired", "Quitaste el permiso de PublicaYa en TikTok. Vuelve a conectar la cuenta."],
  internal: ["tiktok_error", "TikTok tuvo un error interno. Inténtalo otra vez en unos minutos."],
  internal_error: ["tiktok_error", "TikTok tuvo un error interno. Inténtalo otra vez en unos minutos."],
};

/** Detalle TEXTUAL de lo que respondió TikTok: status HTTP, código (reason), message y log_id (el que pide el soporte de TikTok). */
export const ttDetail = (code: string, message?: unknown, http?: number, logId?: unknown) =>
  `TikTok ${http ?? "?"} · code: ${code || "(sin code)"} · message: ${message ? String(message) : "(sin message)"}${logId ? ` · log_id: ${logId}` : ""}`;

/** Lee la respuesta de TikTok como texto: si no es JSON válido, el texto crudo NO se pierde (va en error.message). */
export async function ttRead(r: Response): Promise<any> {
  const raw = await r.text().catch(() => "");
  try { return raw ? JSON.parse(raw) : {}; }
  catch { return { error: { code: "http_" + r.status, message: raw.slice(0, 300) || "(respuesta que no es JSON)" } }; }
}

/** Convierte un error de la API de TikTok (`error.code` o `fail_reason`) en un Fail: mensaje claro + lo que dijo TikTok TEXTUAL (status, code, message, log_id). */
export function ttFail(code: string, detail?: string, status = 502, http?: number, logId?: unknown) {
  const real = ttDetail(code, detail, http, logId);
  const m = REASON[code];
  if (m) return new Fail(m[0], `${m[1]} (${real})`, m[0] === "auth_expired" ? 401 : status);
  return new Fail("tiktok_error", `TikTok respondió con error. ${real}`, status);
}

/** Respuesta de la API v2 de TikTok: {data, error:{code:"ok"|...}}. Lanza si el código no es "ok" (y registra el body COMPLETO en los logs). */
export function ttCheck(j: any, httpStatus: number) {
  const code = j?.error?.code;
  if (httpStatus >= 400 || (code && code !== "ok")) {
    console.error(`tiktok: TikTok respondió ${httpStatus}, body completo:`, JSON.stringify(j ?? null));
    throw ttFail(String(code || "http_" + httpStatus), j?.error?.message, 502, httpStatus, j?.error?.log_id);
  }
  return j?.data ?? {};
}

/** Token de acceso vigente de una cuenta: lo renueva con el refresh token si está por vencer. */
export async function ttFreshToken(sb: any, accountId: string): Promise<string> {
  const { data: t } = await sb.from("social_tokens").select("*").eq("account_id", accountId).maybeSingle();
  if (!t) throw new Fail("auth_expired", "Esta cuenta de TikTok no tiene permisos guardados. Desconéctala y vuelve a conectarla.", 401);
  if (t.expires_at && new Date(t.expires_at).getTime() - Date.now() > 60_000) return await open(t.access_token_enc);
  if (!t.refresh_token_enc) throw new Fail("auth_expired", "TikTok cerró el acceso. Desconecta y vuelve a conectar tu cuenta de TikTok.", 401);
  const r = await fetch(`${TT_API}/v2/oauth/token/`, {
    method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded", "Cache-Control": "no-cache" },
    body: new URLSearchParams({ client_key: env("TIKTOK_CLIENT_KEY"), client_secret: env("TIKTOK_CLIENT_SECRET"), grant_type: "refresh_token", refresh_token: await open(t.refresh_token_enc) }),
  });
  const raw = await r.text().catch(() => "");
  let j: any = {};
  try { j = raw ? JSON.parse(raw) : {}; } catch { j = {}; }
  if (!r.ok || j.error || !j.access_token) {
    console.error(`tiktok: renovar el token respondió ${r.status}, body completo:`, raw || "(cuerpo vacío)");
    const real = `TikTok ${r.status} · error: ${j.error || "(sin error)"} · message: ${j.error_description || "(sin message)"}${j.log_id ? ` · log_id: ${j.log_id}` : ""}`;
    if (j.error === "invalid_grant") throw new Fail("auth_expired", `TikTok canceló el permiso. Desconecta y vuelve a conectar tu cuenta de TikTok. (${real})`, 401);
    throw new Fail("tiktok_error", `TikTok rechazó la renovación del acceso. ${real}`, 502);
  }
  await sb.from("social_tokens").update({
    access_token_enc: await seal(j.access_token),
    ...(j.refresh_token ? { refresh_token_enc: await seal(j.refresh_token) } : {}),
    expires_at: new Date(Date.now() + (Number(j.expires_in) || 86400) * 1000).toISOString(),
    updated_at: new Date().toISOString(),
  }).eq("account_id", accountId);
  return j.access_token;
}
