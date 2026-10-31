const ANON = process.env.SUPABASE_ANON_KEY ?? process.env.SUPABASE_PUBLISHABLE_KEY;
const r = await fetch(`${process.env.SUPABASE_URL}/auth/v1/token?grant_type=password`, {
  method: "POST", headers: { "content-type": "application/json", apikey: ANON },
  body: JSON.stringify({ email: "test@loomic.dev", password: process.env.TEST_ACCOUNT_PASSWORD }),
});
const token = (await r.json()).access_token;
const H = { authorization: `Bearer ${token}` };
const proj = await (await fetch("http://127.0.0.1:3002/api/projects", { headers: H })).json();
for (const p of proj.projects.slice(0, 8)) {
  const id = p.primaryCanvas?.id; if (!id) continue;
  const c = await (await fetch(`http://127.0.0.1:3002/api/canvases/${id}`, { headers: H })).json();
  const els = c.canvas?.content?.elements ?? [];
  const texts = els.filter((e) => e.type === "text" && !e.isDeleted);
  if (!texts.length) continue;
  const fonts = [...new Set(texts.map((t) => `${t.fontFamily}|${t.fontSize}`))];
  console.log(p.name, "| canvas", id, "| 文字", texts.length, "| 字体", fonts.slice(0, 5).join(" , "));
  console.log("   样例:", JSON.stringify(texts[0].text).slice(0, 60));
}
