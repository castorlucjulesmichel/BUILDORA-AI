import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (data: unknown, status = 200) =>
  new Response(JSON.stringify(data), { status, headers: { ...cors, "Content-Type": "application/json" } });

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ error: "method_not_allowed" }, 405);

  const authorization = req.headers.get("Authorization");
  if (!authorization?.startsWith("Bearer ")) return json({ error: "authentication_required" }, 401);
  const url = Deno.env.get("SUPABASE_URL");
  const anon = Deno.env.get("SUPABASE_ANON_KEY");
  const service = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!url || !anon || !service) return json({ error: "publish_backend_not_configured" }, 503);

  const userDb = createClient(url, anon, {
    global: { headers: { Authorization: authorization } },
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data: { user }, error: authError } = await userDb.auth.getUser();
  if (authError || !user) return json({ error: "invalid_session" }, 401);

  let body: Record<string, unknown>;
  try { body = await req.json(); } catch { return json({ error: "invalid_json" }, 400); }
  const projectId = typeof body.project_id === "string" ? body.project_id : "";
  const html = typeof body.html === "string" ? body.html : "";
  if (!projectId || html.length < 30 || html.length > 2_000_000) {
    return json({ error: "project_and_valid_html_required" }, 400);
  }
  if (!/<html[\s>]/i.test(html) || !/<\/html\s*>/i.test(html)) {
    return json({ error: "complete_html_document_required" }, 400);
  }

  const admin = createClient(url, service, { auth: { persistSession: false, autoRefreshToken: false } });
  const { data: project, error: projectError } = await userDb.from("projects")
    .select("id,name,owner_id").eq("id", projectId).eq("owner_id", user.id).maybeSingle();
  if (projectError || !project) return json({ error: "project_not_found" }, 404);

  const storagePath = user.id + "/" + projectId + "/index.html";
  const bytes = new TextEncoder().encode(html);
  const { error: uploadError } = await admin.storage.from("buildora-published-apps").upload(
    storagePath, bytes, { contentType: "text/html; charset=utf-8", upsert: true, cacheControl: "60" },
  );
  if (uploadError) return json({ error: "publish_upload_failed", detail: uploadError.message }, 502);

  const { error: updateError } = await admin.from("projects")
    .update({ status: "ready", updated_at: new Date().toISOString() })
    .eq("id", projectId).eq("owner_id", user.id);
  if (updateError) return json({ error: "project_status_update_failed" }, 500);

  const publicUrl = url.replace(/\/$/, "") + "/storage/v1/object/public/buildora-published-apps/" +
    encodeURIComponent(user.id) + "/" + encodeURIComponent(projectId) + "/index.html";
  return json({ published: true, project_id: projectId, project_name: project.name, public_url: publicUrl });
});
