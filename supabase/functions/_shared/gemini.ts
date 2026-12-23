// Llamada común a la API de Google Gemini para las funciones gemini-subtitles y gemini-captions.
// La clave se lee SOLO del secreto GEMINI_API_KEY de Supabase (Edge Functions → Secrets). Nunca va en el código ni en la app.
// Modelo económico por defecto: gemini-3.1-flash-lite (se puede cambiar con el secreto opcional GEMINI_MODEL, sin tocar código).
import { env, Fail } from "./util.ts";

export const GEMINI_MODEL = () => env("GEMINI_MODEL") || "gemini-3.1-flash-lite";
const API = "https://generativelanguage.googleapis.com/v1beta/models";

export function needGemini() {
  if (!env("GEMINI_API_KEY"))
    throw new Fail("not_configured", "Falta configurar la IA: añade el secreto GEMINI_API_KEY en Supabase → Edge Functions → Secrets.", 500);
}

/** Bytes → base64 sin reventar la memoria con archivos grandes. */
export function toB64(u: Uint8Array) {
  let s = "";
  for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode(...u.subarray(i, i + 0x8000));
  return btoa(s);
}

/** Llama a Gemini pidiendo SOLO JSON válido que cumpla `schema`. Devuelve el JSON ya convertido. */
export async function gemini(parts: unknown[], schema: unknown, temperature = 0.4): Promise<any> {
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
        generationConfig: { responseMimeType: "application/json", responseSchema: schema, temperature },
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
