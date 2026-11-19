/**
 * 画布模板的存取与文件交换。
 *
 * 从 `canvas-templates.tsx` 抽出来：那个文件同时装着 React 组件和这套存取逻辑，
 * 想在单测里验证"导入坏了怎么办"就得连带把 lucide-react、useLocale 全拉进来。
 * 这里只有纯数据和 localStorage，测起来干净。
 */

export interface CanvasTemplate {
  id: string;
  name: string;
  savedAt: number;
  /** Elements with coordinates relative to the saved selection's top-left */
  elements: Record<string, unknown>[];
  /** fileId -> dataURL for every image element in the template */
  files: Record<string, string>;
}

const STORAGE_KEY = "look_canvas_templates";

/**
 * 模板交换格式。
 *
 * 模板原来只能躺在 localStorage 里：换台电脑、清一次缓存就全没了，
 * 想把自己攒的一套组件带给同事也没有任何通道。加一层文件交换，
 * 拷 U 盘、发微信都能走。
 *
 * schemaVersion 是给自己留的后路：以后模板结构一变，靠它认出老文件。
 */
export const TEMPLATE_FILE_VERSION = 1;
export const TEMPLATE_FILE_SUFFIX = ".look-template.json";
/** 20MB 上限：模板里嵌着 dataURL 图片，不设闸门的话一个大文件能把标签页撑死 */
export const MAX_IMPORT_BYTES = 20 * 1024 * 1024;

export type TemplateFile = {
  schemaVersion: number;
  kind: "look-templates";
  exportedAt: number;
  templates: CanvasTemplate[];
};

export function loadTemplates(): CanvasTemplate[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    return raw ? (JSON.parse(raw) as CanvasTemplate[]) : [];
  } catch {
    return [];
  }
}

export function saveTemplates(list: CanvasTemplate[]) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(list));
  } catch {
    /* quota — self-use edge case */
  }
}

/**
 * 文件名要能直接当文件名用：把 Windows 不认的字符换掉。
 *
 * 注意"换完还要再检查一次"：`"///"` 换成 `"-"` 之后是个非空字符串，
 * 只判空会导出个叫「-.look-template.json」的文件。
 * 所以首尾的连字符也要剥掉，剥完还是空才用兜底名。
 */
export function safeFileName(name: string): string {
  const cleaned = name
    .replace(/[\\/:*?"<>|]+/g, "-")
    .trim()
    .replace(/^-+|-+$/g, "")
    .slice(0, 60);
  return cleaned || "template";
}

/**
 * 读文件文本。
 *
 * `File.text()` 是 Chrome 76 才有的，老浏览器和 jsdom 都没有；
 * 兜到 FileReader —— 它从 Chrome 6 就有，覆盖任何还活着的环境。
 */
async function readFileText(file: File): Promise<string> {
  if (typeof file.text === "function") return file.text();
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result ?? ""));
    reader.onerror = () => reject(reader.error);
    reader.readAsText(file);
  });
}

export function buildTemplateFile(
  templates: CanvasTemplate[],
): TemplateFile {
  return {
    schemaVersion: TEMPLATE_FILE_VERSION,
    kind: "look-templates",
    exportedAt: Date.now(),
    templates,
  };
}

export function templateFileName(templates: CanvasTemplate[]): string {
  return templates.length === 1
    ? `${safeFileName(templates[0]?.name ?? "template")}${TEMPLATE_FILE_SUFFIX}`
    : `look-templates-${templates.length}${TEMPLATE_FILE_SUFFIX}`;
}

export type ImportResult = {
  imported: number;
  skipped: number;
  reason?: "too-large" | "bad-json" | "not-template" | "empty";
};

/**
 * 把一份外来 JSON 解析成可入库的模板。
 *
 * 不信任文件内容 —— 外来条目里的 elements 会直接进画布，
 * 所以只保留同时有 type 和 id 的对象；解析失败一律当无效，不半信半疑地塞进去。
 *
 * `extraId` 用于给新模板生成 id；单独传进来是为了让这个函数保持纯粹、可测。
 */
export function parseTemplateFile(
  raw: string,
  existing: CanvasTemplate[],
  newId: () => string,
): ImportResult & { templates: CanvasTemplate[] } {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return { imported: 0, skipped: 0, reason: "bad-json", templates: [] };
  }
  const data = parsed as Partial<TemplateFile> | null;
  if (
    !data ||
    data.kind !== "look-templates" ||
    !Array.isArray(data.templates)
  ) {
    return { imported: 0, skipped: 0, reason: "not-template", templates: [] };
  }

  // 同名同时间戳视为同一份，重复导入不会越导越多
  const seen = new Set(existing.map((t) => `${t.name}@${t.savedAt}`));
  const fresh: CanvasTemplate[] = [];
  let skipped = 0;
  for (const raw2 of data.templates) {
    const entry = raw2 as Partial<CanvasTemplate> | null;
    if (!entry || typeof entry.name !== "string" || !Array.isArray(entry.elements)) {
      skipped += 1;
      continue;
    }
    const elements = entry.elements.filter(
      (el) => el && typeof el === "object" && "type" in el && "id" in el,
    ) as Record<string, unknown>[];
    if (elements.length === 0) {
      skipped += 1;
      continue;
    }
    const key = `${entry.name}@${entry.savedAt ?? 0}`;
    if (seen.has(key)) {
      skipped += 1;
      continue;
    }
    seen.add(key);
    fresh.push({
      id: newId(),
      name: entry.name.trim() || "未命名模板",
      savedAt: typeof entry.savedAt === "number" ? entry.savedAt : Date.now(),
      elements,
      files:
        entry.files && typeof entry.files === "object"
          ? (entry.files as Record<string, string>)
          : {},
    });
  }
  // exactOptionalPropertyTypes 下不能给可选字段塞 undefined，只能整个省掉
  const stats: ImportResult =
    fresh.length > 0
      ? { imported: fresh.length, skipped }
      : { imported: 0, skipped, reason: "empty" };
  return { ...stats, templates: fresh };
}

/** 导入并把结果写回 localStorage，返回给 UI 的统计 */
export async function importTemplatesFromFile(
  file: File,
  newId: () => string,
): Promise<ImportResult> {
  if (file.size > MAX_IMPORT_BYTES) {
    return { imported: 0, skipped: 0, reason: "too-large" };
  }
  const existing = loadTemplates();
  const result = parseTemplateFile(await readFileText(file), existing, newId);
  if (result.templates.length > 0) {
    saveTemplates([...result.templates, ...existing].slice(0, 30));
  }
  const { templates: _drop, ...stats } = result;
  return stats;
}
/**
 * 触发浏览器下载。
 *
 * `URL.revokeObjectURL` 延后 1 秒：立刻回收会让部分浏览器来不及把 blob 读走，
 * 下载出来的是 0 字节文件。
 */
export function downloadJsonFile(filename: string, payload: unknown) {
  const blob = new Blob([JSON.stringify(payload, null, 2)], {
    type: "application/json",
  });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  return url;
}

/** 导出一批模板到文件。返回 false 表示没东西可导。 */
export function exportTemplates(templates: CanvasTemplate[]) {
  if (templates.length === 0) return false;
  downloadJsonFile(templateFileName(templates), buildTemplateFile(templates));
  return true;
}
