// Pide permiso para subir un video temporal a Cloudflare R2 y devuelve una URL firmada de subida (PUT).
// Reglas duras: 150 MB por video y 8 GB en total (suma de filas pending/active no vencidas en r2_temp_files).
//   { action:"sign", size, type?, name? }  → { ok, key, url, content_type }   (413 si >150 MB · 429 STORAGE_FULL si no cabe)
//   { action:"confirm", key }              → comprueba con HEAD el tamaño REAL y deja la fila 'active' (24 h)
import { admin, cors, fail, Fail, json, userFrom } from "../_shared/util.ts";
import { deleteObject, headSize, keyOf, MAX_R2_BYTES, MAX_SINGLE_FILE_BYTES, ownsKey, presignPut, r2Client, type R2 } from "../_shared/r2.ts";

const FULL = { ok: false, code: "STORAGE_FULL", error: "STORAGE_FULL", message: "El almacenamiento temporal está lleno. Intenta en unos minutos." };
const EXT: Record<string, string> = { "video/mp4": "mp4", "video/quicktime": "mov", "video/webm": "webm" };

/** Limpieza oportunista: borra de R2 (y marca 'deleted') hasta 25 archivos vencidos. Así el conteo del tope es real. */
async function sweep(sb: any, c: R2) {
  try {
    const { data } = await sb.from("r2_temp_files").select("object_key").in("status", ["pending", "active"]).lte("expires_at", new Date().toISOString()).limit(25);
    for (const r of data || []) if (await deleteObject(c, r.object_key).catch(() => false)) await sb.from("r2_temp_files").update({ status: "deleted" }).eq("object_key", r.object_key);
  } catch { /* nunca bloquea la subida */ }
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  try {
    const user = await userFrom(req);
    if (!user) throw new Fail("no_session", "Inicia sesión en PublicaYa e inténtalo de nuevo.", 401);
    const b = await req.json().catch(() => ({}));
    const c = r2Client(), sb = admin();

    if (b.action === "confirm") {
      const key = String(b.key || "");
      if (!ownsKey(user.id, key)) throw new Fail("forbidden", "Ese archivo no es tuyo.", 403);
      const { data: row } = await sb.from("r2_temp_files").select("size_bytes,status").eq("object_key", key).maybeSingle();
      if (!row || row.status === "deleted") throw new Fail("file_missing", "La reserva de subida venció. Vuelve a intentarlo.", 404);
      const real = await headSize(c, key);
      if (real === null) throw new Fail("file_missing", "El video no llegó al almacenamiento. Vuelve a intentarlo.", 404);
      // Si el cliente declaró menos de lo que subió, se borra: el tope duro no se puede burlar.
      if (real > Number(row.size_bytes) || real > MAX_SINGLE_FILE_BYTES) {
        await deleteObject(c, key).catch(() => {});
        await sb.from("r2_temp_files").update({ status: "deleted" }).eq("object_key", key);
        return json({ ok: false, code: "too_big", error: "FILE_TOO_BIG", message: "El video pesa más de lo declarado o supera 150 MB." }, 413);
      }
      // keep_hours (solo videos programados): cuánto tiempo se conserva antes de que la limpieza lo borre (24 h por defecto, máx. 31 días).
      const keep = Math.min(744, Math.max(24, Math.floor(Number(b.keep_hours)) || 24));
      await sb.from("r2_temp_files").update({ status: "active", size_bytes: Math.max(1, real), expires_at: new Date(Date.now() + keep * 3600e3).toISOString() }).eq("object_key", key);
      return json({ ok: true, key, size: real });
    }

    const size = Math.floor(Number(b.size));
    if (!Number.isFinite(size) || size <= 0) throw new Fail("bad_request", "Falta el tamaño del video.", 400);
    if (size > MAX_SINGLE_FILE_BYTES) {
      return json({ ok: false, code: "too_big", error: "FILE_TOO_BIG", message: "El video pesa más de 150 MB. Comprímelo o usa uno más corto." }, 413);
    }
    await sweep(sb, c);
    const type = String(b.type || "video/mp4"), ext = EXT[type] || "mp4", key = keyOf(user.id, ext);
    // Suma + inserción 'pending' en una sola transacción (función SQL con candado): sin carreras entre subidas simultáneas.
    const { data, error } = await sb.rpc("r2_reserve", { p_key: key, p_size: size, p_max: MAX_R2_BYTES });
    if (error) throw new Fail("db_setup", "Falta preparar la base de datos: ejecuta supabase/06-r2.sql en Supabase.", 500);
    if (!data?.ok) return json(FULL, 429);
    return json({ ok: true, key, url: await presignPut(c, key, 900), content_type: EXT[type] ? type : "video/mp4" });
  } catch (e) { return fail(e); }
});
