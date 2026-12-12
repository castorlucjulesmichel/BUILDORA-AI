import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const headers = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const allowed = ["generate","modify","test","repair","web_build","android_build","deploy"];

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers });
  if (req.method !== "POST") return Response.json({ error: "method_not_allowed" }, { status: 405, headers });
  const authorization = req.headers.get("Authorization");
  if (!authorization?.startsWith("Bearer ")) return Response.json({ error: "authentication_required" }, { status: 401, headers });

  const url = Deno.env.get("SUPABASE_URL");
  const anon = Deno.env.get("SUPABASE_ANON_KEY");
  const service = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!url || !anon || !service) return Response.json({ error: "backend_not_configured" }, { status: 503, headers });

  const userDb = createClient(url, anon, { global: { headers: { Authorization: authorization } }, auth: { persistSession: false, autoRefreshToken: false } });
  const { data: { user }, error: authError } = await userDb.auth.getUser();
  if (authError || !user) return Response.json({ error: "invalid_session" }, { status: 401, headers });

  let body: Record<string, unknown>;
  try { body = await req.json(); } catch { return Response.json({ error: "invalid_json" }, { status: 400, headers }); }
  const projectId = typeof body.project_id === "string" ? body.project_id : "";
  const taskType = typeof body.task_type === "string" ? body.task_type : "";
  if (!projectId || !allowed.includes(taskType)) return Response.json({ error: "invalid_project_or_task_type" }, { status: 400, headers });
  const input = body.input && typeof body.input === "object" && !Array.isArray(body.input) ? body.input : {};

  const admin = createClient(url, service, { auth: { persistSession: false, autoRefreshToken: false } });
  const { data: project, error: projectError } = await userDb.from("projects").select("id").eq("id", projectId).eq("owner_id", user.id).maybeSingle();
  if (projectError || !project) return Response.json({ error: "project_not_found" }, { status: 404, headers });

  const [{ data: subscription, error: subscriptionError }, { data: constructionContract, error: contractError }] = await Promise.all([
    admin.from("app_subscriptions").select("status,current_period_end")
      .eq("project_id", projectId).eq("owner_id", user.id).maybeSingle(),
    admin.from("construction_quote_requests").select("id")
      .eq("project_id", projectId).eq("owner_id", user.id).eq("status", "building").maybeSingle(),
  ]);
  if (subscriptionError || contractError) return Response.json({ error: "forfait_check_failed" }, { status: 500, headers });
  const activeSubscription = subscription?.status === "active" && subscription.current_period_end &&
    new Date(subscription.current_period_end).getTime() > Date.now();
  if (!activeSubscription && !constructionContract) {
    return Response.json({ error: "forfait_required" }, { status: 402, headers });
  }

  const { data: task, error: taskError } = await admin.from("build_tasks").insert({
    project_id: projectId, owner_id: user.id, task_type: taskType,
    input, status: "queued", credits_reserved: 0, credits_charged: 0,
  }).select("id").single();
  if (taskError || !task) return Response.json({ error: "task_could_not_be_queued" }, { status: 500, headers });
  return Response.json({ task_id: task.id, status: "queued", billing: "forfait", message: "Task queued. A configured BUILDORA worker must process it." }, { status: 202, headers });
});
