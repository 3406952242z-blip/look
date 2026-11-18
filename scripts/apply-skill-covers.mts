// 把 .scratch/covers/<slug>.png 压成 800x600 webp，落到本地 storage，
// 再把 cover_url 写回 skills 表。
//
// cover_url 存「浏览器相对路径」，云端 Supabase 和本地网关都能用：
//   /storage/v1/object/public/project-assets/skills/<slug>.webp
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import sharp from "sharp";
import pg from "pg";

const ROOT = path.resolve(import.meta.dirname, "..");
const SRC = path.join(ROOT, ".scratch", "covers");
const DATA = path.join(os.homedir(), "AppData", "Roaming", "Look", "data");
const DEST = path.join(DATA, "storage", "project-assets", "skills");

fs.mkdirSync(DEST, { recursive: true });

const files = fs.readdirSync(SRC).filter((f) => f.endsWith(".png"));
console.log(`源文件 ${files.length} 张`);

const written = [];
for (const file of files) {
  const slug = path.basename(file, ".png");
  const out = path.join(DEST, `${slug}.webp`);
  const info = await sharp(path.join(SRC, file))
    .resize(800, 600, { fit: "cover" })
    .webp({ quality: 82 })
    .toFile(out);
  written.push({ slug, kb: Math.round(info.size / 1024) });
}
console.log(
  `已转换 ${written.length} 张 → ${DEST}`,
  written.slice(0, 3).map((w) => `${w.slug} ${w.kb}KB`).join(", "),
);

const cfg = JSON.parse(
  fs.readFileSync(path.join(DATA, "local-config.json"), "utf8"),
);
const c = new pg.Client({
  host: "127.0.0.1",
  port: 5433,
  user: "postgres",
  database: "look_local",
  password: cfg.dbPassword,
});
await c.connect();
let updated = 0;
for (const { slug } of written) {
  // 版本号取源 png 的 mtime，重新生成同名封面后浏览器/Electron 不会拿旧缓存
  const stamp = Math.round(
    fs.statSync(path.join(SRC, `${slug}.png`)).mtimeMs / 1000,
  );
  const url = `/storage/v1/object/public/project-assets/skills/${slug}.webp?v=${stamp}`;
  const r = await c.query("update skills set cover_url = $1 where slug = $2", [
    url,
    slug,
  ]);
  updated += r.rowCount ?? 0;
}
const { rows } = await c.query(
  "select count(*)::int as with_cover, (select count(*)::int from skills) as total from skills where cover_url is not null",
);
console.log("cover_url 已写回:", updated, "| 库中", rows[0]);
await c.end();