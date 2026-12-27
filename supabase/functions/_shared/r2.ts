// Cloudflare R2 (API compatible con S3). Los secretos se leen SOLO de Supabase → Edge Functions → Secrets:
// R2_ACCOUNT_ID, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY, R2_BUCKET_NAME. Nunca van en el código ni en la app.
import { AwsClient } from "npm:aws4fetch@1.0.20";
import { Fail } from "./util.ts";

/** Tope duro del almacenamiento temporal: 8 GB (deja 2 GB de colchón bajo los 10 GB gratis de R2). */
export const MAX_R2_BYTES = 8 * 1024 * 1024 * 1024;
/** Máximo por video: 150 MB. */
export const MAX_SINGLE_FILE_BYTES = 150 * 1024 * 1024;

export function r2Client() {
  const acc = Deno.env.get("R2_ACCOUNT_ID") || "", ak = Deno.env.get("R2_ACCESS_KEY_ID") || "",
    sk = Deno.env.get("R2_SECRET_ACCESS_KEY") || "", bucket = Deno.env.get("R2_BUCKET_NAME") || "";
  const miss = [["R2_ACCOUNT_ID", acc], ["R2_ACCESS_KEY_ID", ak], ["R2_SECRET_ACCESS_KEY", sk], ["R2_BUCKET_NAME", bucket]].filter(([, v]) => !v).map(([n]) => n);
  if (miss.length) throw new Fail("not_configured", `Falta configurar Cloudflare R2 en Supabase. Secretos que faltan: ${miss.join(", ")}.`, 500);
  return {
    aws: new AwsClient({ accessKeyId: ak, secretAccessKey: sk, service: "s3", region: "auto" }),
    base: `https://${acc}.r2.cloudflarestorage.com/${bucket}`,
  };
}
export type R2 = ReturnType<typeof r2Client>;

/** Claves permitidas: <user_id>/<algo>.<ext> con caracteres seguros (sin "..", sin espacios). */
export const keyOf = (userId: string, ext: string) => `${userId}/${Date.now()}-${crypto.randomUUID().slice(0, 8)}.${ext}`;
export const ownsKey = (userId: string, key: string) => /^[\w\-./]+$/.test(key) && key.startsWith(userId + "/") && !key.includes("..");

/** URL firmada (SigV4 en la query) para SUBIR con PUT. Caduca en 15 min. */
export async function presignPut(c: R2, key: string, expires = 900): Promise<string> {
  const u = new URL(`${c.base}/${key}`);
  u.searchParams.set("X-Amz-Expires", String(expires));
  const r = await c.aws.sign(u.toString(), { method: "PUT", aws: { signQuery: true } });
  return r.url;
}
/** URL firmada para LEER (GET) el objeto desde fuera (Meta la descarga). Caduca en 1 h por defecto. */
export async function presignGet(c: R2, key: string, expires = 3600): Promise<string> {
  const u = new URL(`${c.base}/${key}`);
  u.searchParams.set("X-Amz-Expires", String(expires));
  return (await c.aws.sign(u.toString(), { method: "GET", aws: { signQuery: true } })).url;
}
/** Tamaño real del objeto (HEAD) o null si no existe. */
export async function headSize(c: R2, key: string): Promise<number | null> {
  const r = await c.aws.fetch(`${c.base}/${key}`, { method: "HEAD" });
  if (r.status === 404) return null;
  if (!r.ok) throw new Fail("r2_error", `R2 respondió ${r.status} al comprobar el archivo.`, 502);
  return Number(r.headers.get("content-length") || 0);
}
export const mimeOf = (key: string) => key.endsWith(".mov") ? "video/quicktime" : key.endsWith(".webm") ? "video/webm" : "video/mp4";
/** Lee el objeto en streaming (entero, o solo el rango de bytes [inicio, fin] ambos incluidos). */
export const getObject = (c: R2, key: string, range?: [number, number]) =>
  c.aws.fetch(`${c.base}/${key}`, range ? { headers: { Range: `bytes=${range[0]}-${range[1]}` } } : {});
/** Borra el objeto. true si ya no existe (borrado o no estaba). */
export async function deleteObject(c: R2, key: string): Promise<boolean> {
  const r = await c.aws.fetch(`${c.base}/${key}`, { method: "DELETE" });
  return r.ok || r.status === 404;
}
