import { readPsd } from "ag-psd";
const ANON = process.env.SUPABASE_ANON_KEY ?? process.env.SUPABASE_PUBLISHABLE_KEY;
const r = await fetch(`${process.env.SUPABASE_URL}/auth/v1/token?grant_type=password`, {
  method: "POST", headers: { "content-type": "application/json", apikey: ANON },
  body: JSON.stringify({ email: "test@loomic.dev", password: process.env.TEST_ACCOUNT_PASSWORD }),
});
const token = (await r.json()).access_token;
const H = { authorization: `Bearer ${token}` };
const res = await fetch("http://127.0.0.1:3002/api/canvases/8064b7be-cdd9-4764-98d2-f7567194942b/export/psd?compress=1", { method: "POST", headers: H });
const buf = Buffer.from(await res.arrayBuffer());
console.log("status", res.status, "bytes", buf.length);
console.log("text层", res.headers.get("x-text-layers"), "| 带位图兜底", res.headers.get("x-text-rasters"),
  "| image层", res.headers.get("x-image-layers"), "| shape层", res.headers.get("x-shape-layers"));
const psd = readPsd(buf, { skipLayerImageData: false, skipThumbnail: true });
type Layer = { name?: string; text?: { text?: string }; imageData?: { width: number; height: number; data: Uint8ClampedArray } };
const walk = (layers: Layer[]): Layer[] => layers.flatMap((l) => [l, ...walk(((l as unknown as { children?: Layer[] }).children) ?? [])]);
const all = walk((psd.children ?? []) as Layer[]);
for (const l of all.filter((l) => l.text)) {
  const img = l.imageData;
  console.log(`文字层「${l.name}」 文字=${JSON.stringify(l.text?.text?.slice(0, 20))} 位图=${img ? img.width + "x" + img.height + " 非空像素=" + img.data.filter((v, i) => i % 4 === 3 && v > 0).length : "无"}`);
}
