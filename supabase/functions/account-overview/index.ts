// Returns the signed-in user's profile, forfait subscriptions and payment history.
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const headers = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "GET, OPTIONS",
};

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers });
  if (req.method !== "GET") return Response.json({ error: "method_not_allowed" }, { status: 405, headers });
  const authorization = req.headers.get("Authorization");
  if (!authorization?.startsWith("Bearer ")) return Response.json({ error: "authentication_required" }, { status: 401, headers });
  const url = Deno.env.get("SUPABASE_URL");
  const key = Deno.env.get("SUPABASE_ANON_KEY");
  if (!url || !key) return Response.json({ error: "backend_not_configured" }, { status: 503, headers });

  const db = createClient(url, key, {
    global: { headers: { Authorization: authorization } },
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data: { user }, error: authError } = await db.auth.getUser();
  if (authError || !user) return Response.json({ error: "invalid_session" }, { status: 401, headers });

  const [profile, subscriptions, payments] = await Promise.all([
    db.from("profiles").select("display_name,preferred_language,created_at").eq("id", user.id).maybeSingle(),
    db.from("app_subscriptions").select("project_id,status,plan_code,amount_minor,currency,current_period_end").eq("owner_id", user.id),
    db.from("payment_orders").select("id,purpose,amount_minor,currency,status,created_at").eq("owner_id", user.id).order("created_at", { ascending: false }).limit(100),
  ]);
  if (profile.error || subscriptions.error || payments.error) {
    return Response.json({ error: "account_data_unavailable" }, { status: 500, headers });
  }
  return Response.json({
    account: { id: user.id, email: user.email, profile: profile.data },
    appSubscriptions: subscriptions.data ?? [],
    payments: payments.data ?? [],
  }, { headers: { ...headers, "Content-Type": "application/json" } });
});
