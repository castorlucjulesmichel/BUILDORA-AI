import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (data: unknown, status = 200) =>
  new Response(JSON.stringify(data), { status, headers: { ...cors, "Content-Type": "application/json" } });

async function paypalToken(clientId: string, secret: string, base: string) {
  const response = await fetch(base + "/v1/oauth2/token", {
    method: "POST",
    headers: { "Authorization": "Basic " + btoa(clientId + ":" + secret), "Content-Type": "application/x-www-form-urlencoded" },
    body: "grant_type=client_credentials",
  });
  if (!response.ok) throw new Error("paypal_auth_failed");
  const data = await response.json();
  if (typeof data.access_token !== "string") throw new Error("paypal_auth_failed");
  return data.access_token as string;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ error: "method_not_allowed" }, 405);
  const authorization = req.headers.get("Authorization");
  if (!authorization?.startsWith("Bearer ")) return json({ error: "authentication_required" }, 401);

  const url = Deno.env.get("SUPABASE_URL");
  const anon = Deno.env.get("SUPABASE_ANON_KEY");
  const service = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  const clientId = Deno.env.get("PAYPAL_CLIENT_ID");
  const secret = Deno.env.get("PAYPAL_CLIENT_SECRET");
  const base = (Deno.env.get("PAYPAL_API_BASE") || "https://api-m.paypal.com").replace(/\/$/, "");
  if (!url || !anon || !service || !clientId || !secret) return json({ error: "paypal_backend_not_configured" }, 503);

  const userDb = createClient(url, anon, { global: { headers: { Authorization: authorization } }, auth: { persistSession: false } });
  const { data: { user }, error: authError } = await userDb.auth.getUser();
  if (authError || !user) return json({ error: "invalid_session" }, 401);
  let body: Record<string, unknown>;
  try { body = await req.json(); } catch { return json({ error: "invalid_json" }, 400); }

  const admin = createClient(url, service, { auth: { persistSession: false, autoRefreshToken: false } });
  const purpose = body.purpose === "app_subscription" ? "app_subscription" : body.purpose === "credit_pack" ? "credit_pack" : body.purpose === "construction_quote" ? "construction_quote" : "";
  if (!purpose) return json({ error: "invalid_payment_purpose" }, 400);

  let amountMinor = 0;
  let currency = "USD";
  let description = "";
  let snapshot: Record<string, unknown> = {};
  if (purpose === "credit_pack") {
    const code = typeof body.package_code === "string" ? body.package_code : "";
    const { data: pack, error } = await admin.from("credit_packages")
      .select("id,code,credits,price_minor,currency,enabled").eq("code", code).eq("enabled", true).maybeSingle();
    if (error || !pack) return json({ error: "credit_pack_unavailable" }, 404);
    amountMinor = pack.price_minor;
    currency = String(pack.currency).trim().toUpperCase();
    description = "BUILDORA AI construction credits";
    snapshot = { credit_package_id: pack.id, credits_to_grant: pack.credits };
  } else if (purpose === "construction_quote") {
    const quoteId = typeof body.quote_id === "string" ? body.quote_id : "";
    if (!quoteId) return json({ error: "quote_id_required" }, 400);
    const { data: quote, error } = await admin.from("construction_quotes")
      .select("id,owner_id,amount_minor,currency,status,request_id")
      .eq("id", quoteId).eq("owner_id", user.id).maybeSingle();
    if (error || !quote) return json({ error: "construction_quote_not_found" }, 404);
    if (quote.status !== "accepted") return json({ error: "construction_quote_must_be_accepted" }, 409);
    amountMinor = quote.amount_minor;
    currency = String(quote.currency).trim().toUpperCase();
    description = "BUILDORA construction contract " + quote.id;
    snapshot = { construction_quote_id: quote.id };
    const { data: existing } = await admin.from("payment_orders").select("id")
      .eq("owner_id", user.id).eq("construction_quote_id", quote.id)
      .in("status", ["created", "pending"]).limit(1).maybeSingle();
    if (existing) return json({ error: "pending_payment_exists", order_id: existing.id }, 409);
  } else {
    const projectId = typeof body.project_id === "string" ? body.project_id : "";
    const planCode = typeof body.plan_code === "string" ? body.plan_code : "";
    if (!projectId || !planCode) return json({ error: "project_and_plan_required" }, 400);
    const [{ data: project }, { data: plan, error }] = await Promise.all([
      admin.from("projects").select("id,name,owner_id").eq("id", projectId).eq("owner_id", user.id).maybeSingle(),
      admin.from("app_admin_plans").select("code,monthly_price_minor,currency,enabled").eq("code", planCode).eq("enabled", true).maybeSingle(),
    ]);
    if (!project) return json({ error: "project_not_found" }, 404);
    if (error || !plan) return json({ error: "app_admin_plan_unavailable" }, 404);
    amountMinor = plan.monthly_price_minor;
    currency = String(plan.currency).trim().toUpperCase();
    description = "BUILDORA AI monthly administration: " + project.name;
    snapshot = { project_id: project.id, app_admin_plan_code: plan.code };
    const { data: existing } = await admin.from("payment_orders").select("id")
      .eq("owner_id", user.id).eq("project_id", project.id).eq("purpose", "app_subscription")
      .in("status", ["created", "pending"]).limit(1).maybeSingle();
    if (existing) return json({ error: "pending_payment_exists", order_id: existing.id }, 409);
  }
  if (!Number.isInteger(amountMinor) || amountMinor <= 0 || !/^[A-Z]{3}$/.test(currency)) {
    return json({ error: "invalid_admin_price_configuration" }, 409);
  }

  const { data: order, error: insertError } = await admin.from("payment_orders").insert({
    owner_id: user.id, purpose, provider: "paypal", amount_minor: amountMinor, currency,
    status: "created", ...snapshot,
  }).select("id").single();
  if (insertError || !order) return json({ error: "payment_order_create_failed" }, 500);

  try {
    const token = await paypalToken(clientId, secret, base);
    const amount = (amountMinor / 100).toFixed(2);
    const origin = req.headers.get("origin") || Deno.env.get("PUBLIC_APP_URL") || "";
    let appBasePath = "";
    try {
      const referer = req.headers.get("referer");
      if (referer && new URL(referer).origin === origin) {
        const path = new URL(referer).pathname;
        appBasePath = path.slice(0, path.lastIndexOf("/"));
      }
    } catch { appBasePath = ""; }
    const safeOrigin = origin.startsWith("https://") ? origin.replace(/\/$/, "") + appBasePath : "";
    const returnPage = purpose === "construction_quote" ? "/quote.html?paypal=return" : "/finance.html?paypal=return";
    const cancelPage = purpose === "construction_quote" ? "/quote.html?paypal=cancel" : "/finance.html?paypal=cancel";
    const response = await fetch(base + "/v2/checkout/orders", {
      method: "POST",
      headers: {
        "Authorization": "Bearer " + token,
        "Content-Type": "application/json",
        "PayPal-Request-Id": order.id,
      },
      body: JSON.stringify({
        intent: "CAPTURE",
        purchase_units: [{
          reference_id: order.id,
          custom_id: order.id,
          description,
          amount: { currency_code: currency, value: amount },
        }],
        ...(safeOrigin ? { application_context: {
          return_url: safeOrigin + returnPage + "&order_id=" + encodeURIComponent(order.id),
          cancel_url: safeOrigin + cancelPage + "&order_id=" + encodeURIComponent(order.id),
          user_action: "PAY_NOW",
        }} : {}),
      }),
    });
    if (!response.ok) throw new Error("paypal_order_create_failed");
    const paypalOrder = await response.json();
    if (typeof paypalOrder.id !== "string") throw new Error("paypal_order_create_failed");
    const { error: updateError } = await admin.from("payment_orders")
      .update({ provider_order_id: paypalOrder.id, status: "pending" }).eq("id", order.id);
    if (updateError) throw new Error("payment_order_update_failed");
    const approval = Array.isArray(paypalOrder.links) ? paypalOrder.links.find((link: {rel?: string}) => link.rel === "approve") : null;
    return json({ order_id: order.id, paypal_order_id: paypalOrder.id, approval_url: approval?.href ?? null, status: "pending" }, 201);
  } catch (error) {
    await admin.from("payment_orders").update({ status: "failed" }).eq("id", order.id);
    return json({ error: error instanceof Error ? error.message : "paypal_order_create_failed" }, 502);
  }
});
