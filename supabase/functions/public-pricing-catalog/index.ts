import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "GET, OPTIONS",
  "Content-Type": "application/json",
};

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "GET") return new Response(JSON.stringify({ error: "method_not_allowed" }), { status: 405, headers: cors });

  const url = Deno.env.get("SUPABASE_URL");
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!url || !serviceKey) return new Response(JSON.stringify({ error: "server_not_configured" }), { status: 503, headers: cors });

  const db = createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });
  const [packages, operations, plans] = await Promise.all([
    db.from("credit_packages").select("code,name,credits,price_minor,currency").eq("enabled", true).order("sort_order"),
    db.from("build_operation_prices").select("operation_code,credit_cost").eq("enabled", true),
    db.from("app_admin_plans").select("code,name,monthly_price_minor,currency").eq("enabled", true).order("sort_order"),
  ]);
  const error = packages.error || operations.error || plans.error;
  if (error) return new Response(JSON.stringify({ error: "catalog_unavailable" }), { status: 503, headers: cors });

  return new Response(JSON.stringify({
    construction_credit_packs: packages.data ?? [],
    construction_operations: operations.data ?? [],
    per_app_monthly_administration: plans.data ?? [],
    currency_note: "Prices are returned in minor currency units; 100 = 1.00 for USD.",
  }), { status: 200, headers: cors });
});
