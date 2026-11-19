import { beforeEach, describe, expect, it, vi } from "vitest";

import {
  buildTemplateFile,
  type CanvasTemplate,
  downloadJsonFile,
  exportTemplates,
  importTemplatesFromFile,
  loadTemplates,
  MAX_IMPORT_BYTES,
  parseTemplateFile,
  safeFileName,
  saveTemplates,
  templateFileName,
  TEMPLATE_FILE_SUFFIX,
} from "./canvas-template-store";

let seq = 0;
const newId = () => `id-${++seq}`;

const tpl = (name: string, extra: Partial<CanvasTemplate> = {}): CanvasTemplate => ({
  id: `seed-${name}`,
  name,
  savedAt: 1000,
  elements: [{ id: `e-${name}`, type: "rectangle" }],
  files: {},
  ...extra,
});

beforeEach(() => {
  localStorage.clear();
  seq = 0;
});

describe("parseTemplateFile", () => {
  it("坏 JSON 直接判无效，不半塞", () => {
    const r = parseTemplateFile("{not json", [], newId);
    expect(r.reason).toBe("bad-json");
    expect(r.templates).toHaveLength(0);
  });

  it("别的 JSON 不是模板文件", () => {
    const r = parseTemplateFile('{"hello":"world"}', [], newId);
    expect(r.reason).toBe("not-template");
  });

  it("kind 对但 templates 不是数组，也算不是模板", () => {
    const r = parseTemplateFile(
      JSON.stringify({ kind: "look-templates", templates: "nope" }),
      [],
      newId,
    );
    expect(r.reason).toBe("not-template");
  });

  it("正常文件全部收下", () => {
    const raw = JSON.stringify(buildTemplateFile([tpl("封面"), tpl("页脚")]));
    const r = parseTemplateFile(raw, [], newId);
    expect(r.imported).toBe(2);
    expect(r.skipped).toBe(0);
    expect(r.templates.map((t2) => t2.name)).toEqual(["封面", "页脚"]);
    expect(r.templates[0]?.id).toBe("id-1");
  });

  it("同名同时间戳视为重复，跳过", () => {
    const raw = JSON.stringify(buildTemplateFile([tpl("封面")]));
    const r = parseTemplateFile(raw, [tpl("封面")], newId);
    expect(r.imported).toBe(0);
    expect(r.skipped).toBe(1);
    expect(r.reason).toBe("empty");
  });

  it("同名但时间戳不同，当成新的", () => {
    const imported = tpl("封面", { savedAt: 2000 });
    const raw = JSON.stringify(buildTemplateFile([imported]));
    const r = parseTemplateFile(raw, [tpl("封面", { savedAt: 1000 })], newId);
    expect(r.imported).toBe(1);
  });

  it("elements 里缺 type/id 的条目被剔掉；整条都坏的算跳过", () => {
    const bad = {
      ...tpl("混合"),
      elements: [
        { id: "ok", type: "rectangle" },
        { id: "no-type" },
        { nonsense: true },
      ],
    };
    const raw = JSON.stringify(buildTemplateFile([bad as CanvasTemplate]));
    const r = parseTemplateFile(raw, [], newId);
    expect(r.templates[0]?.elements).toHaveLength(1);
    expect(r.templates[0]?.elements[0]).toEqual({ id: "ok", type: "rectangle" });
  });

  it("没有 name 或 elements 的条目算跳过", () => {
    const raw = JSON.stringify({
      kind: "look-templates",
      schemaVersion: 1,
      exportedAt: 1,
      templates: [{ id: "x", savedAt: 1, elements: [] }, { name: "好" }],
    });
    const r = parseTemplateFile(raw, [], newId);
    expect(r.imported).toBe(0);
    expect(r.skipped).toBe(2);
  });

  it("files 缺失时兜成空对象，不要让 applyTemplate 崩", () => {
    const raw = JSON.stringify({
      kind: "look-templates",
      schemaVersion: 1,
      exportedAt: 1,
      templates: [{ name: "无图", savedAt: 5, elements: [{ id: "a", type: "text" }] }],
    });
    const r = parseTemplateFile(raw, [], newId);
    expect(r.templates[0]?.files).toEqual({});
  });
});

describe("importTemplatesFromFile", () => {
  const mkFile = (content: string, name = "t.json") =>
    new File([content], name, { type: "application/json" });

  it("导入后写进 localStorage", async () => {
    const raw = JSON.stringify(buildTemplateFile([tpl("封面")]));
    const r = await importTemplatesFromFile(mkFile(raw), newId);
    expect(r.imported).toBe(1);
    expect(loadTemplates().map((t2) => t2.name)).toEqual(["封面"]);
  });

  it("超过 20MB 直接拒绝，不读内容", async () => {
    const big = new File(["x"], "big.json", { type: "application/json" });
    Object.defineProperty(big, "size", { value: MAX_IMPORT_BYTES + 1 });
    const r = await importTemplatesFromFile(big, newId);
    expect(r.reason).toBe("too-large");
  });

  it("重复导入两次不会翻倍", async () => {
    const raw = JSON.stringify(buildTemplateFile([tpl("封面")]));
    await importTemplatesFromFile(mkFile(raw), newId);
    const second = await importTemplatesFromFile(mkFile(raw), newId);
    expect(second.imported).toBe(0);
    expect(second.skipped).toBe(1);
    expect(loadTemplates()).toHaveLength(1);
  });

  it("导入的排在新存的后面，库最多留 30 个", async () => {
    saveTemplates(
      Array.from({ length: 29 }, (_, i) => tpl(`旧${i}`, { savedAt: i })),
    );
    const raw = JSON.stringify(
      buildTemplateFile([tpl("新A", { savedAt: 500 }), tpl("新B", { savedAt: 600 })]),
    );
    await importTemplatesFromFile(mkFile(raw), newId);
    const list = loadTemplates();
    expect(list).toHaveLength(30);
    expect(list[0]?.name).toBe("新A");
  });
});

describe("文件名", () => {
  it("单个模板用模板名，Windows 非法字符换掉", () => {
    const name = templateFileName([tpl("海报/春季:v2")]);
    expect(name).toBe(`海报-春季-v2${TEMPLATE_FILE_SUFFIX}`);
  });

  it("多个模板用数量命名", () => {
    expect(templateFileName([tpl("a"), tpl("b")])).toBe(
      `look-templates-2${TEMPLATE_FILE_SUFFIX}`,
    );
  });

  it("名字全是非法字符时兜底", () => {
    expect(safeFileName("///")).toBe("template");
    expect(safeFileName("   ")).toBe("template");
  });

  it("名字过长会截断", () => {
    expect(safeFileName("字".repeat(200)).length).toBe(60);
  });
});
describe("导出", () => {
  const created: Array<{ name: string; size: number }> = [];
  let revokeCount = 0;

  beforeEach(() => {
    created.length = 0;
    revokeCount = 0;
    // jsdom 没实现 createObjectURL，这里只关心"下载了什么"
    URL.createObjectURL = ((blob: Blob) => {
      created.push({ name: "pending", size: blob.size });
      return "blob:mock";
    }) as typeof URL.createObjectURL;
    URL.revokeObjectURL = (() => {
      revokeCount += 1;
    }) as typeof URL.revokeObjectURL;
    // 拦下 a.click()，免得 jsdom 报 navigation not implemented
    HTMLAnchorElement.prototype.click = function () {
      const last = created[created.length - 1];
      if (last) last.name = this.download;
    };
  });

  it("没有模板时不触发下载", () => {
    expect(exportTemplates([])).toBe(false);
    expect(created).toHaveLength(0);
  });

  it("单个模板用模板名下载", () => {
    expect(exportTemplates([tpl("春季海报")])).toBe(true);
    expect(created).toHaveLength(1);
    expect(created[0]?.name).toBe(`春季海报${TEMPLATE_FILE_SUFFIX}`);
    expect(created[0]?.size).toBeGreaterThan(0);
  });

  it("多个模板用数量命名", () => {
    exportTemplates([tpl("a"), tpl("b"), tpl("c")]);
    expect(created[0]?.name).toBe(`look-templates-3${TEMPLATE_FILE_SUFFIX}`);
  });

  it("downloadJsonFile 返回 blob URL 后延迟回收", () => {
    // 用假时钟：真等 1.1 秒会让别的用例的 timer 混进来，数不清到底回收了几次
    vi.useFakeTimers();
    const before = revokeCount;
    const url = downloadJsonFile("x.json", { a: 1 });
    expect(url).toBe("blob:mock");
    expect(revokeCount).toBe(before);
    vi.advanceTimersByTime(1100);
    expect(revokeCount).toBe(before + 1);
    vi.useRealTimers();
  });

  it("导出的内容能被自己导入回来（往返一致）", async () => {
    const original = [tpl("往返测试", { savedAt: 12345 })];
    let captured = "";
    URL.createObjectURL = ((blob: Blob) => {
      // jsdom 的 Blob 没有 .text()，用 FileReader 读（顺便覆盖老浏览器路径）
      const reader = new FileReader();
      reader.onload = () => {
        captured = String(reader.result ?? "");
      };
      reader.readAsText(blob);
      return "blob:mock2";
    }) as typeof URL.createObjectURL;
    exportTemplates(original);
    await new Promise((r) => setTimeout(r, 150));
    expect(captured).toContain("往返测试");
    expect(captured).toContain("look-templates");
    const back = parseTemplateFile(captured, [], newId);
    expect(back.imported).toBe(1);
    expect(back.templates[0]?.name).toBe("往返测试");
    expect(back.templates[0]?.savedAt).toBe(12345);
  });
});
