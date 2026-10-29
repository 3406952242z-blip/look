import { readFileSync } from "node:fs";
import { renderMemories, mapMemoryRow } from "../apps/server/src/features/memory/memory-service.js";

const env = Object.fromEntries(
  readFileSync(new URL("../.env.local", import.meta.url), "utf8")
    .split(/\r?\n/)
    .map((l) => l.match(/^([A-Z0-9_]+)\s*=\s*(.*)$/))
    .filter((m) => m !== null)
    .map((m) => [m[1], m[2].replace(/^["']|["']$/g, "")]),
);
const H = { apikey: env.SUPABASE_SERVICE_ROLE_KEY, authorization: `Bearer ${env.SUPABASE_SERVICE_ROLE_KEY}` };
const rows = await (
  await fetch(`${env.NEXT_PUBLIC_SUPABASE_URL}/rest/v1/agent_memories?select=*&order=updated_at.desc`, { headers: H })
).json();
const mems = rows.map(mapMemoryRow);
console.log("rows:", mems.length, "| enabled:", mems.filter((m) => m.enabled).length);
console.log("--- 注入块 ---");
console.log(renderMemories(mems, null));
