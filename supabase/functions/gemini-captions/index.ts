// Descripciones y hashtags con Google Gemini (gemini-3.1-flash-lite), adaptados a cada red, en UNA sola llamada.
// Entrada (JSON): { topic?, transcript?, nets:["tiktok","youtube","instagram","facebook","x"], lang? }
//   - Si ya hay transcripción (los subtítulos), se manda ella y NO el video: así se gastan muy pocos tokens.
// Salida: { ok:true, captions:{ <red>:{ title, desc, tags } }, model }   (tags = "#uno #dos #tres")
import { cors, fail, Fail, json, userFrom } from "../_shared/util.ts";
import { AI_MAX_PROMPT, AI_TOKENS_PER_NET, aiRefund, aiReserve, aiUsage, gemini, GEMINI_MODEL, needGemini } from "../_shared/gemini.ts";

const NETS = ["tiktok", "youtube", "instagram", "facebook", "x"] as const;
type Net = typeof NETS[number];
const LANGS: Record<string, string> = { es: "español", en: "inglés", pt: "portugués", fr: "francés", it: "italiano", de: "alemán" };

// Reglas por red (el modelo las recibe en el prompt; abajo se vuelven a imponer por código).
const RULES: Record<Net, string> = {
  tiktok: `title = gancho corto (máx. 60 caracteres). desc = el gancho + emojis, máx. 150 caracteres. tags = 4 a 6 hashtags.`,
  youtube: `title = título SEO de menos de 100 caracteres, con la palabra clave al inicio. desc = descripción breve de 1 a 3 líneas. tags = 3 a 5 hashtags e incluye siempre #Shorts.`,
  instagram: `title = titular corto (máx. 60 caracteres). desc = texto atractivo con un llamado a la acción (guardar, comentar o compartir) y algunos emojis. tags = 5 a 10 hashtags.`,
  facebook: `title = titular corto y claro (máx. 70 caracteres). desc = texto cercano y claro, 1 a 3 frases. tags = 2 a 3 hashtags.`,
  x: `title = "" (vacío). desc = texto corto y directo, máx. 230 caracteres. tags = 1 a 2 hashtags.`,
};
const TAG_MAX: Record<Net, number> = { tiktok: 6, youtube: 5, instagram: 10, facebook: 3, x: 2 };

const clip = (s: string, n: number) => {
  s = s.trim();
  if (s.length <= n) return s;
  const c = s.slice(0, n - 1), i = c.lastIndexOf(" ");
  return (i > n * 0.6 ? c.slice(0, i) : c).replace(/[\s,;:.\-–]+$/, "") + "…";
};
const cleanTags = (v: unknown, net: Net) => {
  const raw = Array.isArray(v) ? v : String(v ?? "").split(/\s+/);
  const seen = new Set<string>(), out: string[] = [];
  for (const t of raw) {
    const w = "#" + String(t).replace(/^#+/, "").replace(/[^\p{L}\p{N}_]/gu, "");
    if (w.length < 2 || seen.has(w.toLowerCase())) continue;
    seen.add(w.toLowerCase()); out.push(w);
  }
  if (net === "youtube" && !seen.has("#shorts")) out.unshift("#Shorts");
  return out.slice(0, TAG_MAX[net]);
};

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  try {
    if (req.method !== "POST") throw new Fail("bad_request", "Usa POST.", 405);
    needGemini();
    const user = await userFrom(req);
    if (!user) throw new Fail("no_session", "Tu sesión venció. Cierra sesión, entra otra vez e inténtalo de nuevo.", 401);

    const b = await req.json().catch(() => ({}));
    const nets = [...new Set((Array.isArray(b.nets) ? b.nets : []).map((n: unknown) => String(n).toLowerCase()))]
      .filter((n): n is Net => (NETS as readonly string[]).includes(n));
    if (!nets.length) throw new Fail("bad_request", "Elige al menos una red (tiktok, youtube, instagram, facebook o x).", 400);
    const topic = String(b.topic ?? "").trim().slice(0, AI_MAX_PROMPT);   // máx. 500 caracteres escritos por el usuario
    const transcript = String(b.transcript ?? "").trim().slice(0, 6000);
    if (!topic && !transcript) throw new Fail("bad_request", "Escribe de qué trata el video o genera primero los subtítulos.", 400);
    const lang = LANGS[String(b.lang || "es").toLowerCase().slice(0, 2)] || "español";

    // Un solo objeto con una entrada por red → una sola llamada, sin repetir el contexto por cada red.
    const net = { type: "OBJECT", properties: { title: { type: "STRING" }, desc: { type: "STRING" }, tags: { type: "ARRAY", items: { type: "STRING" } } }, required: ["title", "desc", "tags"] };
    const schema = { type: "OBJECT", properties: Object.fromEntries(nets.map((n) => [n, net])), required: nets };

    const prompt =
      `Eres community manager. Escribe publicaciones para redes sociales en ${lang}, listas para copiar y pegar.\n` +
      (topic ? `TEMA DEL VIDEO: ${topic}\n` : "") +
      (transcript ? `LO QUE SE DICE EN EL VIDEO (transcripción):\n${transcript}\n` : "") +
      `\nDevuelve SOLO un JSON con una clave por red y, en cada una, {"title","desc","tags"} (tags = arreglo de hashtags con #). Reglas por red:\n` +
      nets.map((n) => `- ${n}: ${RULES[n]}`).join("\n") +
      `\nCada red debe sonar distinta y natural, sin repetir el mismo texto. No inventes datos que no estén en el tema o la transcripción.`;

    // Límite por plan: se reserva 1 uso ANTES de llamar a Gemini (429 si superó el tope) y se devuelve si Gemini falla.
    const quota = await aiReserve(user.id);
    let out: any;
    try { out = await gemini([{ text: prompt }], schema, 0.8, Math.min(AI_TOKENS_PER_NET * nets.length, 2500)); }
    catch (e) { await aiRefund(user.id, quota); throw e; }

    const captions: Record<string, { title: string; desc: string; tags: string }> = {};
    for (const n of nets) {
      const o = out?.[n] || {};
      const tags = cleanTags(o.tags, n);
      let title = String(o.title ?? "").trim(), desc = String(o.desc ?? "").trim();
      if (n === "youtube") title = clip(title, 99);
      else if (n === "x") { title = ""; desc = clip(desc, Math.max(40, 280 - (tags.join(" ").length + 1))); }
      else title = clip(title, 100);
      let t = tags.join(" ");
      // X: si el texto termina en un hashtag, se deja un espacio al final para que X cierre el menú de autocompletado.
      if (n === "x") {
        if (t) t += " ";
        else if (/#[\p{L}\p{N}_]+$/u.test(desc)) desc += " ";
      }
      captions[n] = { title, desc, tags: t };
    }
    return json({ ok: true, captions, model: GEMINI_MODEL(), usage: aiUsage(quota) });
  } catch (e) {
    return fail(e);
  }
});
