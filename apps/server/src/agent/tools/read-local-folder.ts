import { readFile, readdir, stat } from "node:fs/promises";
import { extname, join, resolve, sep } from "node:path";
// P2 资料驱动策划：Agent 读取本机文件夹里的 brief/文档，作为策划输入
import type { ToolRuntime } from "@langchain/core/tools";
import type { BackendFactory, BackendProtocol } from "deepagents";
import { tool } from "langchain";
import { z } from "zod";

const TEXT_EXTENSIONS = new Set([
  ".txt",
  ".md",
  ".csv",
  ".tsv",
  ".json",
  ".log",
  ".yaml",
  ".yml",
]);
const SKIP_DIRS = new Set([
  "node_modules",
  ".git",
  ".venv",
  "venv",
  "__pycache__",
  ".trash",
]);

const MAX_FILES = 12;
const PER_FILE_CHAR_BUDGET = 6000;

/**
 * Allowed roots for local document reading. Self-use local tool — the
 * sandbox is the user's own machine. Override with LOOMIC_DOCS_ROOT
 * (semicolon-separated) to widen or narrow access.
 */
function allowedRoots(): string[] {
  const configured = process.env.LOOMIC_DOCS_ROOT?.trim();
  if (configured)
    return configured
      .split(";")
      .map((r) => r.trim())
      .filter(Boolean);
  // 没有显式配置就是「没有任何可读目录」。
  //
  // 这里以前默认指向某台开发机的私人目录，而工具对所有租户无条件注册：
  // 任何人的会话都能让服务器读取宿主上那块目录并引用到对话里。默认值必须是空。
  return [];
}

function isUnderRoots(target: string): boolean {
  const resolved = resolve(target).toLowerCase();
  return allowedRoots().some((root) => {
    const r = resolve(root).toLowerCase();
    return resolved === r || resolved.startsWith(r + sep);
  });
}

const readLocalFolderSchema = z.object({
  path: z.string().min(1).describe("本机文件夹的绝对路径"),
  maxFiles: z.number().int().min(1).max(20).optional(),
  search: z
    .string()
    .optional()
    .describe("可选：只返回文件名包含该关键词的文件"),
});

type ReadLocalFolderInput = z.infer<typeof readLocalFolderSchema>;

export type ReadLocalFolderResult = {
  folder: string;
  files: Array<{
    path: string;
    ext: string;
    size: number;
    content?: string;
    skipped?: string;
  }>;
  summary: string;
};

async function walk(dir: string, depth: number, out: string[]): Promise<void> {
  if (out.length >= MAX_FILES * 3 || depth > 2) return;
  const entries = await readdir(dir, { withFileTypes: true });
  for (const entry of entries) {
    if (out.length >= MAX_FILES * 3) return;
    if (entry.name.startsWith(".") || SKIP_DIRS.has(entry.name)) continue;
    const full = join(dir, entry.name);
    if (entry.isDirectory()) {
      await walk(full, depth + 1, out);
    } else {
      out.push(full);
    }
  }
}

export async function runReadLocalFolder(
  input: ReadLocalFolderInput,
): Promise<ReadLocalFolderResult> {
  const folder = resolve(input.path);
  if (!isUnderRoots(folder)) {
    throw new Error(
      `路径不在允许读取的目录内。允许的根目录: ${allowedRoots().join("; ")}（可用 LOOMIC_DOCS_ROOT 环境变量调整）`,
    );
  }
  const folderStat = await stat(folder);
  if (!folderStat.isDirectory()) throw new Error("路径不是文件夹");

  const all: string[] = [];
  await walk(folder, 0, all);
  const search = input.search?.toLowerCase();
  const candidates = all
    .filter((p) => {
      const ext = extname(p).toLowerCase();
      return (
        TEXT_EXTENSIONS.has(ext) ||
        [
          ".pdf",
          ".docx",
          ".xlsx",
          ".pptx",
          ".png",
          ".jpg",
          ".jpeg",
          ".webp",
        ].includes(ext)
      );
    })
    .filter((p) => !search || p.toLowerCase().includes(search))
    .sort()
    .slice(0, input.maxFiles ?? 8);

  const files: ReadLocalFolderResult["files"] = [];
  for (const p of candidates) {
    const ext = extname(p).toLowerCase();
    const size = (await stat(p)).size;
    if (!TEXT_EXTENSIONS.has(ext)) {
      files.push({
        path: p,
        ext,
        size,
        skipped: `${ext} 为二进制文档，暂不解析正文（可自行摘录要点放入 .md/.txt）`,
      });
      continue;
    }
    const raw = await readFile(p, "utf8");
    files.push({
      path: p,
      ext,
      size,
      content: raw.slice(0, PER_FILE_CHAR_BUDGET),
    });
  }
  return {
    folder,
    files,
    summary: `读取 ${files.length} 个文件（文本 ${files.filter((f) => f.content).length} 个，二进制占位 ${files.filter((f) => f.skipped).length} 个）`,
  };
}

export function createReadLocalFolderTool(
  _backend: BackendProtocol | BackendFactory,
  _deps: Record<string, unknown>,
  _runtime?: ToolRuntime,
) {
  return tool(
    async (input: ReadLocalFolderInput) => {
      try {
        const result = await runReadLocalFolder(input);
        return JSON.stringify(result);
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        return JSON.stringify({ error: message });
      }
    },
    {
      name: "read_local_folder",
      description:
        "读取用户本机文件夹中的资料文档（brief/PDF/表格/笔记），用于资料驱动的策划任务。只允许读取 LOOMIC_DOCS_ROOT 配置的根目录（未配置时不可用）。返回文件路径、大小与文本内容；二进制文档只报告存在性。",
      schema: readLocalFolderSchema,
    },
  );
}
