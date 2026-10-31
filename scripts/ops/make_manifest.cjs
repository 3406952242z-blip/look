// Generate sha256 manifest of the deliverables folder (skip big/installer dirs)
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const ROOT = "D:/aaaaaa/Hermes产出地";
const out = [];
function walk(dir) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, e.name);
    if (e.isDirectory()) {
      if (e.name === "安装包" || e.name.startsWith(".")) continue;
      walk(full);
    } else {
      const stat = fs.statSync(full);
      if (stat.size > 50 * 1024 * 1024) continue;
      const sha = crypto
        .createHash("sha256")
        .update(fs.readFileSync(full))
        .digest("hex");
      const rel = path.relative(ROOT, full).split(path.sep).join("/");
      out.push(`${sha}  ${rel}`);
    }
  }
}
walk(ROOT);
fs.writeFileSync(
  "C:/Users/ZGC/AppData/Local/hermes/cache/scratch/sha256-local-manifest.txt",
  out.join("\n") + "\n",
);
console.log("manifest entries:", out.length);
