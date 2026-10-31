import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { ProxyAgent, fetch as undiciFetch } from "undici";

/**
 * 把字体族解析成一个真正的 TTF 文件。
 *
 * 为什么需要它：SVG 的 <text> 只存字体名，字体本身在打开的人机器上解析。
 * 要「转曲」（把文字变成路径）就必须拿到字形数据 —— 浏览器里拿到的是 woff2，
 * opentype.js 解析不了；但 Google Fonts 对老 UA 仍然返回 .ttf。
 * 所以由服务端代取一次，落盘缓存，客户端和 PSD 导出都吃这份文件。
 */

// 不要用 process.cwd()：服务可能从仓库根、也可能从 apps/server 起，路径就会漂
const SERVER_ROOT = fileURLToPath(new URL("../../../", import.meta.url));
const CACHE_DIR = path.join(SERVER_ROOT, ".font-cache");
const ASSET_DIR = path.join(SERVER_ROOT, "assets", "fonts");

/**
 * 随包字体（来自 Excalidraw 的 OFL 字体，见 assets/fonts/NOTICE.md）。
 * 画布上的文字本来就是用这些字族渲染的，只有用同一份文件转曲，交付出来的字形才和屏幕一致。
 */
function normKey(family: string): string {
  return family.toLowerCase().replace(/[^a-z0-9]/g, "");
}

const BUNDLED: Record<string, string> = {
  excalifont: "virgil.woff2", // Excalifont 在包里是分片 woff2，完整字形的等价物是 Virgil（同为手绘体）
  virgil: "virgil.woff2",
  "cascadia code": "cascadia.woff2",
  cascadia: "cascadia.woff2",
  "liberation sans": "liberation.woff2",
  liberation: "liberation.woff2",
  assistant: "assistant.woff2",
  "comic shanns": "comicshanns.woff2",
  xiaolai: "xiaolai.woff2",
};

/**
 * 系统字体 → 能拿到文件的等价物。
 *
 * Liberation Sans 与 Arial/Helvetica 度量兼容（字宽一致、字形几乎一致），所以替 Helvetica 转曲不会挪版；
 * CJK 用 Noto Sans SC：字形与微软雅黑不同但同为中性无衬线，这个差异在导出提示里如实报出来。
 */
const ALIASES: Record<string, string> = {
  helvetica: "Liberation Sans",
  arial: "Liberation Sans",
  "helvetica neue": "Liberation Sans",
  "segoe ui": "Noto Sans SC",
  "segoe ui emoji": "Noto Sans SC",
  "microsoft yahei": "Noto Sans SC",
  microsoftyahei: "Noto Sans SC",
  "pingfang sc": "Noto Sans SC",
  pingfangsc: "Noto Sans SC",
  "noto sans sc": "Noto Sans SC",
  "cascadiacode-regular": "Cascadia Code",
  cascadiacoderegular: "Cascadia Code",
};

type Cached = { file: string; family: string; weight: number };

const memory = new Map<string, Cached>();

function proxyDispatcher() {
  const proxyUrl =
    process.env.HTTPS_PROXY ||
    process.env.https_proxy ||
    process.env.HTTP_PROXY ||
    process.env.http_proxy ||
    process.env.GLOBAL_AGENT_HTTP_PROXY;
  return proxyUrl ? new ProxyAgent(proxyUrl) : undefined;
}

/** 只允许安全的字体族名，避免被当成路径/查询注入 */
/** 浏览器要的 woff2：从缓存 ttf 压回去，一次生成长期复用 */
export async function loadFontWoff2(
  family: string,
  weight = 400,
): Promise<{ key: string; data: Buffer } | null> {
  const font = await loadFontFile(family, weight);
  if (!font) return null;
  const cachedFile = path.join(CACHE_DIR, `${font.key}.woff2`);
  try {
    return { key: font.key, data: await readFile(cachedFile) };
  } catch {
    // 还没压
  }
  try {
    const { compress } = await import("wawoff2");
    const woff2 = Buffer.from(await compress(font.data));
    if (woff2.length < 512) return null;
    await mkdir(CACHE_DIR, { recursive: true });
    await writeFile(cachedFile, woff2);
    return { key: font.key, data: woff2 };
  } catch {
    return null;
  }
}

export function sanitizeFamily(family: string): string {
  return family
    .trim()
    .replace(/["'\\/]/g, "")
    .replace(/[^\w\s\-]/g, "")
    .slice(0, 64);
}

export function cacheKey(family: string, weight: number): string {
  return `${family.toLowerCase().replace(/\s+/g, "-")}-${weight}`;
}

export function fontWeightOf(text: string): number {
  return /bold|700/i.test(text) ? 700 : 400;
}

async function fetchTtf(
  family: string,
  weight: number,
): Promise<Buffer | null> {
  const dispatcher = proxyDispatcher();
  const cssUrl = `https://fonts.googleapis.com/css2?family=${encodeURIComponent(family)}:wght@${weight}`;
  const cssRes = await undiciFetch(cssUrl, {
    // 老 UA = Google 返回 truetype 而不是 woff2；这是这个方案能成立的全部前提
    // 这个 UA 才拿到 truetype；换成 Firefox 6 会拿到 woff，中间某个版本会拿到 woff2（解析不了）
    headers: { "user-agent": "Mozilla/5.0 (Windows NT 5.1)" },
    ...(dispatcher ? { dispatcher } : {}),
  });
  if (!cssRes.ok) return null;
  const css = await cssRes.text();
  // truetype 优先；拿不到就退而求 woff（opentype.js 能读 woff，读不了 woff2）
  const match =
    /\(\s*(https:[^)]+\.ttf)\s*\)/.exec(css) ??
    /\(\s*(https:[^)]+\.woff)\s*\)/.exec(css);
  if (!match?.[1]) return null;
  const fontRes = await undiciFetch(match[1], dispatcher ? { dispatcher } : {});
  if (!fontRes.ok) return null;
  return Buffer.from(await fontRes.arrayBuffer());
}

/** 按归一化键查随包字体（容忍 "Microsoft YaHei" / "MicrosoftYaHei" / "microsoft-yahei"） */
function bundledFor(family: string): string | undefined {
  const key = normKey(family);
  for (const [name, file] of Object.entries(BUNDLED)) {
    if (normKey(name) === key) return file;
  }
  return undefined;
}

function aliasFor(family: string): string | undefined {
  const key = normKey(family);
  for (const [name, target] of Object.entries(ALIASES)) {
    if (normKey(name) === key) return target;
  }
  return undefined;
}

/** 某个字体在缓存目录里的 ttf 路径 */
export function FONT_CACHE_FILE(key: string): string {
  return path.join(CACHE_DIR, `${key}.ttf`);
}

/** 本地 woff2 → ttf（opentype.js 与 canvas 都读不了 woff2） */
async function bundledTtf(family: string, key: string): Promise<Buffer | null> {
  const file = bundledFor(family);
  if (!file) return null;
  const cached = path.join(CACHE_DIR, `${key}.ttf`);
  try {
    return await readFile(cached);
  } catch {
    // 还没转
  }
  try {
    const woff2 = await readFile(path.join(ASSET_DIR, file));
    const { decompress } = await import("wawoff2");
    const ttf = Buffer.from(await decompress(woff2));
    if (ttf.length < 1024) return null;
    await mkdir(CACHE_DIR, { recursive: true });
    await writeFile(cached, ttf);
    return ttf;
  } catch {
    return null;
  }
}

/** 返回 TTF 字节；取不到返回 null（调用方要能降级，不能因为字体就废掉整次导出） */
export async function loadFontFile(
  family: string,
  weight = 400,
): Promise<{ key: string; data: Buffer; resolvedFrom?: string } | null> {
  const safe = sanitizeFamily(family);
  if (!safe) return null;
  const key = cacheKey(safe, weight);

  // 1) 随包字体优先：和画布渲染用的是同一份字形
  const bundled = await bundledTtf(safe, key);
  if (bundled) {
    memory.set(key, {
      file: path.join(CACHE_DIR, `${key}.ttf`),
      family: safe,
      weight,
    });
    return { key, data: bundled, resolvedFrom: "bundled" };
  }

  // 2) 别名：系统字体换成有文件可拿的等价物
  const alias = aliasFor(safe);
  if (alias && alias.toLowerCase() !== safe.toLowerCase()) {
    const aliased = await loadFontFile(alias, weight);
    return aliased ? { ...aliased, resolvedFrom: `alias:${alias}` } : null;
  }

  const cached = memory.get(key);
  if (cached) {
    try {
      return { key, data: await readFile(cached.file) };
    } catch {
      memory.delete(key);
    }
  }
  await mkdir(CACHE_DIR, { recursive: true });
  const file = path.join(CACHE_DIR, `${key}.ttf`);
  try {
    const onDisk = await readFile(file);
    if (onDisk.length > 1024) {
      memory.set(key, { file, family: safe, weight });
      return { key, data: onDisk };
    }
  } catch {
    // 没缓存，往下走
  }
  const fetched = await fetchTtf(safe, weight).catch(() => null);
  if (!fetched || fetched.length < 1024) return null;
  await writeFile(file, fetched);
  memory.set(key, { file, family: safe, weight });
  return { key, data: fetched };
}
