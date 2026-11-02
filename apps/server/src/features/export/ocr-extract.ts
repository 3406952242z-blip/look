/**
 * 从位图里把文字抠出来，变成画布上可编辑的文字层。
 *
 * 用 tesseract.js 在服务端跑，返回的是坐标 + 文本 + 置信度，客户端负责落成元素。
 * worker 按语言缓存：每张图重建一次 worker 要多花 2–5 秒，批量提取时这点时间很难看。
 */
import sharp from "sharp";
import { type Worker, createWorker } from "tesseract.js";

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
  /** 参与识别的行数（去空白后） */
  kept: number;
};

const workers = new Map<string, Promise<Worker>>();
const queues = new Map<string, Promise<unknown>>();

async function getWorker(lang: string): Promise<Worker> {
  const cached = workers.get(lang);
  if (cached) return cached;
  const created = createWorker(lang).then(async (worker) => {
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
    const lines: OcrLine[] = [];
    for (const block of data.blocks ?? []) {
      for (const paragraph of block.paragraphs ?? []) {
        for (const line of paragraph.lines ?? []) {
          const text = line.text.trim();
          if (!text) continue;
          lines.push({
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
    return { lang, width, height, lines, kept: lines.length };
  });
}

function normalizeLang(input?: string): string {
  const raw = (input ?? "eng").trim();
  // 只放行 tesseract 认识的语言码，别把任意字符串拼进语言包路径
  return /^[a-z_]{3,20}(\+[a-z_]{3,20})*$/.test(raw) ? raw : "eng";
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
