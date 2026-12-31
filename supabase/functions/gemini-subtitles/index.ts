// Subtítulos automáticos con Google Gemini (gemini-3.1-flash-lite): transcribe y, si hace falta, TRADUCE al idioma elegido.
// Recibe el audio (o el video corto) y el idioma de destino, y devuelve los segmentos: [{ "start": 0.0, "end": 2.4, "text": "..." }]
//
// Entrada (JSON):
//   { audio_b64, mime, lang?, duration? }   → el audio/video va dentro de la petición (lo usa la app: WAV 16 kHz mono)
//   { url, lang?, duration? }               → URL firmada de Supabase Storage de ESTE proyecto (otras direcciones se rechazan)
//   lang = idioma de DESTINO de los subtítulos (es, en, pt, fr, it, de) o "auto" (mismo idioma que se habla, sin traducir)
// Salida OK:    { ok:true, subtitles:[{start,end,text}], detected_language, target, translated, model }
// Salida error: { ok:false, code, message }  con códigos claros:
//   no_speech / audio_unclear (audio), too_big (tamaño), rate_limit (cuota 429), ai_unreachable (tiempo/red con Gemini),
//   ai_busy / ai_denied / ai_model / not_configured (Gemini o secretos), no_session (sesión), bad_request (datos).
import { cors, fail, Fail, json, env, userFrom } from "../_shared/util.ts";
import { aiRefund, aiReserve, aiUsage, AI_TOKENS_SUBS, gemini, GEMINI_MODEL, needGemini, toB64 } from "../_shared/gemini.ts";

const MAX_B64 = 19_000_000;          // el límite de Gemini para datos "inline" es ~20 MB por petición
const MAX_URL_BYTES = 14 * 1024 * 1024;
const MIME = /^(audio|video)\/[a-z0-9.+-]+$/i;
const LANGS: Record<string, string> = {
  es: "español", en: "inglés", pt: "portugués", fr: "francés", it: "italiano", de: "alemán", auto: "",
};

const SCHEMA = {
  type: "OBJECT",
  properties: {
    speech: { type: "STRING", enum: ["clear", "unclear", "none"] },   // clear = se entiende · unclear = muy débil/ininteligible · none = sin voz
    detected_language: { type: "STRING" },                            // código del idioma HABLADO (es, en, pt…)
    subtitles: {
      type: "ARRAY",
      items: {
        type: "OBJECT",
        properties: { start: { type: "NUMBER" }, end: { type: "NUMBER" }, text: { type: "STRING" } },
        required: ["start", "end", "text"],
      },
    },
  },
  required: ["speech", "detected_language", "subtitles"],
};

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  try {
    if (req.method !== "POST") throw new Fail("bad_request", "Usa POST.", 405);
    needGemini();
    const user = await userFrom(req);
    if (!user) throw new Fail("no_session", "Tu sesión venció. Cierra sesión, entra otra vez e inténtalo de nuevo.", 401);

    const b = await req.json().catch(() => ({}));
    const lang = String(b.lang || "es").toLowerCase().slice(0, 5);
    const langName = LANGS[lang] ?? "";
    const duration = Number(b.duration) > 0 ? Number(b.duration) : 0;

    let data = "", mime = String(b.mime || "");
    if (typeof b.audio_b64 === "string" && b.audio_b64) {
      data = b.audio_b64;
      if (data.length > MAX_B64) throw new Fail("too_big", "El archivo es demasiado grande para transcribirlo. Usa un video más corto.", 413);
    } else if (typeof b.url === "string" && b.url) {
      let u: URL;
      try { u = new URL(b.url); } catch { throw new Fail("bad_request", "La dirección del archivo no es válida.", 400); }
      if (u.origin !== new URL(env("SUPABASE_URL")).origin) throw new Fail("bad_request", "Solo se aceptan archivos de Supabase Storage de este proyecto.", 400);
      const fr = await fetch(u);
      if (!fr.ok) throw new Fail("file_missing", `No se pudo leer el archivo de Storage (HTTP ${fr.status}).`, 400);
      const len = Number(fr.headers.get("content-length") || 0);
      if (len > MAX_URL_BYTES) throw new Fail("too_big", "El archivo es demasiado grande para transcribirlo. Usa un video más corto.", 413);
      const bytes = new Uint8Array(await fr.arrayBuffer());
      if (bytes.length > MAX_URL_BYTES) throw new Fail("too_big", "El archivo es demasiado grande para transcribirlo. Usa un video más corto.", 413);
      data = toB64(bytes);
      mime = mime || fr.headers.get("content-type") || "";
    } else {
      throw new Fail("bad_request", "Falta el audio o el video (audio_b64 o url).", 400);
    }
    if (!MIME.test(mime)) throw new Fail("bad_request", `Tipo de archivo no válido (${mime || "vacío"}): se espera audio/* o video/*.`, 400);

    const kind = mime.startsWith("video") ? "video" : "audio";
    const prompt =
      `Eres un transcriptor y traductor profesional de subtítulos. Escucha este ${kind} y devuelve subtítulos sincronizados.\n\n` +
      `IDIOMA DE DESTINO: ${langName ? langName : "el mismo idioma que se habla (no traduzcas)"}.\n` +
      (langName
        ? `- Si el idioma hablado es DISTINTO de ${langName}, TRADUCE cada segmento a ${langName}. Está PROHIBIDO devolver el texto en el idioma original.\n` +
          `- Si el idioma hablado ya es ${langName}, transcribe tal cual se dice.\n`
        : `- Escribe los subtítulos en el mismo idioma que se habla.\n`) +
      `\nFIDELIDAD (muy importante):\n` +
      `- Conserva el sentido y el vocabulario originales. NO parafrasees, NO resumas, NO sustituyas palabras por sinónimos ni uses giros libres.\n` +
      `- Traduce palabra por palabra cuando sea natural; solo adapta un modismo si una traducción literal sería incomprensible.\n` +
      `- Mantén nombres propios, marcas, cifras y fechas. No añadas nada que no se diga.\n\n` +
      `SEGMENTACIÓN:\n` +
      `- Frases cortas y limpias: cada segmento dura entre 1 y 4 segundos, tiene como máximo ~70 caracteres (2 líneas) y no se solapa con el siguiente.\n` +
      `- "start" y "end" son segundos (con un decimal) desde el inicio del archivo; "end" > "start"; en orden creciente.\n` +
      `- Ortografía y puntuación correctas, sin comillas ni etiquetas como [música].\n` +
      (duration ? `- El archivo dura ${duration.toFixed(1)} s: ningún tiempo puede pasar de ahí.\n` : "") +
      `\nCALIDAD DEL AUDIO:\n` +
      `- "speech": "clear" si se entiende; "unclear" si la voz es muy débil, hay demasiado ruido o es ininteligible y NO puedes transcribir con fiabilidad; "none" si no hay voz (solo música o silencio).\n` +
      `- En "unclear" y "none" devuelve "subtitles": []. NUNCA inventes ni adivines texto.\n` +
      `- "detected_language": código de 2 letras del idioma HABLADO (es, en, pt, fr, it, de…).\n\n` +
      `Responde ÚNICAMENTE con JSON: {"speech":"clear","detected_language":"en","subtitles":[{"start":0.0,"end":2.4,"text":"..."}]}`;

    // Límite por plan: se reserva 1 uso ANTES de llamar a Gemini (429 si superó el tope) y se devuelve si Gemini falla.
    const quota = await aiReserve(user.id);
    let out: any;
    try { out = await gemini([{ inlineData: { mimeType: mime, data } }, { text: prompt }], SCHEMA, 0, AI_TOKENS_SUBS); }
    catch (e) { await aiRefund(user.id, quota); throw e; }
    const res: any = Array.isArray(out) ? { speech: "clear", detected_language: "", subtitles: out } : (out || {});
    const speech = String(res.speech || "clear");
    if (speech === "none") throw new Fail("no_speech", "No se detectó voz en el video (solo música o silencio).", 422);
    if (speech === "unclear") throw new Fail("audio_unclear", "El audio es muy débil o ininteligible: no se puede transcribir con fiabilidad. Prueba con un video con la voz más clara.", 422);

    const max = duration || Infinity;
    const subs = (Array.isArray(res.subtitles) ? res.subtitles : [])
      .map((x: any) => ({ start: Number(x?.start), end: Number(x?.end), text: String(x?.text ?? "").replace(/\s+/g, " ").trim() }))
      .filter((x: any) => x.text && isFinite(x.start) && isFinite(x.end) && x.start >= 0 && x.start < max)
      .sort((a: any, c: any) => a.start - c.start)
      .slice(0, 500)
      .map((x: any, i: number, a: any[]) => {
        const nextStart = i + 1 < a.length ? a[i + 1].start : Infinity;
        let end = Math.min(x.end > x.start ? x.end : x.start + 2, nextStart, max);
        if (end <= x.start) end = Math.min(x.start + 1, max);
        return { start: Math.round(x.start * 10) / 10, end: Math.round(end * 10) / 10, text: x.text };
      });
    if (!subs.length) throw new Fail("no_speech", "No se obtuvo ningún subtítulo: no se detectó voz clara en el video.", 422);

    const det = String(res.detected_language || "").toLowerCase().slice(0, 2);
    return json({
      ok: true, subtitles: subs, detected_language: det, target: lang,
      translated: !!(langName && det && det !== lang.slice(0, 2)), model: GEMINI_MODEL(), usage: aiUsage(quota),
    });
  } catch (e) {
    return fail(e);
  }
});
