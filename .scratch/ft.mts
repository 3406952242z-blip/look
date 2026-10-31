import { loadFontFile, sanitizeFamily } from "../apps/server/src/features/fonts/font-file.js";
console.log("sanitize:", JSON.stringify(sanitizeFamily("Noto Sans SC")));
const cssRes = await fetch("https://fonts.googleapis.com/css2?family=Noto+Sans+SC:wght@400", {
  headers: { "user-agent": "Mozilla/5.0 (Windows NT 5.1; rv:6.0) Gecko/20110814 Firefox/6.0" },
});
console.log("css status:", cssRes.status);
const css = await cssRes.text();
const m = /\(\s*(https:[^)]+\.(?:ttf|otf))\s*\)/.exec(css);
console.log("url match:", m?.[1]?.slice(0, 90) ?? "NO MATCH");
console.log("css head:", css.slice(0, 160).replace(/\n/g, " "));
const f = await loadFontFile("Noto Sans SC", 400);
console.log("font bytes:", f ? f.data.length : null);
