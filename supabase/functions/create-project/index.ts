import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

function json(data: unknown, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "method_not_allowed" }, 405);

  const authorization = req.headers.get("Authorization");
  if (!authorization?.startsWith("Bearer ")) return json({ error: "authentication_required" }, 401);

  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const anonKey = Deno.env.get("SUPABASE_ANON_KEY");
  if (!supabaseUrl || !anonKey) return json({ error: "backend_not_configured" }, 503);

  const supabase = createClient(supabaseUrl, anonKey, {
    global: { headers: { Authorization: authorization } },
    auth: { persistSession: false, autoRefreshToken: false },
  });

  const { data: { user }, error: authError } = await supabase.auth.getUser();
  if (authError || !user) return json({ error: "invalid_session" }, 401);

  let body: Record<string, unknown>;
  try { body = await req.json(); } catch { return json({ error: "invalid_json" }, 400); }

  const name = typeof body.name === "string" ? body.name.trim() : "";
  const description = typeof body.description === "string" ? body.description.trim() : "";
  const language = ["fr", "en", "ht", "es"].includes(String(body.language)) ? String(body.language) : "fr";
  const platforms = Array.isArray(body.platforms)
    ? body.platforms.filter((p): p is string => typeof p === "string" && ["web", "android", "ios"].includes(p))
    : ["web"];

  if (name.length < 1 || name.length > 120) return json({ error: "name_must_be_1_to_120_characters" }, 400);
  if (description.length > 12000) return json({ error: "description_too_long" }, 400);
  if (platforms.length < 1) return json({ error: "select_at_least_one_platform" }, 400);

  const { data: project, error: projectError } = await supabase
    .from("projects")
    .insert({
      owner_id: user.id,
      name,
      description,
      preferred_language: language,
      target_platforms: [...new Set(platforms)],
      status: "draft",
    })
    .select("id, name, description, status, target_platforms, preferred_language, created_at")
    .single();

  if (projectError || !project) return json({ error: "project_creation_failed", detail: projectError?.message }, 400);

  const { error: versionError } = await supabase.from("project_versions").insert({
    project_id: project.id,
    version_number: 1,
    label: "Version initiale",
    source_manifest: { files: [], generator: "buildora-ai", state: "specification_only" },
    created_by: user.id,
  });

  if (versionError) {
    await supabase.from("projects").delete().eq("id", project.id);
    return json({ error: "initial_version_creation_failed" }, 500);
  }

  return json({ project, message: "Project saved. AI generation is not started by this endpoint." }, 201);
});
