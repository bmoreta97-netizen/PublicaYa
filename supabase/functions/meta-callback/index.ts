// meta-callback: PÚBLICA (la abre el navegador al volver de Facebook). Valida el state firmado, cambia el code
// por un token corto, lo convierte en largo, lee Páginas e Instagram profesional y guarda cuentas + tokens cifrados.
// Secretos (solo en Supabase): META_APP_ID, META_APP_SECRET, META_REDIRECT_URI, PY_SECRET_KEY.
import { admin, allowedReturn, env, readState, seal, startTrialOnce } from "../_shared/util.ts";

const G = "https://graph.facebook.com/v23.0";

const back = (ret: string, params: Record<string, string>) => {
  const target = ret && allowedReturn(ret) ? ret : (env("ALLOWED_RETURNS").split(",")[0]?.trim() || "publicaya://auth");
  const sep = target.includes("?") ? "&" : "?";
  return new Response(null, { status: 302, headers: { Location: target + sep + new URLSearchParams(params) } });
};
const gj = async (url: string, init?: RequestInit) => {
  const r = await fetch(url, init);
  const j = await r.json().catch(() => ({}));
  if (!r.ok || j.error) throw Object.assign(new Error(j?.error?.message || `Meta respondió ${r.status}`), { code: "meta_error" });
  return j;
};

Deno.serve(async (req) => {
  const u = new URL(req.url);
  const st = await readState(u.searchParams.get("state") || "");
  const ret = st?.ret || "";
  try {
    if (!st?.user_id) return back(ret, { meta: "err", code: "bad_state" });
    if (u.searchParams.get("error")) return back(ret, { meta: "err", code: "denied" });
    const code = u.searchParams.get("code");
    if (!code) return back(ret, { meta: "err", code: "no_code" });
    const miss = ["META_APP_ID", "META_APP_SECRET", "META_REDIRECT_URI", "PY_SECRET_KEY"].filter((n) => !env(n));
    if (miss.length) return back(ret, { meta: "err", code: "not_configured" });

    // 1) code → token corto
    const short = await gj(`${G}/oauth/access_token?` + new URLSearchParams({
      client_id: env("META_APP_ID"), client_secret: env("META_APP_SECRET"),
      redirect_uri: env("META_REDIRECT_URI"), code,
    }));
    // 2) token corto → token largo (~60 días); los tokens de Página derivados de él no caducan
    const long = await gj(`${G}/oauth/access_token?` + new URLSearchParams({
      grant_type: "fb_exchange_token", client_id: env("META_APP_ID"),
      client_secret: env("META_APP_SECRET"), fb_exchange_token: short.access_token,
    }));
    const userToken: string = long.access_token;

    // 3) Páginas + cuenta de Instagram profesional vinculada
    const pages = await gj(`${G}/me/accounts?` + new URLSearchParams({
      fields: "id,name,access_token,picture{url},instagram_business_account{id,username,profile_picture_url}",
      limit: "50", access_token: userToken,
    }));
    const list: any[] = pages.data || [];
    if (!list.length) return back(ret, { meta: "err", code: "no_pages" });

    // 4) guardar
    const sb = admin();
    const { data: ws } = await sb.from("workspaces").select("id").eq("user_id", st.user_id).order("created_at").limit(1).maybeSingle();
    if (!ws) return back(ret, { meta: "err", code: "no_workspace" });

    const scopes = ["pages_show_list", "pages_manage_posts", "pages_read_engagement", "instagram_basic", "instagram_content_publish"];
    const saved: string[] = [];
    let skipped = 0, inUse = 0; // inUse = cuentas de Meta que ya están vinculadas a OTRO usuario de PublicaYa (trigger account_in_use)

    const save = async (platform: "facebook" | "instagram", handle: string, externalId: string, avatar: string | null, token: string) => {
      const { data: ex } = await sb.from("social_accounts").select("id").eq("workspace_id", ws.id)
        .eq("platform", platform).eq("handle", handle).maybeSingle();
      let id = ex?.id as string | undefined;
      const row = { external_id: externalId, avatar_url: avatar, app_ws: st.app_ws || null };
      if (id) {
        await sb.from("social_accounts").update(row).eq("id", id);
      } else {
        const ins = await sb.from("social_accounts")
          .insert({ user_id: st.user_id, workspace_id: ws.id, platform, handle, ...row }).select("id").single();
        if (ins.error) {
  console.error("social_accounts insert error:", platform, ins.error);
  if (/account_in_use/.test(ins.error.message || "")) inUse++; else skipped++;
  return;
        }
        id = ins.data.id;
      }
      await sb.from("social_tokens").upsert({
        account_id: id, access_token_enc: await seal(token), refresh_token_enc: null,
        expires_at: null, scopes, updated_at: new Date().toISOString(),
      });
      saved.push(platform);
    };

    for (const p of list) {
      await save("facebook", p.name, p.id, p.picture?.data?.url || null, p.access_token);
      const ig = p.instagram_business_account;
      if (ig?.id) await save("instagram", "@" + (ig.username || ig.id), ig.id, ig.profile_picture_url || null, p.access_token);
    }
    if (!saved.length) return back(ret, { meta: "err", code: inUse && !skipped ? "account_in_use" : skipped ? "plan_limit" : "nothing_saved" });
    await startTrialOnce(sb, st.user_id); // prueba gratis de 7 días la primera vez que se vincula una cuenta
    return back(ret, { meta: "ok", fb: String(saved.filter((x) => x === "facebook").length), ig: String(saved.filter((x) => x === "instagram").length) });
  } catch (e: any) {
    return back(ret, { meta: "err", code: e?.code === "meta_error" ? "meta_error" : "error" });
  }
});
