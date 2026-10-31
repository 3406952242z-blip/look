const UA = "Mozilla/5.0 (Windows NT 5.1; rv:6.0) Gecko/20110814 Firefox/6.0";
for (const ua of [UA, "Mozilla/5.0 (Windows NT 5.1)"]) {
  const r = await fetch("https://fonts.googleapis.com/css2?family=Noto+Sans+SC:wght@400", { headers: { "user-agent": ua } });
  const css = await r.text();
  const src = /src:[^;]+;/.exec(css)?.[0] ?? "none";
  console.log("UA:", ua.slice(-20), "| faces:", (css.match(/@font-face/g) ?? []).length, "|", src.slice(0, 120));
}
