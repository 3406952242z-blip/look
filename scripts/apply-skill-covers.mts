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
// 封面有两个来源，按可用性选：
//   1. .scratch/covers/<slug>.png —— 原图，质量最好（本机才有，.scratch 不入库）
//   2. apps/web/public/skill-covers/<slug>.webp —— 已入库的 800x600 规格
// 换设备拉下仓库后没有 .scratch，脚本会直接吃第 2 份，跑一次就恢复 storage + DB。
const SRC = path.join(ROOT, ".scratch", "covers");
const SRC_WEBP = path.join(ROOT, "apps", "web", "public", "skill-covers");
const DATA = path.join(os.homedir(), "AppData", "Roaming", "Look", "data");
const DEST = path.join(DATA, "storage", "project-assets", "skills");

fs.mkdirSync(DEST, { recursive: true });

const readDir = (dir: string, ext: string) =>
  fs.existsSync(dir) ? fs.readdirSync(dir).filter((f) => f.endsWith(ext)) : [];

const pngFiles = readDir(SRC, ".png");
const fromPng = pngFiles.length > 0;
const files = fromPng ? pngFiles : readDir(SRC_WEBP, ".webp");
if (files.length === 0) {
  console.error(`两张源都没有：${SRC} / ${SRC_WEBP}`);
  process.exit(1);
}
console.log(`源文件 ${files.length} 张（${fromPng ? ".scratch 原图" : "仓库内 webp"}）`);

const written = [];
for (const file of files) {
  const ext = fromPng ? ".png" : ".webp";
  const slug = path.basename(file, ext);
  const out = path.join(DEST, `${slug}.webp`);
  const input = path.join(fromPng ? SRC : SRC_WEBP, file);
  const info = fromPng
    ? await sharp(input).resize(800, 600, { fit: "cover" }).webp({ quality: 82 }).toFile(out)
    : // 已经是目标规格，直接拷，避免二次压缩掉画质
      (fs.copyFileSync(input, out), { size: fs.statSync(out).size });
  written.push({ slug, kb: Math.round(info.size / 1024), stamp: Math.round(fs.statSync(input).mtimeMs / 1000) });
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
for (const { slug, stamp } of written) {
  // 版本号取源文件 mtime，重新生成同名封面后浏览器/Electron 不会拿旧缓存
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