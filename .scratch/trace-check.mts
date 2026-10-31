const ANON = process.env.SUPABASE_ANON_KEY ?? process.env.SUPABASE_PUBLISHABLE_KEY;
const r = await fetch(`${process.env.SUPABASE_URL}/auth/v1/token?grant_type=password`, {
  method: "POST", headers: { "content-type": "application/json", apikey: ANON },
  body: JSON.stringify({ email: "test@loomic.dev", password: process.env.TEST_ACCOUNT_PASSWORD }),
});
const token = (await r.json()).access_token;
const res = await fetch("http://127.0.0.1:3002/api/canvases/8064b7be-cdd9-4764-98d2-f7567194942b/trace", {
  method: "POST",
  headers: { "content-type": "application/json", authorization: `Bearer ${token}` },
  body: JSON.stringify({ elementId: "zg2v8qi654mlxxzynacw", maxColors: 12 }),
});
const body = await res.text();
console.log("status", res.status, "bytes", body.length);
console.log("paths", res.headers.get("x-trace-paths"), "colors", res.headers.get("x-trace-colors"), "kb", res.headers.get("x-trace-bytes"));
