// Read-back verification: API list/detail/files/workspace + DB counts + agent-side loader.
import { createClient } from "@supabase/supabase-js";
import { loadWorkspaceSkills } from "../apps/server/src/agent/workspace-skills.ts";

const SERVER = "http://127.0.0.1:3002";
const URL_ = process.env.SUPABASE_URL;
const KEY = process.env.SUPABASE_ANON_KEY;
const anon = createClient(URL_, KEY, { auth: { persistSession: false } });
const svc = createClient(URL_, process.env.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } });

const { data: auth, error } = await anon.auth.signInWithPassword({ email: process.env.TEST_ACCOUNT_EMAIL, password: process.env.TEST_ACCOUNT_PASSWORD });
if (error) { console.log("auth fail", error.message); process.exit(1); }
const H = { Authorization: `Bearer ${auth.session.access_token}` };
const userClient = createClient(URL_, KEY, { auth: { persistSession: false }, global: { headers: { Authorization: `Bearer ${auth.session.access_token}` } } });

for (const t of ["skills", "skill_files", "workspace_skills"]) {
  const { count } = await svc.from(t).select("*", { count: "exact", head: true });
  console.log(`DB rows ${t} = ${count}`);
}

const list = await fetch(SERVER + "/api/skills", { headers: H });
const listJson = await list.json();
console.log(`\nGET /api/skills -> ${list.status}, ${listJson.skills.length} rows`);
for (const s of listJson.skills) console.log(`  ${s.slug.padEnd(18)} cat=${s.category} src=${s.source} by=${s.author}`);

const detail = await fetch(`${SERVER}/api/skills/${listJson.skills[0].id}`, { headers: H });
const dj = await detail.json();
console.log(`\nGET /api/skills/:id -> ${detail.status}, name=${dj.skill.name}, skillContent=${dj.skill.skillContent.length} chars, files=${dj.skill.files.length}, license=${dj.skill.license}, sourceUrl=${dj.skill.sourceUrl}`);

for (const s of listJson.skills) {
  const f = await fetch(`${SERVER}/api/skills/${s.id}/files`, { headers: H });
  const fj = await f.json();
  const { count } = await svc.from("skill_files").select("*", { count: "exact", head: true }).eq("skill_id", s.id);
  console.log(`  /api/skills/${s.slug}/files -> ${f.status} api_files=${fj.files.length} db_files=${count} [${fj.files.map((x) => x.filePath).join(", ")}]`);
}

const ws = await fetch(SERVER + "/api/workspaces/skills", { headers: H });
const wj = await ws.json();
console.log(`\nGET /api/workspaces/skills -> ${ws.status}, rows=${wj.skills.length}, all enabled=${wj.skills.every((s) => s.enabled)}`);

const { data: canvas } = await svc.from("canvases").select("id,project_id").limit(1).single();
console.log(`\ncanvases row: ${canvas.id} project=${canvas.project_id}`);
const loaded = await loadWorkspaceSkills(userClient, canvas.id);
console.log(`loadWorkspaceSkills(canvas) -> ${loaded.length} entries (agent system-prompt "## Skills" would list ${loaded.length})`);
for (const e of loaded) {
  console.log(`  ${e.name.padEnd(18)} path=${e.path} content=${e.content.length}c files=${e.files.length} [${e.files.map((f) => f.path).join(", ")}]`);
}
const s = await svc.from("skills").select("name,slug,license,source_url,author,version").order("name");
console.log("\nDB skills:", JSON.stringify(s.data, null, 1));