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

  const { data: pricing, error: priceError } = await admin.from("build_operation_prices")
    .select("credit_cost,enabled").eq("operation_code", taskType).maybeSingle();
  if (priceError || !pricing || !pricing.enabled) return Response.json({ error: "operation_not_available" }, { status: 409, headers });

  const { data: taskId, error: reserveError } = await admin.rpc("buildora_reserve_task", {
    p_user_id: user.id,
    p_project_id: projectId,
    p_task_type: taskType,
    p_input: input,
    p_credit_cost: pricing.credit_cost,
  });
  if (reserveError) {
    const status = reserveError.message?.includes("insufficient_credits") ? 402 : 400;
    return Response.json({ error: status === 402 ? "insufficient_credits" : "task_could_not_be_queued" }, { status, headers });
  }
  return Response.json({ task_id: taskId, status: "queued", credits_reserved: pricing.credit_cost, message: "Task queued. A configured BUILDORA worker must process it." }, { status: 202, headers });
});
