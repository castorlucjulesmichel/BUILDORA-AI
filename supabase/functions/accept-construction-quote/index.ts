import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
const cors={ "Access-Control-Allow-Origin":"*", "Access-Control-Allow-Headers":"authorization, x-client-info, apikey, content-type", "Access-Control-Allow-Methods":"POST, OPTIONS", "Content-Type":"application/json" };
const reply=(data:unknown,status=200)=>new Response(JSON.stringify(data),{status,headers:cors});
Deno.serve(async(req)=>{
 if(req.method==="OPTIONS")return new Response("ok",{headers:cors});
 if(req.method!=="POST")return reply({error:"method_not_allowed"},405);
 const auth=req.headers.get("Authorization")||"";
 if(!auth.startsWith("Bearer "))return reply({error:"authentication_required"},401);
 const url=Deno.env.get("SUPABASE_URL"),anon=Deno.env.get("SUPABASE_ANON_KEY"),service=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
 if(!url||!anon||!service)return reply({error:"server_not_configured"},503);
 const userClient=createClient(url,anon,{auth:{persistSession:false,autoRefreshToken:false}});
 const {data:{user},error:authError}=await userClient.auth.getUser(auth.slice(7));
 if(authError||!user)return reply({error:"invalid_session"},401);
 let body:Record<string,unknown>;try{body=await req.json()}catch{return reply({error:"invalid_json"},400)}
 const quoteId=typeof body.quote_id==="string"?body.quote_id:"";
 if(!quoteId)return reply({error:"quote_id_required"},400);
 const db=createClient(url,service,{auth:{persistSession:false,autoRefreshToken:false}});
 const {data:quote,error}=await db.from("construction_quotes").select("id,request_id,owner_id,status,amount_minor,currency")
   .eq("id",quoteId).eq("owner_id",user.id).maybeSingle();
 if(error||!quote)return reply({error:"quote_not_found"},404);
 if(quote.status!=="offered")return reply({error:"quote_not_available"},409);
 const {data:updated,error:updateError}=await db.from("construction_quotes").update({status:"accepted",accepted_at:new Date().toISOString()})
   .eq("id",quote.id).eq("owner_id",user.id).eq("status","offered").select("id").maybeSingle();
 if(updateError||!updated)return reply({error:"quote_accept_failed"},409);
 await db.from("construction_quote_requests").update({status:"accepted"}).eq("id",quote.request_id).eq("owner_id",user.id);
 return reply({accepted:true,quote_id:quote.id,amount_minor:quote.amount_minor,currency:quote.currency});
});
