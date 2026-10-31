const ANON = process.env.SUPABASE_ANON_KEY ?? process.env.SUPABASE_PUBLISHABLE_KEY;
const r = await fetch(`${process.env.SUPABASE_URL}/auth/v1/token?grant_type=password`, {
  method: "POST", headers: { "content-type": "application/json", apikey: ANON },
  body: JSON.stringify({ email: "test@loomic.dev", password: process.env.TEST_ACCOUNT_PASSWORD }),
});
const token = (await r.json()).access_token;
for (const base of ["http://127.0.0.1:3002", "http://127.0.0.1:8080", "http://172.29.214.17:8080"]) {
  const t0 = Date.now();
  try {
    const res = await fetch(`${base}/api/canvases/8064b7be-cdd9-4764-98d2-f7567194942b`, { headers: { authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(20000) });
    const j = await res.json();
    console.log(base, res.status, Date.now() - t0 + "ms", "elements", j?.canvas?.content?.elements?.length);
  } catch (e) {
    console.log(base, "FAIL", Date.now() - t0 + "ms", String(e).slice(0, 60));
  }
}
