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
  const [packages,operations,plans,payments,subscriptions,tariffs,quoteRequests,contractEvents,changeRequests,quotes]=await Promise.all([
   db.from("credit_packages").select("id,code,name,credits,price_minor,currency,enabled,sort_order").order("sort_order"),
   db.from("build_operation_prices").select("operation_code,credit_cost,enabled").order("operation_code"),
   db.from("app_admin_plans").select("code,name,monthly_price_minor,currency,enabled,sort_order").order("sort_order"),
   db.from("payment_orders").select("id,purpose,amount_minor,currency,status,created_at,owner_id").order("created_at",{ascending:false}).limit(100),
   db.from("app_subscriptions").select("project_id,owner_id,status,plan_code,amount_minor,currency,current_period_end").order("updated_at",{ascending:false}).limit(100),
   db.from("construction_tariffs").select("code,label,description,price_minor,enabled,sort_order").order("sort_order"),
   db.from("construction_quote_requests").select("id,owner_id,project_id,project_name,description,requested_features,status,created_at").order("created_at",{ascending:false}).limit(100),
   db.from("construction_contract_events").select("id,quote_id,owner_id,stage,title,details,created_at").order("created_at",{ascending:false}).limit(200),
   db.from("construction_quote_change_requests").select("id,quote_id,owner_id,description,in_scope,status,created_at").order("created_at",{ascending:false}).limit(200),
   db.from("construction_quotes").select("id,request_id,owner_id,amount_minor,currency,status,scope_of_work,exclusions").order("created_at",{ascending:false}).limit(100)
  ]);
  if(packages.error||operations.error||plans.error||payments.error||subscriptions.error||tariffs.error||quoteRequests.error||contractEvents.error||changeRequests.error||quotes.error) return reply({error:"admin_data_unavailable"},500);
  return reply({credit_packages:packages.data??[],operation_prices:operations.data??[],app_admin_plans:plans.data??[],payment_orders:payments.data??[],app_subscriptions:subscriptions.data??[],construction_tariffs:tariffs.data??[],construction_quote_requests:quoteRequests.data??[],construction_contract_events:contractEvents.data??[],construction_quote_change_requests:changeRequests.data??[],construction_quotes:quotes.data??[]});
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
 if(body.action==="save_construction_tariff"){
  const {code,label,description,price_minor,enabled,sort_order}=body;
  if(!codeOK(code)||!nameOK(label)||!nameOK(description)||!Number.isInteger(price_minor)||Number(price_minor)<0||typeof enabled!=="boolean"||!Number.isInteger(sort_order))return reply({error:"invalid_construction_tariff"},400);
  const {error}=await db.from("construction_tariffs").upsert({code,label,description,price_minor,enabled,sort_order,updated_by:authData.user.id},{onConflict:"code"});
  if(error)return reply({error:"construction_tariff_save_failed"},500);return reply({saved:true});
 }
 if(body.action==="create_construction_quote"){
  const {request_id,tariff_codes,scope_of_work,exclusions}=body;
  if(typeof request_id!=="string"||!Array.isArray(tariff_codes)||!tariff_codes.length||tariff_codes.some((x)=>typeof x!=="string")||typeof scope_of_work!=="string"||scope_of_work.trim().length<30||scope_of_work.length>12000||typeof exclusions!=="string")return reply({error:"invalid_construction_quote"},400);
  const {data:request,error:requestError}=await db.from("construction_quote_requests").select("id,owner_id,status").eq("id",request_id).maybeSingle();
  if(requestError||!request||request.status!=="submitted")return reply({error:"quote_request_unavailable"},404);
  const {data:items,error:itemsError}=await db.from("construction_tariffs").select("code,label,price_minor").in("code",tariff_codes).eq("enabled",true);
  if(itemsError||!items||items.length!==new Set(tariff_codes).size)return reply({error:"tariff_selection_invalid"},400);
  const amount_minor=items.reduce((sum,item)=>sum+item.price_minor,0);
  if(amount_minor<100000||amount_minor>1500000)return reply({error:"quote_outside_approved_range",minimum_usd:1000,maximum_usd:15000},400);
  const snapshot=items.map(item=>({code:item.code,label:item.label,price_minor:item.price_minor}));
  const {data:quote,error:quoteError}=await db.from("construction_quotes").insert({request_id,owner_id:request.owner_id,amount_minor,currency:"USD",scope_of_work:scope_of_work.trim(),exclusions:exclusions.trim(),tariff_snapshot:snapshot,status:"offered"}).select("id,amount_minor,currency").single();
  if(quoteError||!quote)return reply({error:"construction_quote_create_failed"},500);
  const {error:updateError}=await db.from("construction_quote_requests").update({status:"quoted"}).eq("id",request_id);
  if(updateError)return reply({error:"construction_quote_request_update_failed"},500);
  return reply({saved:true,quote});
 }
 if(body.action==="add_contract_event"){
  const {quote_id,stage,title,details}=body;
  const stages=["building","testing","completed","paused"];
  if(typeof quote_id!=="string"||typeof stage!=="string"||!stages.includes(stage)||typeof title!=="string"||title.trim().length<3||title.length>160||typeof details!=="string"||details.length>5000)return reply({error:"invalid_contract_event"},400);
  const {data:quote,error:qError}=await db.from("construction_quotes").select("id,owner_id,status,request_id").eq("id",quote_id).maybeSingle();
  if(qError||!quote||!["paid","building","testing"].includes(quote.status))return reply({error:"contract_not_active"},404);
  const {data:event,error}=await db.from("construction_contract_events").insert({quote_id,owner_id:quote.owner_id,stage,title:title.trim(),details:details.trim()}).select("id").single();
  if(error||!event)return reply({error:"contract_event_save_failed"},500);
  const quoteStatus=stage==="paused"?"building":stage;
  await db.from("construction_quotes").update({status:quoteStatus}).eq("id",quote_id);
  await db.from("construction_quote_requests").update({status:quoteStatus}).eq("id",quote.request_id);
  if(stage!=="paused")await db.from("projects").update({status:stage==="completed"?"ready":"building"}).eq("owner_id",quote.owner_id).eq("id",(await db.from("construction_quote_requests").select("project_id").eq("id",quote.request_id).single()).data?.project_id);
  return reply({saved:true,event_id:event.id});
 }
 if(body.action==="resolve_change_request"){
  const {change_request_id,status,in_scope}=body;
  if(typeof change_request_id!=="string"||typeof status!=="string"||!["included","new_quote_required","rejected"].includes(status)||typeof in_scope!=="boolean")return reply({error:"invalid_change_request_resolution"},400);
  const {error}=await db.from("construction_quote_change_requests").update({status,in_scope}).eq("id",change_request_id);
  if(error)return reply({error:"change_request_update_failed"},500);return reply({saved:true});
 }
 if(body.action==="save_app_plan"){
  const {code,name,monthly_price_minor,currency,enabled,sort_order}=body;
  if(!codeOK(code)||!nameOK(name)||!Number.isInteger(monthly_price_minor)||Number(monthly_price_minor)<=0||!currencyOK(currency)||typeof enabled!=="boolean"||!Number.isInteger(sort_order))return reply({error:"invalid_app_plan"},400);
  const {error}=await db.from("app_admin_plans").upsert({code,name,monthly_price_minor,currency,enabled,sort_order},{onConflict:"code"});
  if(error)return reply({error:"app_plan_save_failed"},500); return reply({saved:true});
 }
 return reply({error:"unknown_action"},400);
});
