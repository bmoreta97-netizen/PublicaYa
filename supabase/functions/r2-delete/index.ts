// Borra videos temporales de R2 y marca su fila en r2_temp_files como 'deleted'.
// La app la llama SOLO cuando todas las redes seleccionadas terminaron bien o el usuario canceló/descartó
// (no al primer error parcial: si una red falla, el archivo se conserva para poder reintentar).
//   { keys: ["<user_id>/…mp4", …] }  (máx. 10)  → { ok, deleted:[…], failed:[…] }
import { admin, cors, fail, Fail, json, userFrom } from "../_shared/util.ts";
import { deleteObject, ownsKey, r2Client } from "../_shared/r2.ts";

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  try {
    const user = await userFrom(req);
    if (!user) throw new Fail("no_session", "Inicia sesión en PublicaYa e inténtalo de nuevo.", 401);
    const b = await req.json().catch(() => ({}));
    const keys: string[] = (Array.isArray(b.keys) ? b.keys : b.key ? [b.key] : []).map(String).slice(0, 10);
    if (!keys.length) throw new Fail("bad_request", "Faltan los archivos a borrar.", 400);
    if (!keys.every((k) => ownsKey(user.id, k))) throw new Fail("forbidden", "Ese archivo no es tuyo.", 403);
    const c = r2Client(), sb = admin(), deleted: string[] = [], failed: string[] = [];
    for (const k of keys) {
      // Solo se marca 'deleted' si R2 confirmó el borrado; si falla se deja activo (cuenta para el tope) y vence solo a las 24 h.
      if (await deleteObject(c, k).catch(() => false)) {
        await sb.from("r2_temp_files").update({ status: "deleted" }).eq("object_key", k);
        deleted.push(k);
      } else failed.push(k);
    }
    return json({ ok: true, deleted, failed });
  } catch (e) { return fail(e); }
});
