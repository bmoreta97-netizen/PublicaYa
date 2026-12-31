// Llamada común a la API de Google Gemini para las funciones gemini-subtitles y gemini-captions.
// La clave se lee SOLO del secreto GEMINI_API_KEY de Supabase (Edge Functions → Secrets). Nunca va en el código ni en la app.
// Modelo económico por defecto: gemini-3.1-flash-lite (se puede cambiar con el secreto opcional GEMINI_MODEL, sin tocar código).
import { admin, env, Fail } from "./util.ts";

export const GEMINI_MODEL = () => env("GEMINI_MODEL") || "gemini-3.1-flash-lite";
const API = "https://generativelanguage.googleapis.com/v1beta/models";

export function needGemini() {
  if (!env("GEMINI_API_KEY"))
    throw new Fail("not_configured", "Falta configurar la IA: añade el secreto GEMINI_API_KEY en Supabase → Edge Functions → Secrets.", 500);
}

/* ---------- LÍMITES DE USO DE IA POR PLAN (supabase/11-ia-limites.sql) ----------
   Free / Prueba: 15 usos en total (máx. 3 al día) · Pro Mensual 100/mes (15 al día) · Trimestral 150/mes (20) · Anual 200/mes (25).
   Un "uso" = una generación (subtítulos o textos). Se reserva ANTES de llamar a Gemini y se devuelve si Gemini falla. */
export const AI_MAX_PROMPT = 500;               // máx. de caracteres de lo que escribe el usuario
export const AI_TOKENS_PER_NET = 500;          // textos: tope de salida por red (500 fijos cortarían el JSON cuando se piden varias redes)
export const AI_TOKENS_SUBS = 8192;            // subtítulos: necesitan más (un video de 1 min ya pasa de 500 tokens)
export type AiQuota = { scope: "month" | "total"; limit: number; remaining: number; day_limit: number; day_remaining: number; day: string; period_start: string | null };

export async function aiReserve(uid: string): Promise<AiQuota> {
  const { data, error } = await admin().rpc("ai_reserve", { p_uid: uid });
  if (error) {
    if (/ai_reserve|schema cache|does not exist/i.test(error.message || ""))
      throw new Fail("db_setup", "Falta ejecutar supabase/11-ia-limites.sql en Supabase (SQL Editor).", 500);
    throw new Fail("db_error", error.message || "No se pudo comprobar el límite de IA.", 500);
  }
  if (!data?.ok) {
    const r = String(data?.reason || "day");
    if (r === "day")
      throw new Fail("ai_limit_day", `Alcanzaste tu tope diario de IA (${data.day_limit} usos por día). Vuelve a intentarlo mañana.`, 429);
    if (r === "month") {
      const d = data.resets_at ? new Date(data.resets_at).toLocaleDateString("es", { day: "numeric", month: "long", timeZone: "America/Guayaquil" }) : "";
      throw new Fail("ai_limit_month", `Alcanzaste tu tope mensual de IA (${data.limit} usos al mes).${d ? ` Se renueva el ${d}.` : ""}`, 429);
    }
    throw new Fail("ai_limit_total", `Usaste tus ${data.limit} usos de IA del plan gratis (son en total, no se renuevan). Suscríbete a Pro para seguir usando la IA.`, 429);
  }
  return data as AiQuota;
}

/** Devuelve el uso reservado (la llamada a la IA falló). Nunca lanza error. */
export async function aiRefund(uid: string, q: AiQuota) {
  try { await admin().rpc("ai_refund", { p_uid: uid, p_day: q.day, p_period: q.period_start, p_scope: q.scope }); } catch { /* el saldo se corrige solo al siguiente día / periodo */ }
}

/** Saldo que se manda a la app tras un uso correcto. */
export const aiUsage = (q: AiQuota) => ({ scope: q.scope, limit: q.limit, remaining: q.remaining, day_limit: q.day_limit, day_remaining: q.day_remaining });

/** Bytes → base64 sin reventar la memoria con archivos grandes. */
export function toB64(u: Uint8Array) {
  let s = "";
  for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode(...u.subarray(i, i + 0x8000));
  return btoa(s);
}

/** Llama a Gemini pidiendo SOLO JSON válido que cumpla `schema`. Devuelve el JSON ya convertido. */
export async function gemini(parts: unknown[], schema: unknown, temperature = 0.4, maxOut = AI_TOKENS_SUBS): Promise<any> {
  needGemini();
  const model = GEMINI_MODEL();
  const ac = new AbortController();
  const tm = setTimeout(() => ac.abort(), 110_000);
  let r: Response, raw = "";
  try {
    r = await fetch(`${API}/${model}:generateContent`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-goog-api-key": env("GEMINI_API_KEY") },
      body: JSON.stringify({
        contents: [{ role: "user", parts }],
        generationConfig: { responseMimeType: "application/json", responseSchema: schema, temperature, maxOutputTokens: maxOut },
      }),
      signal: ac.signal,
    });
    raw = await r.text();
  } catch (e: any) {
    throw new Fail(
      "ai_unreachable",
      e?.name === "AbortError"
        ? "Gemini tardó demasiado en responder. Inténtalo otra vez (si persiste, usa un video más corto)."
        : `No se pudo contactar con Gemini: ${e?.message || e}`,
      504,
    );
  } finally {
    clearTimeout(tm);
  }

  let j: any = null;
  try { j = raw ? JSON.parse(raw) : null; } catch { /* respuesta no JSON */ }

  if (!r.ok) {
    const err = j?.error || {};
    const msg = String(err.message || raw.slice(0, 200) || r.status);
    if (r.status === 429 || err.status === "RESOURCE_EXHAUSTED")
      throw new Fail("rate_limit", "Se alcanzó el límite de uso de la IA (Gemini). Espera un minuto e inténtalo otra vez; si sigue igual, el cupo de hoy se agotó y se renueva mañana.", 429);
    if (r.status === 400 && /api key/i.test(msg))
      throw new Fail("not_configured", "La clave GEMINI_API_KEY de Supabase no es válida. Revísala en Edge Functions → Secrets.", 500);
    if (r.status === 400) throw new Fail("ai_rejected", `Gemini no aceptó la solicitud: ${msg}`, 502);
    if (r.status === 401 || r.status === 403)
      throw new Fail("ai_denied", `Gemini rechazó la clave o el permiso: ${msg}`, 502);
    if (r.status === 404)
      throw new Fail("ai_model", `El modelo «${model}» no existe o no está disponible para tu clave. Puedes cambiarlo con el secreto GEMINI_MODEL en Supabase.`, 502);
    throw new Fail("ai_busy", `Gemini no está disponible ahora (${r.status}). Inténtalo en unos minutos.`, 503);
  }

  const cand = j?.candidates?.[0];
  const text = (cand?.content?.parts || []).map((p: any) => p?.text || "").join("").trim();
  if (!text) {
    const why = j?.promptFeedback?.blockReason || cand?.finishReason;
    if (why && why !== "STOP")
      throw new Fail("ai_blocked", `Gemini no devolvió resultado (${why}). Prueba con otro contenido.`, 422);
    throw new Fail("ai_empty", "Gemini no devolvió ninguna respuesta. Inténtalo otra vez.", 502);
  }
  try {
    return JSON.parse(text.replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/, ""));
  } catch {
    throw new Fail("ai_bad_output", "Gemini devolvió una respuesta que no es JSON válido. Inténtalo otra vez.", 502);
  }
}
