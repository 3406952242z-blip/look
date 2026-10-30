import { readFileSync } from "node:fs";
const env: Record<string,string> = Object.fromEntries(readFileSync(new URL("../.env.local", import.meta.url),"utf8").split(/\r?\n/).map(l=>l.match(/^([A-Z0-9_]+)\s*=\s*(.*)$/)).filter((m): m is RegExpMatchArray => !!m).map(m=>[m[1],m[2].replace(/^["']|["']$/g,"")]));
const { access_token } = await (await fetch(`${env.NEXT_PUBLIC_SUPABASE_URL}/auth/v1/token?grant_type=password`,{method:"POST",headers:{apikey:env.NEXT_PUBLIC_SUPABASE_ANON_KEY,"content-type":"application/json"},body:JSON.stringify({email:env.TEST_ACCOUNT_EMAIL,password:env.TEST_ACCOUNT_PASSWORD})})).json();
const html = `<!doctype html><html><body><h1>QA</h1><p>${"x".repeat(60)}</p></body></html>`;
const res = await fetch("http://127.0.0.1:8080/api/decks",{method:"POST",headers:{authorization:`Bearer ${access_token}`,"content-type":"application/json"},body:JSON.stringify({name:"QA Deck",html})});
console.log("status", res.status);
console.log((await res.text()).slice(0, 400));
