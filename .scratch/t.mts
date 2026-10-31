const ANON = process.env.SUPABASE_ANON_KEY ?? process.env.SUPABASE_PUBLISHABLE_KEY;
const r = await fetch(`${process.env.SUPABASE_URL}/auth/v1/token?grant_type=password`, {
  method: "POST", headers: { "content-type": "application/json", apikey: ANON },
  body: JSON.stringify({ email: "test@loomic.dev", password: process.env.TEST_ACCOUNT_PASSWORD }),
});
const token = (await r.json()).access_token;
const t0 = Date.now();
const res = await fetch("http://127.0.0.1:3002/api/canvases/8064b7be-cdd9-4764-98d2-f7567194942b", { headers: { authorization: `Bearer ${token}` } });
console.log("status", res.status, "ms", Date.now() - t0);
const j = await res.json().catch(() => null);
console.log("elements", j?.canvas?.content?.elements?.length);
