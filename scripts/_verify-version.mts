import { readFileSync } from "node:fs";
const env: Record<string,string> = Object.fromEntries(readFileSync(new URL("../.env.local", import.meta.url),"utf8").split(/\r?\n/).map(l=>l.match(/^([A-Z0-9_]+)\s*=\s*(.*)$/)).filter((m): m is RegExpMatchArray => !!m).map(m=>[m[1],m[2].replace(/^["']|["']$/g,"")]));
const { access_token } = await (await fetch(`${env.NEXT_PUBLIC_SUPABASE_URL}/auth/v1/token?grant_type=password`,{method:"POST",headers:{apikey:env.NEXT_PUBLIC_SUPABASE_ANON_KEY,"content-type":"application/json"},body:JSON.stringify({email:env.TEST_ACCOUNT_EMAIL,password:env.TEST_ACCOUNT_PASSWORD})})).json();
const H = { authorization: `Bearer ${access_token}` };
const canvasId = "b1f8fb94-0cd6-4efa-9f72-1ff69db6268b";
const r = await fetch(`http://127.0.0.1:8080/api/canvases/${canvasId}/version`, { headers: H });
const t0 = Date.now();
const body = await r.json().catch(()=>null);
console.log("status", r.status, `${Date.now()-t0}ms`, JSON.stringify(body));
// 未鉴权应 401
const r2 = await fetch(`http://127.0.0.1:8080/api/canvases/${canvasId}/version`);
console.log("无 token:", r2.status);
