// Paso 2: Google devuelve aquí al usuario con un "code". Se cambia por tokens (con el secreto del servidor),
// se guardan CIFRADOS y se vuelve a la app. Esta función es pública (la abre el navegador): se despliega con --no-verify-jwt.
import { admin, env, Fail, needSecrets, readState, REDIRECT_URI, seal } from "../_shared/util.ts";

const back = (ret: string, q: Record<string, string>) =>
  new Response(null, { status: 302, headers: { Location: ret + (ret.includes("?") ? "&" : "?") + new URLSearchParams(q) } });

Deno.serve(async (req) => {
  const u = new URL(req.url);
  const st = await readState(u.searchParams.get("state") || "").catch(() => null);
  const ret = st?.ret || "publicaya://auth";
  const err = (code: string) => back(ret, { yt: "err", code });
  if (!st) return err("bad_state");
  const g = u.searchParams.get("error");
  if (g) return err(g === "access_denied" ? "denied" : "google_" + g);
  const code = u.searchParams.get("code");
  if (!code) return err("bad_state");
  try {
    needSecrets();
    const tr = await fetch("https://oauth2.googleapis.com/token", {
      method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ code, client_id: env("YT_CLIENT_ID"), client_secret: env("YT_CLIENT_SECRET"), redirect_uri: REDIRECT_URI(), grant_type: "authorization_code" }),
    });
    const tk = await tr.json();
    if (!tr.ok) throw new Fail("google_" + (tk.error || "token"), tk.error_description || "Google rechazó el código.");
    if (!String(tk.scope || "").includes("youtube.upload")) throw new Fail("scope_missing", "Falta el permiso de subir videos.");
    const ui = await (await fetch("https://openidconnect.googleapis.com/v1/userinfo", { headers: { Authorization: `Bearer ${tk.access_token}` } })).json();
    const handle = String(ui.email || ui.name || ui.sub || "cuenta").slice(0, 80);

    const sb = admin();
    const { data: ws } = await sb.from("workspaces").select("id").eq("user_id", st.uid).order("created_at").limit(1).maybeSingle();
    if (!ws) throw new Fail("db_setup", "El usuario no tiene workspace.");
    let { data: acc } = await sb.from("social_accounts").select("id").eq("workspace_id", ws.id).eq("platform", "youtube").eq("handle", handle).maybeSingle();
    if (!acc) {
      const ins = await sb.from("social_accounts").insert({ user_id: st.uid, workspace_id: ws.id, platform: "youtube", handle, external_id: ui.sub, app_ws: st.aws }).select("id").single();
      if (ins.error) {
        const m = ins.error.message || "";
        if (/plan_limit_accounts/.test(m)) throw new Fail("plan_limit", "El plan Free permite 1 cuenta por red.");
        if (/app_ws/.test(m)) throw new Fail("db_setup", "Falta ejecutar supabase/03-youtube.sql.");
        throw new Fail("db_error", m);
      }
      acc = ins.data;
    } else {
      await sb.from("social_accounts").update({ app_ws: st.aws, external_id: ui.sub }).eq("id", acc.id);
    }
    const { data: old } = await sb.from("social_tokens").select("refresh_token_enc").eq("account_id", acc!.id).maybeSingle();
    const up = await sb.from("social_tokens").upsert({
      account_id: acc!.id,
      access_token_enc: await seal(tk.access_token),
      refresh_token_enc: tk.refresh_token ? await seal(tk.refresh_token) : old?.refresh_token_enc ?? null,
      expires_at: new Date(Date.now() + (tk.expires_in || 3600) * 1000).toISOString(),
      scopes: String(tk.scope).split(" "), updated_at: new Date().toISOString(),
    }, { onConflict: "account_id" });
    if (up.error) throw new Fail("db_error", up.error.message);
    return back(ret, { yt: "ok", handle, acct: acc!.id });
  } catch (e: any) {
    console.error("oauth-callback:", e?.message || e);
    return err(typeof e?.code === "string" ? e.code : "error");
  }
});
