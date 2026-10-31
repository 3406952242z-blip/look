import { rasterizeTextLayer } from "../apps/server/src/features/export/text-raster.js";
const r = await rasterizeTextLayer({
  text: "Delivery 2026 交付", fontSize: 40, color: "#1e1e1e", font: "MicrosoftYaHei",
  left: 0, top: 0, right: 460, bottom: 56,
});
console.log("raster:", r ? `${r.width}x${r.height} 不透明像素=${[...r.data].filter((v,i)=>i%4===3&&v>0).length}` : "null");
