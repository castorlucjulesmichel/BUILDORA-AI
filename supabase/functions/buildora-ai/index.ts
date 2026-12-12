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


function buildTemplate(name: string, prompt: string) {
 const safeName=name.replace(/[<>]/g, '').slice(0,120);
 const safePrompt=prompt.replace(/[<>]/g, '').slice(0,1000);
 const social=/facebook|social|réseau|reseau|communauté|community|publication|amis/i.test(prompt);
 const learning=/learn|learna|école|ecole|cours|formation|education|éducation|quiz/i.test(prompt);
 const shop=/market|marché|marche|commerce|boutique|e-commerce|ecommerce|shop|vente|produit/i.test(prompt);
 const kind=social?'Réseau social':learning?'Plateforme éducative':shop?'Marché international':'Application professionnelle';
 const features=social?'<section><h2>Fil d’actualité</h2><textarea id="post" placeholder="Quoi de neuf ?"></textarea><button onclick="addPost()">Publier</button><div id="feed"></div></section>':learning?'<section><h2>Mes formations</h2><article><h3>Compétences numériques</h3><p>Leçons et progression.</p><button onclick="alert(\'Cours sélectionné\')">Commencer</button></article><article><h3>Entrepreneuriat</h3><p>Apprendre à créer un projet.</p></article><section><h2>Quiz</h2><p>Quel choix protège un compte ?</p><button onclick="document.getElementById(\'result\').textContent=\'Bonne réponse\'">Mot de passe unique et fort</button><p id="result"></p></section>':shop?'<section><h2>Produits du marché</h2><article><h3>Accessoires</h3><p>À partir de $19</p><button onclick="addCart(\'Accessoires\')">Ajouter au panier</button></article><article><h3>Ressources numériques</h3><p>À partir de $9</p><button onclick="addCart(\'Ressources numériques\')">Ajouter au panier</button></article><p id="cart"></p></section>':'<section><h2>Services</h2><article><h3>Présentation</h3><p>Présentez votre activité et vos services.</p></article><article><h3>Contact</h3><input placeholder="Nom"><input placeholder="E-mail"><textarea placeholder="Message"></textarea></article></section>';
 const js=social?"function addPost(){var t=document.getElementById('post').value;if(!t)return;var a=JSON.parse(localStorage.getItem('bposts')||'[]');a.unshift(t);localStorage.setItem('bposts',JSON.stringify(a));draw()}function draw(){var a=JSON.parse(localStorage.getItem('bposts')||'[]');document.getElementById('feed').innerHTML=a.map(x=>'<article><p>'+x.replace(/[<>]/g,'')+'</p><button onclick=\\\"this.textContent=\\\\'Aimé\\\\'\\\">J’aime</button></article>').join('')}draw();":shop?"var cart=[];function addCart(x){cart.push(x);document.getElementById('cart').textContent='Panier : '+cart.join(', ')}":"";
 return '<!doctype html><html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>'+safeName+'</title><style>body{font:16px Arial;margin:0;background:#f3f5fb;color:#18213a}.top{background:#151d42;color:white;padding:22px}.wrap{max-width:900px;margin:auto;padding:24px}.hero,section,article{background:white;border-radius:14px;padding:20px;margin:14px 0}.hero{background:linear-gradient(120deg,#27316f,#6556d8);color:white}button{background:#5c50d6;color:white;border:0;border-radius:8px;padding:11px;margin:5px}input,textarea{display:block;width:95%;padding:12px;margin:8px 0;border:1px solid #ddd;border-radius:8px}.cards{display:grid;grid-template-columns:repeat(auto-fit,minmax(220px,1fr));gap:12px}</style></head><body><header class="top"><b>'+safeName+'</b></header><main class="wrap"><div class="hero"><h1>'+kind+'</h1><p>'+safePrompt+'</p></div>'+features+'</main><footer style="text-align:center;padding:20px">Prototype BUILDORA · Démonstration locale</footer><script>'+js+'</script></body></html>';
}

async function generateWithGemini(project: {name: string; description?: string | null; preferred_language?: string | null; target_platforms?: unknown}, prompt: string, mode: string, currentCode: string) {
  const apiKey = Deno.env.get("GEMINI_API_KEY");
  if (!apiKey) throw new Error("gemini_api_key_missing");
  const instruction = [
    "You are BUILDORA AI, a senior full-stack application generator.",
    "Create a useful, runnable application implementation, not a mockup description.",
    "Return ONLY a valid JSON object containing a files array. Each array item must have path and content string fields. No markdown fences.",
    "Generate between 1 and 40 files. ALWAYS include a complete runnable index.html as the application entry point, plus any required CSS, JS, and supporting files.",
    "Use relative paths only. Keep secrets out of generated client files.",
    "Use accessible responsive UI, clean maintainable code, and real working interactions.",
    "Do not claim integrations, payments, authentication, database, or security features are connected unless their implementation and configuration are included.",
    "Project name: " + project.name,
    "Project description: " + (project.description ?? ""),
    "Preferred language: " + (project.preferred_language ?? "French"),
    "Target platforms: " + JSON.stringify(project.target_platforms ?? []),
    "Operation: " + mode,
    "User request: " + prompt,
    mode === "modify" && currentCode ? "Current project code to modify:\n" + currentCode : "Create the project from the request."
  ].join("\n\n");
  const response = await fetch("https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent", {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-goog-api-key": apiKey },
    body: JSON.stringify({
      contents: [{ role: "user", parts: [{ text: instruction }] }],
      generationConfig: {
        temperature: 0.2,
        responseMimeType: "application/json",
        responseSchema: {
          type: "OBJECT",
          properties: {
            files: {
              type: "ARRAY",
              items: {
                type: "OBJECT",
                properties: { path: { type: "STRING" }, content: { type: "STRING" } },
                required: ["path", "content"]
              }
            }
          },
          required: ["files"]
        }
      }
    }),
  });
  const result = await response.json();
  if (!response.ok) {
    const status = response.status;
    if (status === 400 || status === 403) throw new Error("gemini_request_rejected_" + status);
    if (status === 429) throw new Error("gemini_rate_limit");
    throw new Error("gemini_api_error_" + status);
  }
  const text = result?.candidates?.[0]?.content?.parts?.map((p: {text?: string}) => p.text ?? "").join("");
  if (!text) throw new Error("gemini_empty_response");
  let parsed: unknown;
  try { parsed = JSON.parse(text); } catch { throw new Error("gemini_invalid_json"); }
  return safeFiles(parsed);
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ error: "method_not_allowed" }, 405);
  const authorization = req.headers.get("Authorization");
  if (!authorization?.startsWith("Bearer ")) return json({ error: "authentication_required" }, 401);

  const url = Deno.env.get("SUPABASE_URL");
  const anon = Deno.env.get("SUPABASE_ANON_KEY");
  const service = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!url || !anon || !service) return json({ error: "backend_not_configured" }, 503);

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
    const files = await generateWithGemini(project, prompt, mode, currentCode);

    const { data: latest } = await admin.from("project_versions").select("version_number")
      .eq("project_id", projectId).order("version_number", { ascending: false }).limit(1).maybeSingle();
    const versionNumber = (latest?.version_number ?? 0) + 1;
    const { data: version, error: versionError } = await admin.from("project_versions").insert({
      project_id: projectId, version_number: versionNumber,
       label: mode === "modify" ? "Modification IA " + versionNumber : "Génération IA " + versionNumber,
      source_manifest: { generator: "gemini", model: "gemini-2.5-flash", files: files.map((f) => f.path) },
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
    return json({ task_id: taskId, version_id: version.id, version_number: versionNumber, files: saved, status: "succeeded", generator: "gemini-2.5-flash" });
  } catch (error) {
    const message = error instanceof Error ? error.message : "generation_failed";
    await admin.rpc("buildora_refund_failed_task", {
      p_task_id: taskId, p_error_code: "ai_generation_failed", p_error_message: message,
    });
    return json({ error: message, task_id: taskId, billing: "forfait" }, 502);
  }
});
