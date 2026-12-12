import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (data: unknown, status = 200) =>
  new Response(JSON.stringify(data), { status, headers: { ...cors, "Content-Type": "application/json" } });

function safeFiles(value: unknown) {
  if (!value || typeof value !== "object" || !Array.isArray((value as {files?: unknown}).files)) {
    throw new Error("invalid_ai_output");
  }
  const files = (value as {files: unknown[]}).files;
  if (files.length < 1 || files.length > 40) throw new Error("invalid_file_count");
  return files.map((entry) => {
    if (!entry || typeof entry !== "object") throw new Error("invalid_file");
    const item = entry as {path?: unknown; content?: unknown};
    const path = typeof item.path === "string" ? item.path.trim() : "";
    const content = typeof item.content === "string" ? item.content : "";
    if (!path || path.length > 180 || path.startsWith("/") || path.includes("..") ||
        !/^[a-zA-Z0-9_./-]+$/.test(path) || content.length > 500000) throw new Error("invalid_file");
    return { path, content };
  });
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ error: "method_not_allowed" }, 405);
  const authorization = req.headers.get("Authorization");
  if (!authorization?.startsWith("Bearer ")) return json({ error: "authentication_required" }, 401);

  const url = Deno.env.get("SUPABASE_URL");
  const anon = Deno.env.get("SUPABASE_ANON_KEY");
  const service = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  const groqKey = Deno.env.get("GROQ_API_KEY");
  const openaiKey = Deno.env.get("OPENAI_API_KEY");
  const aiKey = groqKey || openaiKey;
  const aiBaseUrl = groqKey ? "https://api.groq.com/openai/v1" : "https://api.openai.com/v1";
  const aiModel = groqKey ? "openai/gpt-oss-120b" : "gpt-4.1-mini";
  if (!url || !anon || !service || !aiKey) {
    return json({ error: "ai_provider_key_missing", message: "Configure GROQ_API_KEY (recommended) or OPENAI_API_KEY in Supabase secrets." }, 503);
  }

  const userDb = createClient(url, anon, {
    global: { headers: { Authorization: authorization } },
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data: { user }, error: authError } = await userDb.auth.getUser();
  if (authError || !user) return json({ error: "invalid_session" }, 401);

  let body: Record<string, unknown>;
  try { body = await req.json(); } catch { return json({ error: "invalid_json" }, 400); }
  const projectId = typeof body.project_id === "string" ? body.project_id : "";
  const prompt = typeof body.prompt === "string" ? body.prompt.trim() : "";
  const mode = body.mode === "modify" ? "modify" : "generate";
  const currentCode = typeof body.current_code === "string" ? body.current_code.slice(0, 40000) : "";
  if (!projectId || prompt.length < 8 || prompt.length > 12000) return json({ error: "project_and_prompt_required" }, 400);

  const admin = createClient(url, service, { auth: { persistSession: false, autoRefreshToken: false } });
  const { data: project } = await userDb.from("projects").select("id,name,description,preferred_language,target_platforms")
    .eq("id", projectId).eq("owner_id", user.id).maybeSingle();
  if (!project) return json({ error: "project_not_found" }, 404);

  const operation = mode === "modify" ? "modify" : "generate";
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

  const { data: task, error: taskError } = await admin.from("build_tasks").insert({
    project_id: projectId, owner_id: user.id, task_type: operation,
    input: { prompt, mode }, status: "queued", credits_reserved: 0, credits_charged: 0,
  }).select("id").single();
  if (taskError || !task) return json({ error: "task_create_failed" }, 500);
  const taskId = task.id;

  try {
    await admin.from("build_tasks").update({ status: "running", started_at: new Date().toISOString() }).eq("id", taskId);
    const instructions = [
      "You are BUILDORA AI, a senior full-stack application generator.",
      "Return ONLY valid JSON with shape {\"files\":[{\"path\":\"index.html\",\"content\":\"...\"}]} .",
      "Generate complete, polished, responsive, accessible application source files, not explanations.",
      "Use plain HTML, CSS and browser JavaScript unless the user explicitly asks for another stack.",
      "Include index.html. Do not include secrets, external credentials, fake payment confirmations, or claims that unconfigured services work.",
      "Keep all paths relative and safe. Prefer a complete runnable web app.",
      "User language: " + project.preferred_language + ". Target platforms: " + project.target_platforms.join(", ") + ".",
      "Project: " + project.name + ". Existing description: " + project.description,
      mode === "modify" ? "Modify the existing code according to the request. Preserve existing working features. Existing index.html:\n" + currentCode : "",
      "User request:\n" + prompt,
    ].filter(Boolean).join("\n\n");

    const aiResponse = await fetch(aiBaseUrl + "/chat/completions", {
      method: "POST",
      headers: { "Authorization": "Bearer " + aiKey, "Content-Type": "application/json" },
      body: JSON.stringify({
        model: aiModel,
        temperature: 0.2,
        response_format: { type: "json_object" },
        messages: [
          { role: "system", content: "Create production-minded application source. Return strict JSON only." },
          { role: "user", content: instructions },
        ],
      }),
    });
    if (!aiResponse.ok) throw new Error("ai_provider_error_" + aiResponse.status);
    const aiData = await aiResponse.json();
    const raw = aiData.choices?.[0]?.message?.content;
    if (typeof raw !== "string") throw new Error("empty_ai_response");
    const files = safeFiles(JSON.parse(raw));

    const { data: latest } = await admin.from("project_versions").select("version_number")
      .eq("project_id", projectId).order("version_number", { ascending: false }).limit(1).maybeSingle();
    const versionNumber = (latest?.version_number ?? 0) + 1;
    const { data: version, error: versionError } = await admin.from("project_versions").insert({
      project_id: projectId, version_number: versionNumber,
      label: mode === "modify" ? "Modification IA " + versionNumber : "Génération IA " + versionNumber,
      source_manifest: { generator: "buildora-ai", model: aiModel, files: files.map((f) => f.path) },
      created_by: user.id,
    }).select("id").single();
    if (versionError || !version) throw new Error("version_save_failed");

    const saved = [];
    for (const file of files) {
      const storageKey = user.id + "/" + projectId + "/" + version.id + "/" + file.path;
      const bytes = new TextEncoder().encode(file.content);
      const { error: uploadError } = await admin.storage.from("buildora-project-files").upload(storageKey, bytes, {
        contentType: file.path.endsWith(".html") ? "text/html" : file.path.endsWith(".css") ? "text/css" :
          file.path.endsWith(".js") ? "text/javascript" : "text/plain",
        upsert: false,
      });
      if (uploadError) throw new Error("file_storage_failed");
      const contentType = file.path.endsWith(".html") ? "text/html" : file.path.endsWith(".css") ? "text/css" :
        file.path.endsWith(".js") ? "text/javascript" : "text/plain";
      const { error: rowError } = await admin.from("project_files").insert({
        version_id: version.id, file_path: file.path, storage_key: storageKey,
        content_type: contentType, byte_size: bytes.byteLength,
      });
      if (rowError) throw new Error("file_index_failed");
      saved.push({ path: file.path, content: file.content });
    }

    await admin.from("projects").update({ status: "ready", updated_at: new Date().toISOString() }).eq("id", projectId);
    await admin.rpc("buildora_complete_task", {
      p_task_id: taskId,
      p_result: { version_id: version.id, version_number: versionNumber, files: files.map((f) => f.path) },
    });
    return json({ task_id: taskId, version_id: version.id, version_number: versionNumber, files: saved, status: "succeeded" });
  } catch (error) {
    const message = error instanceof Error ? error.message : "generation_failed";
    await admin.rpc("buildora_refund_failed_task", {
      p_task_id: taskId, p_error_code: "ai_generation_failed", p_error_message: message,
    });
    return json({ error: message, task_id: taskId, billing: "forfait" }, 502);
  }
});
