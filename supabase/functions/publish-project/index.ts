import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (data: unknown, status = 200) =>
  new Response(JSON.stringify(data), { status, headers: { ...cors, "Content-Type": "application/json" } });

function safeFiles(value: unknown) {
  if (!Array.isArray(value) || value.length < 1 || value.length > 40) throw new Error("invalid_file_count");
  let total = 0;
  const files = value.map((entry) => {
    if (!entry || typeof entry !== "object") throw new Error("invalid_file");
    const item = entry as { path?: unknown; content?: unknown };
    const path = typeof item.path === "string" ? item.path.trim() : "";
    const content = typeof item.content === "string" ? item.content : "";
    if (!path || path.length > 180 || path.startsWith("/") || path.includes("..") ||
        !/^[a-zA-Z0-9_./-]+$/.test(path) || content.length > 1_000_000) throw new Error("invalid_file");
    total += new TextEncoder().encode(content).byteLength;
    return { path, content };
  });
  if (total > 5_000_000 || !files.some((f) => f.path === "index.html")) throw new Error("invalid_publish_bundle");
  return files;
}
function mime(path: string) {
  const ext = path.split(".").pop()?.toLowerCase();
  const types: Record<string, string> = {
    html: "text/html; charset=utf-8", css: "text/css; charset=utf-8", js: "text/javascript; charset=utf-8",
    json: "application/json", svg: "image/svg+xml", png: "image/png", jpg: "image/jpeg",
    jpeg: "image/jpeg", webp: "image/webp", ico: "image/x-icon", txt: "text/plain; charset=utf-8",
    woff: "font/woff", woff2: "font/woff2", ttf: "font/ttf",
  };
  return types[ext || ""] || "application/octet-stream";
}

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
  let files: {path: string; content: string}[];
  try {
    if (Array.isArray(body.files)) files = safeFiles(body.files);
    else {
      const html = typeof body.html === "string" ? body.html : "";
      if (html.length < 30 || !/<html[\s>]/i.test(html) || !/<\/html\s*>/i.test(html)) {
        return json({ error: "complete_html_document_required" }, 400);
      }
      files = safeFiles([{ path: "index.html", content: html }]);
    }
  } catch (error) {
    return json({ error: error instanceof Error ? error.message : "invalid_publish_bundle" }, 400);
  }
  if (!projectId) return json({ error: "project_id_required" }, 400);
  const index = files.find((f) => f.path === "index.html");
  if (!index || !/<html[\s>]/i.test(index.content) || !/<\/html\s*>/i.test(index.content)) {
    return json({ error: "complete_index_html_required" }, 400);
  }

  const admin = createClient(url, service, { auth: { persistSession: false, autoRefreshToken: false } });
  const { data: project, error: projectError } = await userDb.from("projects")
    .select("id,name,owner_id").eq("id", projectId).eq("owner_id", user.id).maybeSingle();
  if (projectError || !project) return json({ error: "project_not_found" }, 404);

  // Publishing, like AI generation, requires an active monthly app forfait
  // or a construction contract that has been paid and is currently building.
  const [{ data: subscription, error: subscriptionError }, { data: constructionContract, error: contractError }] = await Promise.all([
    admin.from("app_subscriptions").select("status,current_period_end")
      .eq("project_id", projectId).eq("owner_id", user.id).maybeSingle(),
    admin.from("construction_quote_requests").select("id")
      .eq("project_id", projectId).eq("owner_id", user.id).eq("status", "building").maybeSingle(),
  ]);
  if (subscriptionError || contractError) return json({ error: "forfait_check_failed" }, 500);
  const activeSubscription = subscription?.status === "active" && subscription.current_period_end &&
    new Date(subscription.current_period_end).getTime() > Date.now();
  if (!activeSubscription && !constructionContract) return json({ error: "forfait_required" }, 402);

  for (const file of files) {
    const storagePath = user.id + "/" + projectId + "/" + file.path;
    const bytes = new TextEncoder().encode(file.content);
    const { error: uploadError } = await admin.storage.from("buildora-published-apps").upload(
      storagePath, bytes, { contentType: mime(file.path), upsert: true, cacheControl: "60" },
    );
    if (uploadError) return json({ error: "publish_upload_failed", file: file.path, detail: uploadError.message }, 502);
  }

  const { error: updateError } = await admin.from("projects")
    .update({ status: "ready", updated_at: new Date().toISOString() })
    .eq("id", projectId).eq("owner_id", user.id);
  if (updateError) return json({ error: "project_status_update_failed" }, 500);

  const publicUrl = url.replace(/\/$/, "") + "/storage/v1/object/public/buildora-published-apps/" +
    encodeURIComponent(user.id) + "/" + encodeURIComponent(projectId) + "/index.html";
  return json({ published: true, project_id: projectId, project_name: project.name, files_published: files.length, public_url: publicUrl });
});
