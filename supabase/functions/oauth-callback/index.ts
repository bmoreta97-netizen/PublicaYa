// Paso 2: Google devuelve aquí al usuario con un "code". Se cambia por tokens (con el secreto del servidor),
// se guardan CIFRADOS y se vuelve a la app. Esta función es pública (la abre el navegador): se despliega con --no-verify-jwt.
import { admin, env, Fail, needSecrets, readState, REDIRECT_URI, seal, startTrialOnce } from "../_shared/util.ts";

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
    const granted = String(tk.scope || "").split(" ");
    console.log("oauth-callback: permisos concedidos por Google:", granted.map((s) => s.split("/").pop()).join(", "));
    if (!granted.some((s) => s.endsWith("/youtube.upload"))) throw new Fail("scope_missing", "Falta el permiso de subir videos.");
    // youtube.force-ssl = comentar y BORRAR videos. Si el usuario lo dejó sin marcar en la pantalla de Google, NO se guarda un token
    // a medias (antes se guardaba y luego youtube-comment / youtube-delete pedian reconectar para siempre): se pide reconectar ahora.
    if (!granted.some((s) => s.endsWith("/youtube.force-ssl"))) throw new Fail("scope_force_ssl", "Falta el permiso de administrar YouTube (comentar y borrar).");
    const ui = await (await fetch("https://openidconnect.googleapis.com/v1/userinfo", { headers: { Authorization: `Bearer ${tk.access_token}` } })).json();
    const handle = String(ui.email || ui.name || ui.sub || "cuenta").slice(0, 80);

    const sb = admin();
    const { data: ws } = await sb.from("workspaces").select("id").eq("user_id", st.uid).order("created_at").limit(1).maybeSingle();
    if (!ws) throw new Fail("db_setup", "El usuario no tiene workspace.");
    // La MISMA persona de Google debe ser SIEMPRE la misma fila. Se busca primero por external_id (el id de Google, que no cambia)
    // y solo después por handle. Antes se buscaba solo por handle: si el handle guardado era otro (otro formato o correo) se creaba una
    // cuenta NUEVA con el token bueno, y la vieja (con el token sin permisos) seguía siendo la «dueña» de los videos en
    // youtube_videos; por eso youtube-comment seguía pidiendo reconectar aunque ya hubieras reconectado.
    const found: any[] = [];
    if (ui.sub) {
      const r1 = await sb.from("social_accounts").select("id,handle,created_at").eq("user_id", st.uid).eq("platform", "youtube").eq("external_id", ui.sub);
      for (const a of r1.data || []) found.push(a);
    }
    const r2 = await sb.from("social_accounts").select("id,handle,created_at").eq("user_id", st.uid).eq("platform", "youtube").eq("workspace_id", ws.id).eq("handle", handle);
    for (const a of r2.data || []) if (!found.some((x) => x.id === a.id)) found.push(a);
    found.sort((a, b) => String(a.created_at).localeCompare(String(b.created_at)));
    let acc: { id: string } | null = found[0] || null;
    // Filas repetidas de la misma cuenta de Google: los videos pasan a la fila que se conserva y las demás se borran (con sus tokens viejos).
    for (const dup of found.slice(1)) {
      await sb.from("youtube_videos").update({ account_id: acc!.id }).eq("account_id", dup.id);
      await sb.from("social_accounts").delete().eq("id", dup.id);
    }
    if (!acc) {
      const ins = await sb.from("social_accounts").insert({ user_id: st.uid, workspace_id: ws.id, platform: "youtube", handle, external_id: ui.sub, app_ws: st.aws }).select("id").single();
      if (ins.error) {
        const m = ins.error.message || "";
        if (/account_in_use/.test(m)) throw new Fail("account_in_use", "Esa cuenta de YouTube ya está vinculada a otro usuario de PublicaYa.");
        if (/plan_limit_accounts/.test(m)) throw new Fail("plan_limit", "El plan Free permite 1 cuenta por red.");
        if (/app_ws/.test(m)) throw new Fail("db_setup", "Falta ejecutar supabase/03-youtube.sql.");
        throw new Fail("db_error", m);
      }
      acc = ins.data;
    } else {
      const upd = await sb.from("social_accounts").update({ handle, app_ws: st.aws, external_id: ui.sub }).eq("id", acc.id);
      if (upd.error) throw new Fail(/account_in_use/.test(upd.error.message || "") ? "account_in_use" : "db_error", upd.error.message);
    }
    console.log("oauth-callback: cuenta", acc!.id, found.length ? `reconectada (filas repetidas fusionadas: ${Math.max(found.length - 1, 0)})` : "nueva");
    const { data: old } = await sb.from("social_tokens").select("refresh_token_enc").eq("account_id", acc!.id).maybeSingle();
    const up = await sb.from("social_tokens").upsert({
      account_id: acc!.id,
      access_token_enc: await seal(tk.access_token),
      refresh_token_enc: tk.refresh_token ? await seal(tk.refresh_token) : old?.refresh_token_enc ?? null,
      expires_at: new Date(Date.now() + (tk.expires_in || 3600) * 1000).toISOString(),
      scopes: String(tk.scope).split(" "), updated_at: new Date().toISOString(),
    }, { onConflict: "account_id" });
    if (up.error) throw new Fail("db_error", up.error.message);
    console.log("oauth-callback: token guardado; permisos en la base:", String(tk.scope).split(" ").map((s) => s.split("/").pop()).join(", "), tk.refresh_token ? "(refresh token NUEVO)" : "(Google no envió refresh token: se conservó el anterior)");
    await startTrialOnce(sb, st.uid); // prueba gratis de 7 días la primera vez que se vincula una cuenta
    return back(ret, { yt: "ok", handle, acct: acc!.id });
  } catch (e: any) {
    console.error("oauth-callback:", e?.message || e);
    return err(typeof e?.code === "string" ? e.code : "error");
  }
});
