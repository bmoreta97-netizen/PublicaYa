// Subtítulos automáticos con Google Gemini (gemini-3.1-flash-lite).
// Recibe el audio (o el video corto) y el idioma, y devuelve SOLO: [{ "start": 0.0, "end": 2.4, "text": "..." }]
//
// Entrada (JSON):
//   { audio_b64, mime, lang?, duration? }   → el audio/video va dentro de la petición (lo usa la app: WAV 16 kHz mono)
//   { url, lang?, duration? }               → URL firmada de Supabase Storage de ESTE proyecto (otras direcciones se rechazan)
// Salida: { ok:true, subtitles:[{start,end,text}], model }
import { cors, fail, Fail, json, env, userFrom } from "../_shared/util.ts";
import { gemini, GEMINI_MODEL, needGemini, toB64 } from "../_shared/gemini.ts";

const MAX_B64 = 19_000_000;          // el límite de Gemini para datos "inline" es ~20 MB por petición
const MAX_URL_BYTES = 14 * 1024 * 1024;
const MIME = /^(audio|video)\/[a-z0-9.+-]+$/i;
const LANGS: Record<string, string> = {
  es: "español", en: "inglés", pt: "portugués", fr: "francés", it: "italiano", de: "alemán", auto: "",
};

const SCHEMA = {
  type: "ARRAY",
  items: {
    type: "OBJECT",
    properties: { start: { type: "NUMBER" }, end: { type: "NUMBER" }, text: { type: "STRING" } },
    required: ["start", "end", "text"],
  },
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
    if (!MIME.test(mime)) throw new Fail("bad_request", "Tipo de archivo no válido (se espera audio/* o video/*).", 400);

    const prompt =
      `Transcribe lo que se dice en este ${mime.startsWith("video") ? "video" : "audio"} y devuélvelo como subtítulos sincronizados.\n` +
      `Reglas:\n` +
      `- Responde ÚNICAMENTE con un arreglo JSON: [{"start":0.0,"end":2.4,"text":"..."}]. Nada más.\n` +
      `- "start" y "end" son segundos (con un decimal) desde el inicio del archivo. Cada fragmento dura entre 1 y 4 segundos y no se solapa con el siguiente.\n` +
      `- "text": una frase corta (máximo ~60 caracteres), con ortografía y puntuación correctas. No inventes nada: transcribe solo lo que se oye.\n` +
      (langName ? `- El idioma hablado es ${langName}; escribe los subtítulos en ${langName}.\n` : `- Detecta el idioma hablado y escribe los subtítulos en ese mismo idioma.\n`) +
      (duration ? `- El archivo dura ${duration.toFixed(1)} s: ningún tiempo puede pasar de ahí.\n` : "") +
      `- Si no hay voz (solo música o silencio), devuelve [].`;

    const out = await gemini([{ inlineData: { mimeType: mime, data } }, { text: prompt }], SCHEMA, 0.1);

    const max = duration || Infinity;
    const subs = (Array.isArray(out) ? out : [])
      .map((x: any) => ({ start: Number(x?.start), end: Number(x?.end), text: String(x?.text ?? "").replace(/\s+/g, " ").trim() }))
      .filter((x) => x.text && isFinite(x.start) && isFinite(x.end) && x.start >= 0 && x.start < max)
      .sort((a, c) => a.start - c.start)
      .slice(0, 500)
      .map((x, i, a) => {
        const nextStart = i + 1 < a.length ? a[i + 1].start : Infinity;
        let end = Math.min(x.end > x.start ? x.end : x.start + 2, nextStart, max);
        if (end <= x.start) end = Math.min(x.start + 1, max);
        return { start: Math.round(x.start * 10) / 10, end: Math.round(end * 10) / 10, text: x.text };
      });

    return json({ ok: true, subtitles: subs, model: GEMINI_MODEL() });
  } catch (e) {
    return fail(e);
  }
});
