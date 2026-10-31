// Create public deliverables bucket + upload the Hermes output folder.
const fs = require("fs");
const path = require("path");
const env = fs.readFileSync("D:/aaaaaa/Loomic/.env.local", "utf8");
const pick = (k) =>
  (env.match(new RegExp("^" + k + "=(.*)$", "m")) || [])[1]?.trim();
const S = pick("SUPABASE_SERVICE_ROLE_KEY");
const REF = "tkzsqxtxjncjeenwoyrv";
const H = { apikey: S, Authorization: ["Bearer", S].join(" ") };
const ST = `https://${REF}.supabase.co/storage/v1`;
const PUBLIC = `https://${REF}.supabase.co/storage/v1/object/public/deliverables`;
const ROOT = "D:/aaaaaa/Hermes产出地";

const MIME = {
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".gif": "image/gif",
  ".mp4": "video/mp4",
  ".webm": "video/webm",
  ".mp3": "audio/mpeg",
  ".md": "text/markdown",
  ".txt": "text/plain",
  ".json": "application/json",
  ".pdf": "application/pdf",
};

(async () => {
  // 1) ensure bucket (public)
  const mk = await fetch(`${ST}/bucket`, {
    method: "POST",
    headers: { ...H, "Content-Type": "application/json" },
    body: JSON.stringify({
      id: "deliverables",
      name: "deliverables",
      public: true,
    }),
  });
  console.log(
    "bucket:",
    mk.status,
    mk.ok ? "created/exists" : (await mk.text()).slice(0, 120),
  );

  // 2) walk folder (skip dirs), upload files < 100MB
  const uploaded = [];
  const skipped = [];
  async function walk(dir) {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      // skip installer bundles (large binaries, not deliverables)
      if (entry.isDirectory()) {
        if (entry.name === "安装包" || entry.name.startsWith(".")) {
          skipped.push(entry.name + "/ (skipped dir)");
          continue;
        }
        await walk(full);
        continue;
      }
      const stat = fs.statSync(full);
      if (stat.size > 50 * 1024 * 1024) {
        skipped.push(entry.name + " (too big)");
        continue;
      }
      const rel = path.relative(ROOT, full).split(path.sep).join("/");
      const ext = path.extname(entry.name).toLowerCase();
      const mime = MIME[ext] || "application/octet-stream";
      const buf = fs.readFileSync(full);
      // Supabase storage rejects CJK object paths (400) — upload under an
      // ASCII hash name and keep the original path in the index list.
      const crypto = require("crypto");
      const asciiName =
        "d-" +
        crypto.createHash("sha1").update(rel).digest("hex").slice(0, 12) +
        (ext || "");
      // node fetch has no default timeout — a dropped cross-border packet
      // would hang the whole run. 90s per file + one retry.
      let up = null;
      for (let attempt = 0; attempt < 2 && !up?.ok; attempt++) {
        try {
          up = await fetch(`${ST}/object/deliverables/${asciiName}`, {
            method: "POST",
            headers: { ...H, "Content-Type": mime, "x-upsert": "true" },
            body: buf,
            signal: AbortSignal.timeout(90_000),
          });
        } catch (e) {
          console.log(`  net fail (${attempt + 1}) ${rel}: ${e.message}`);
        }
      }
      if (up?.ok) {
        uploaded.push(`${PUBLIC}/${asciiName}	${rel}`);
        console.log(`ok ${uploaded.length} ${rel}`);
      } else {
        skipped.push(`${rel}: ${up?.status ?? "net-error"}`);
        console.log(`skip ${rel}: ${up?.status ?? "net-error"}`);
      }
    }
  }
  if (fs.existsSync(ROOT)) {
    await walk(ROOT);
  } else {
    console.log("folder missing:", ROOT);
  }
  console.log(`uploaded ${uploaded.length}, skipped ${skipped.length}`);
  for (const u of uploaded.slice(0, 20)) console.log("  " + u);
  if (skipped.length)
    console.log("skipped:", JSON.stringify(skipped.slice(0, 5)));
  // write URL list for the docs
  fs.writeFileSync(
    "C:/Users/ZGC/AppData/Local/hermes/cache/scratch/deliverables-urls.txt",
    uploaded.join("\n"),
  );
})();
