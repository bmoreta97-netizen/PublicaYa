// Paso 2: TikTok devuelve aquí al usuario con un "code". Se cambia por tokens (con el secreto del servidor),
// se guardan CIFRADOS y se vuelve a la app (publicaya://auth). Función pública (la abre el navegador): se despliega con --no-verify-jwt.
import { admin, env, Fail, readState, seal, startTrialOnce } from "../_shared/util.ts";
import { needTikTok, TT_API, TT_REDIRECT, ttCheck } from "../_shared/tiktok.ts";

const back = (ret: string, q: Record<string, string>) =>
  new Response(null, { status: 302, headers: { Location: ret + (ret.includes("?") ? "&" : "?") + new URLSearchParams(q) } });

Deno.serve(async (req) => {
  const u = new URL(req.url);
  const st = await readState(u.searchParams.get("state") || "").catch(() => null);
  const ret = st?.ret || "publicaya://auth";
  const err = (code: string) => back(ret, { tt: "err", code });
  if (!st) return err("bad_state");
  const g = u.searchParams.get("error");
  if (g) return err(g === "access_denied" ? "denied" : "tiktok_" + g);
  const code = u.searchParams.get("code");
  if (!code) return err("bad_state");
  try {
    needTikTok();
    // 1) code → tokens
    const tr = await fetch(`${TT_API}/v2/oauth/token/`, {
      method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded", "Cache-Control": "no-cache" },
      body: new URLSearchParams({ client_key: env("TIKTOK_CLIENT_KEY"), client_secret: env("TIKTOK_CLIENT_SECRET"), code, grant_type: "authorization_code", redirect_uri: TT_REDIRECT() }),
    });
    const tk = await tr.json().catch(() => ({}));
    if (!tr.ok || tk.error || !tk.access_token) throw new Fail("tiktok_" + (tk.error || "token"), tk.error_description || "TikTok rechazó el código.");
    const scopes = String(tk.scope || "").split(",").map((s: string) => s.trim()).filter(Boolean);
    if (!scopes.includes("video.publish") && !scopes.includes("video.upload")) throw new Fail("scope_missing", "Falta el permiso de publicar videos.");

    // 2) datos de la cuenta: open_id, display_name, avatar_url
    const ur = await fetch(`${TT_API}/v2/user/info/?fields=open_id,union_id,avatar_url,display_name`, { headers: { Authorization: `Bearer ${tk.access_token}` } });
    const info = ttCheck(await ur.json().catch(() => ({})), ur.status).user || {};
    const openId = String(info.open_id || tk.open_id || "");
    if (!openId) throw new Fail("tiktok_error", "TikTok no devolvió la identidad de la cuenta.");
    let handle = String(info.display_name || "").trim().slice(0, 80) || "tiktok_" + openId.slice(0, 6);
    const avatar = info.avatar_url ? String(info.avatar_url) : null;

    // 3) guardar la cuenta en social_accounts (platform = 'tiktok')
    const sb = admin();
    const { data: ws } = await sb.from("workspaces").select("id").eq("user_id", st.uid).order("created_at").limit(1).maybeSingle();
    if (!ws) throw new Fail("db_setup", "El usuario no tiene workspace.");
    let { data: acc } = await sb.from("social_accounts").select("id").eq("user_id", st.uid).eq("platform", "tiktok").eq("external_id", openId).maybeSingle();
    if (!acc) {
      // dos cuentas con el mismo nombre en un workspace chocan: se distingue con el final del open_id
      const dup = await sb.from("social_accounts").select("id").eq("workspace_id", ws.id).eq("platform", "tiktok").eq("handle", handle).maybeSingle();
      if (dup.data) handle = `${handle} (${openId.slice(-4)})`.slice(0, 80);
      const row: Record<string, unknown> = { user_id: st.uid, workspace_id: ws.id, platform: "tiktok", handle, external_id: openId, app_ws: st.aws };
      let ins = await sb.from("social_accounts").insert({ ...row, avatar_url: avatar }).select("id").single();
      if (ins.error && /avatar_url/.test(ins.error.message || "")) ins = await sb.from("social_accounts").insert(row).select("id").single(); // aún sin supabase/05-tiktok.sql
      if (ins.error) {
        const m = ins.error.message || "";
        if (/account_in_use/.test(m)) throw new Fail("account_in_use", "Esa cuenta de TikTok ya está vinculada a otro usuario de PublicaYa.");
        if (/plan_limit_accounts/.test(m)) throw new Fail("plan_limit", "El plan Free permite 1 cuenta por red.");
        if (/app_ws/.test(m)) throw new Fail("db_setup", "Falta ejecutar supabase/03-youtube.sql.");
        throw new Fail("db_error", m);
      }
      acc = ins.data;
    } else {
      const upd = await sb.from("social_accounts").update({ handle, app_ws: st.aws, avatar_url: avatar }).eq("id", acc.id);
      if (upd.error && /avatar_url/.test(upd.error.message || "")) await sb.from("social_accounts").update({ handle, app_ws: st.aws }).eq("id", acc.id);
    }

    // 4) tokens cifrados (AES-GCM con PY_SECRET_KEY)
    const { data: old } = await sb.from("social_tokens").select("refresh_token_enc").eq("account_id", acc!.id).maybeSingle();
    const up = await sb.from("social_tokens").upsert({
      account_id: acc!.id,
      access_token_enc: await seal(tk.access_token),
      refresh_token_enc: tk.refresh_token ? await seal(tk.refresh_token) : old?.refresh_token_enc ?? null,
      expires_at: new Date(Date.now() + (Number(tk.expires_in) || 86400) * 1000).toISOString(),
      scopes, updated_at: new Date().toISOString(),
    }, { onConflict: "account_id" });
    if (up.error) throw new Fail("db_error", up.error.message);
    await startTrialOnce(sb, st.uid); // prueba gratis de 7 días la primera vez que se vincula una cuenta
    return back(ret, { tt: "ok", handle, acct: acc!.id });
  } catch (e: any) {
    console.error("tiktok-callback:", e?.message || e);
    return err(typeof e?.code === "string" ? e.code : "error");
  }
});
