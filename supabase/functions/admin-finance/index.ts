import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
const cors = { "Access-Control-Allow-Origin":"*", "Access-Control-Allow-Headers":"authorization, x-client-info, apikey, content-type", "Access-Control-Allow-Methods":"GET, POST, OPTIONS", "Content-Type":"application/json" };
const reply=(body:unknown,status=200)=>new Response(JSON.stringify(body),{status,headers:cors});
Deno.serve(async(req:Request)=>{
 if(req.method==="OPTIONS") return new Response("ok",{headers:cors});
 if(!["GET","POST"].includes(req.method)) return reply({error:"method_not_allowed"},405);
 const authorization=req.headers.get("Authorization")||"";
 if(!authorization.startsWith("Bearer ")) return reply({error:"authentication_required"},401);
 const url=Deno.env.get("SUPABASE_URL"), anon=Deno.env.get("SUPABASE_ANON_KEY"), service=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
 if(!url||!anon||!service) return reply({error:"server_not_configured"},503);
 const authClient=createClient(url,anon,{auth:{persistSession:false,autoRefreshToken:false}});
 const {data:authData,error:authError}=await authClient.auth.getUser(authorization.slice(7));
 if(authError||!authData.user) return reply({error:"invalid_session"},401);
 const db=createClient(url,service,{auth:{persistSession:false,autoRefreshToken:false}});
 const {data:profile,error:profileError}=await db.from("profiles").select("role").eq("id",authData.user.id).maybeSingle();
 if(profileError) return reply({error:"admin_check_failed"},500);
 if(profile?.role!=="admin") return reply({error:"admin_access_required"},403);
 if(req.method==="GET"){
  const [packages,operations,plans,payments,subscriptions]=await Promise.all([
   db.from("credit_packages").select("id,code,name,credits,price_minor,currency,enabled,sort_order").order("sort_order"),
   db.from("build_operation_prices").select("operation_code,credit_cost,enabled").order("operation_code"),
   db.from("app_admin_plans").select("code,name,monthly_price_minor,currency,enabled,sort_order").order("sort_order"),
   db.from("payment_orders").select("id,purpose,amount_minor,currency,status,created_at,owner_id").order("created_at",{ascending:false}).limit(100),
   db.from("app_subscriptions").select("project_id,owner_id,status,plan_code,amount_minor,currency,current_period_end").order("updated_at",{ascending:false}).limit(100)
  ]);
  if(packages.error||operations.error||plans.error||payments.error||subscriptions.error) return reply({error:"admin_data_unavailable"},500);
  return reply({credit_packages:packages.data??[],operation_prices:operations.data??[],app_admin_plans:plans.data??[],payment_orders:payments.data??[],app_subscriptions:subscriptions.data??[]});
 }
 let body:Record<string,unknown>; try{body=await req.json()}catch{return reply({error:"invalid_json"},400)}
 const codeOK=(v:unknown)=>typeof v==="string"&&/^[a-z0-9_-]{2,40}$/.test(v);
 const currencyOK=(v:unknown)=>typeof v==="string"&&/^[A-Z]{3}$/.test(v);
 const nameOK=(v:unknown)=>v!==null&&typeof v==="object"&&!Array.isArray(v);
 if(body.action==="save_credit_package"){
  const {code,name,credits,price_minor,currency,enabled,sort_order}=body;
  if(!codeOK(code)||!nameOK(name)||!Number.isInteger(credits)||Number(credits)<=0||!Number.isInteger(price_minor)||Number(price_minor)<=0||!currencyOK(currency)||typeof enabled!=="boolean"||!Number.isInteger(sort_order)) return reply({error:"invalid_credit_package"},400);
  const {error}=await db.from("credit_packages").upsert({code,name,credits,price_minor,currency,enabled,sort_order},{onConflict:"code"});
  if(error)return reply({error:"credit_package_save_failed"},500); return reply({saved:true});
 }
 if(body.action==="save_operation_price"){
  const {operation_code,credit_cost,enabled}=body, allowed=["generate","modify","test","repair","web_build","android_build","deploy"];
  if(typeof operation_code!=="string"||!allowed.includes(operation_code)||!Number.isInteger(credit_cost)||Number(credit_cost)<0||typeof enabled!=="boolean")return reply({error:"invalid_operation_price"},400);
  const {error}=await db.from("build_operation_prices").upsert({operation_code,credit_cost,enabled,updated_by:authData.user.id},{onConflict:"operation_code"});
  if(error)return reply({error:"operation_price_save_failed"},500); return reply({saved:true});
 }
 if(body.action==="save_app_plan"){
  const {code,name,monthly_price_minor,currency,enabled,sort_order}=body;
  if(!codeOK(code)||!nameOK(name)||!Number.isInteger(monthly_price_minor)||Number(monthly_price_minor)<=0||!currencyOK(currency)||typeof enabled!=="boolean"||!Number.isInteger(sort_order))return reply({error:"invalid_app_plan"},400);
  const {error}=await db.from("app_admin_plans").upsert({code,name,monthly_price_minor,currency,enabled,sort_order},{onConflict:"code"});
  if(error)return reply({error:"app_plan_save_failed"},500); return reply({saved:true});
 }
 return reply({error:"unknown_action"},400);
});
