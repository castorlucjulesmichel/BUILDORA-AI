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
  const orderId = typeof body.order_id === "string" ? body.order_id : "";
  if (!orderId) return json({ error: "order_id_required" }, 400);

  const admin = createClient(url, service, { auth: { persistSession: false, autoRefreshToken: false } });
  const { data: order, error: orderError } = await admin.from("payment_orders")
    .select("id,owner_id,purpose,provider,provider_order_id,amount_minor,currency,status")
    .eq("id", orderId).eq("owner_id", user.id).maybeSingle();
  if (orderError || !order) return json({ error: "payment_order_not_found" }, 404);
  if (order.status === "completed") return json({ settled: true, already_settled: true, order_id: order.id });
  if (order.provider !== "paypal" || !order.provider_order_id || !["created", "pending"].includes(order.status)) {
    return json({ error: "payment_order_not_capturable" }, 409);
  }

  try {
    const token = await paypalToken(clientId, secret, base);
    let paypalOrder: Record<string, unknown>;
    const captureResponse = await fetch(base + "/v2/checkout/orders/" + encodeURIComponent(order.provider_order_id) + "/capture", {
      method: "POST",
      headers: {
        "Authorization": "Bearer " + token,
        "Content-Type": "application/json",
        "PayPal-Request-Id": order.id + "-capture",
      },
      body: "{}",
    });
    if (captureResponse.ok) {
      paypalOrder = await captureResponse.json();
    } else {
      const detailsResponse = await fetch(base + "/v2/checkout/orders/" + encodeURIComponent(order.provider_order_id), {
        headers: { "Authorization": "Bearer " + token },
      });
      if (!detailsResponse.ok) throw new Error("paypal_capture_failed");
      paypalOrder = await detailsResponse.json();
    }

    if (paypalOrder.status !== "COMPLETED") return json({ error: "paypal_payment_not_completed" }, 409);
    const units = Array.isArray(paypalOrder.purchase_units) ? paypalOrder.purchase_units as Record<string, unknown>[] : [];
    const unit = units[0];
    const payments = unit && typeof unit.payments === "object" ? unit.payments as Record<string, unknown> : null;
    const captures = payments && Array.isArray(payments.captures) ? payments.captures as Record<string, unknown>[] : [];
    const capture = captures[0];
    const amount = capture && typeof capture.amount === "object" ? capture.amount as Record<string, unknown> : null;
    const captureId = capture && typeof capture.id === "string" ? capture.id : "";
    const customId = unit && typeof unit.custom_id === "string" ? unit.custom_id : "";
    const receivedMinor = amount && typeof amount.value === "string" ? Math.round(Number(amount.value) * 100) : -1;
    const receivedCurrency = amount && typeof amount.currency_code === "string" ? amount.currency_code.toUpperCase() : "";
    if (!captureId || customId !== order.id || receivedMinor !== order.amount_minor || receivedCurrency !== String(order.currency).trim().toUpperCase()) {
      return json({ error: "paypal_payment_verification_mismatch" }, 409);
    }

    const { data: settled, error: settleError } = await admin.rpc("buildora_settle_paypal_order", {
      p_order_id: order.id,
      p_provider_order_id: order.provider_order_id,
      p_capture_id: captureId,
      p_amount_minor: receivedMinor,
      p_currency: receivedCurrency,
    });
    if (settleError || !settled?.settled) return json({ error: "payment_settlement_failed" }, 500);
    return json({ settled: true, already_settled: Boolean(settled.already_settled), order_id: order.id, purpose: order.purpose });
  } catch (error) {
    return json({ error: error instanceof Error ? error.message : "paypal_capture_failed" }, 502);
  }
});
