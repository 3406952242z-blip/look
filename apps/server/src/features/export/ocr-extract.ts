/**
 * 从位图里把文字抠出来，变成画布上可编辑的文字层。
 *
 * 用 tesseract.js 在服务端跑，返回的是坐标 + 文本 + 置信度，客户端负责落成元素。
 * worker 按语言缓存：每张图重建一次 worker 要多花 2–5 秒，批量提取时这点时间很难看。
 */
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import sharp from "sharp";
import { type Worker, createWorker } from "tesseract.js";

/**
 * 语言包放本地（ocr-langs/），不走 CDN。
 * 理由很实际：服务端进程在 Windows 上跑、没有代理，运行期再去下 20MB 语言包
 * 十有八九超时，用户看到的就是「识别中…」一直不动。
 */
const LANG_DIR =
  process.env.LOOK_OCR_LANG_DIR ??
  resolve(dirname(fileURLToPath(import.meta.url)), "../../../ocr-langs");

/** 中文优先。语言包在 ocr-langs/ 本地自带，不联网。 */
export const DEFAULT_OCR_LANG = "chi_sim+eng";

export type OcrLine = {
  text: string;
  confidence: number;
  bbox: { x0: number; y0: number; x1: number; y1: number };
};

export type OcrResult = {
  lang: string;
  width: number;
  height: number;
  lines: OcrLine[];
  /** 通过噪声闸门的行数 */
  kept: number;
  /** 被闸门丢掉的行数（低置信度/纯符号/太短） */
  dropped?: number;
};

/** 一行文字值不值得变成图层：置信度、有效字符数、非纯符号 */
const MIN_CONFIDENCE = 65;
function isUsableLine(line: OcrLine): boolean {
  if (line.confidence < MIN_CONFIDENCE) return false;
  const meaningful = line.text.replace(/[\s\p{P}\p{S}]/gu, "");
  if (meaningful.length < 2) return false;
  // 逗号句号组成的"行"不是文字
  if (!/[\p{L}\p{N}]/u.test(meaningful)) return false;
  // 「一 口 小xz」这种单字被空格切开的碎片，是模型在猜，不是文字
  const spaced = (line.text.match(/\s/g) ?? []).length;
  if (meaningful.length <= 6 && spaced / Math.max(1, line.text.length) > 0.2) {
    return false;
  }
  return true;
}

const workers = new Map<string, Promise<Worker>>();
const queues = new Map<string, Promise<unknown>>();

async function getWorker(lang: string): Promise<Worker> {
  const cached = workers.get(lang);
  if (cached) return cached;
  const created = createWorker(lang, undefined, {
    langPath: LANG_DIR,
    cachePath: LANG_DIR,
    gzip: false,
  }).then(async (worker) => {
    await worker.setParameters({
      // 白底黑字的稿件不要做自动版面分析，按行给就行
      preserve_interword_spaces: "1",
    });
    return worker;
  });
  workers.set(lang, created);
  return created;
}

/** 同一个语言串行跑，避免多个 worker 抢内存 */
function enqueue<T>(lang: string, task: () => Promise<T>): Promise<T> {
  const previous = queues.get(lang) ?? Promise.resolve();
  const next = previous.then(task, task);
  queues.set(
    lang,
    next.catch(() => undefined),
  );
  return next;
}

export async function extractTextFromImage(
  bytes: Buffer,
  options: { lang?: string | undefined } = {},
): Promise<OcrResult> {
  const lang = normalizeLang(options.lang);
  return enqueue(lang, async () => {
    // 像素尺寸必须带回去：客户端要按「元素宽度 / 原图像素宽」换算文字位置
    let width = 0;
    let height = 0;
    try {
      const meta = await sharp(bytes).metadata();
      width = meta.width ?? 0;
      height = meta.height ?? 0;
    } catch {
      // 解不出尺寸就让客户端自己量
    }
    const worker = await getWorker(lang);
    // 必须显式要 blocks：tesseract v7 默认只回整段文本，不请求就没有坐标
    const { data } = await worker.recognize(
      bytes,
      {},
      { blocks: true, text: true },
    );
    // tesseract v7 不再直接给 words，要从 blocks → paragraphs → lines 里取。
    // 按「行」而不是「词」落图层：一行一个文字元素，改稿时才不用一个词一个词挪。
    const raw: OcrLine[] = [];
    for (const block of data.blocks ?? []) {
      for (const paragraph of block.paragraphs ?? []) {
        for (const line of paragraph.lines ?? []) {
          const text = line.text.trim();
          if (!text) continue;
          raw.push({
            text,
            confidence: line.confidence ?? 0,
            bbox: {
              x0: line.bbox.x0,
              y0: line.bbox.y0,
              x1: line.bbox.x1,
              y1: line.bbox.y1,
            },
          });
        }
      }
    }
    // 噪声闸门：中文包在装饰性画面上会吐出大量低置信度的碎片，
    // 这些碎片一旦落成文字层、还被拿去擦图，就等于把好图擦花。
    const lines = raw.filter((line) => isUsableLine(line));
    return {
      lang,
      width,
      height,
      lines,
      kept: lines.length,
      dropped: raw.length - lines.length,
    };
  });
}

/**
 * 默认 chi_sim+eng：这个产品的稿子九成是中文。
 * 之前默认 "eng"，中文稿会被英文模型逐字猜错、再被置信度闸门整行丢掉 ——
 * 用户看到的是「识别不出来」，其实是语言选错了。实测同一张图：
 * eng → 保留 1 行（只有英文牌名）；chi_sim+eng → 「女祭司」置信度 95。
 */
function normalizeLang(input?: string): string {
  const raw = (input ?? DEFAULT_OCR_LANG).trim();
  // 只放行 tesseract 认识的语言码，别把任意字符串拼进语言包路径
  return /^[a-z_]{3,20}(\+[a-z_]{3,20})*$/.test(raw) ? raw : DEFAULT_OCR_LANG;
}

/** 预热：把语言包下下来、worker 建好，用户点按钮时才不会干等 20MB */
export async function warmOcr(
  lang?: string,
): Promise<{ lang: string; ready: boolean }> {
  const normalized = normalizeLang(lang);
  const started = Date.now();
  try {
    await getWorker(normalized);
    return { lang: normalized, ready: true };
  } catch (error) {
    console.warn("[ocr] warmup failed", normalized, error);
    return { lang: normalized, ready: Date.now() > 0 && false };
  }
}

export function ocrWarmStatus(lang?: string): boolean {
  return workers.has(normalizeLang(lang));
}

export async function disposeOcrWorkers(): Promise<void> {
  for (const [, pending] of workers) {
    try {
      const worker = await pending;
      await worker.terminate();
    } catch {
      // 已经废掉的 worker 忽略
    }
  }
  workers.clear();
}
