// Elimina la cuenta del usuario de verdad (requisito de Google Play): archivos en Cloudflare R2 y Supabase Storage,
// datos en todas las tablas con user_id (SQL delete_user_data, ver supabase/09-eliminar-cuenta.sql) y, al final, el usuario de Auth.
// La llama la app con la sesión del usuario: { confirm: true }. Solo puede borrar SU PROPIA cuenta.
// No usa secretos nuevos: solo los que ya existen (R2_* y la clave de servicio que Supabase inyecta).
import { admin, cors, fail, Fail, json, userFrom } from "../_shared/util.ts";
import { deleteObject, r2Client } from "../_shared/r2.ts";

/** Borra de R2 todo lo que empiece con "<uid>/". Devuelve cuántos objetos se borraron. */
async function wipeR2(uid: string): Promise<number> {
  const c = r2Client();
  let n = 0, token = "";
  for (let page = 0; page < 30; page++) {
    const u = new URL(c.base);
    u.searchParams.set("list-type", "2");
    u.searchParams.set("prefix", uid + "/");
    u.searchParams.set("max-keys", "1000");
    if (token) u.searchParams.set("continuation-token", token);
    const r = await c.aws.fetch(u.toString(), { method: "GET" });
    if (!r.ok) throw new Error(`R2 respondió ${r.status} al listar los archivos`);
    const xml = await r.text();
    const keys = [...xml.matchAll(/<Key>([^<]+)<\/Key>/g)].map((m) => m[1].replace(/&amp;/g, "&"));
    for (const k of keys) {
      if (!k.startsWith(uid + "/") || k.includes("..")) continue; // nunca fuera de la carpeta del usuario
      if (await deleteObject(c, k).catch(() => false)) n++;
    }
    const next = xml.match(/<NextContinuationToken>([^<]+)<\/NextContinuationToken>/);
    if (!next || !/<IsTruncated>true<\/IsTruncated>/.test(xml)) break;
    token = next[1];
  }
  return n;
}

/** Archivos del usuario en el bucket «media» de Supabase Storage (carpeta <uid>/…, con subcarpetas). */
async function listMedia(sb: any, prefix: string, depth = 0): Promise<string[]> {
  const out: string[] = [];
  for (let offset = 0; ; offset += 1000) {
    const { data, error } = await sb.storage.from("media").list(prefix, { limit: 1000, offset });
    if (error || !data?.length) break;
    for (const it of data) {
      const p = `${prefix}/${it.name}`;
      if (it.id === null) { if (depth < 4) out.push(...await listMedia(sb, p, depth + 1)); } else out.push(p);
    }
    if (data.length < 1000) break;
  }
  return out;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  try {
    if (req.method !== "POST") throw new Fail("bad_request", "Usa POST.", 405);
    const user = await userFrom(req);
    if (!user) throw new Fail("no_session", "Inicia sesión e inténtalo de nuevo.", 401);
    const b = await req.json().catch(() => ({}));
    if (b.confirm !== true) throw new Fail("bad_request", "Falta la confirmación.", 400);
    const uid = user.id, sb = admin(), warn: string[] = [];

    // 1) Archivos en Cloudflare R2 (si R2 no está configurado, no hay nada que borrar)
    let r2 = 0;
    try { r2 = await wipeR2(uid); }
    catch (e) { if ((e as any)?.code !== "not_configured") warn.push("R2: " + ((e as Error).message || "error")); }

    // 2) Archivos en Supabase Storage (versiones anteriores de la app subían ahí)
    try {
      const files = await listMedia(sb, uid);
      for (let i = 0; i < files.length; i += 100) await sb.storage.from("media").remove(files.slice(i, i + 100));
    } catch (e) { warn.push("Storage: " + ((e as Error).message || "error")); }

    // 3) Datos en todas las tablas con user_id
    const { error: dErr } = await sb.rpc("delete_user_data", { p_uid: uid });
    if (dErr) throw new Fail("db_error", "No se pudieron borrar tus datos: " + dErr.message + " (¿ejecutaste supabase/09-eliminar-cuenta.sql?)", 500);

    // 4) El usuario de Auth (al final: si algo anterior falló, la cuenta sigue existiendo y puede reintentar)
    const { error: aErr } = await sb.auth.admin.deleteUser(uid);
    if (aErr) throw new Fail("auth_error", "No se pudo eliminar el acceso: " + aErr.message, 500);

    return json({ ok: true, r2_deleted: r2, warnings: warn });
  } catch (e) { return fail(e); }
});
