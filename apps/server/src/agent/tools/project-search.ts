import type { ToolRuntime } from "@langchain/core/tools";
import type { BackendFactory, BackendProtocol } from "deepagents";
import { tool } from "langchain";
import { z } from "zod";

const DEFAULT_SEARCH_ROOT = "/workspace";
const DEFAULT_MAX_MATCHES = 5;

const projectSearchSchema = z.object({
  query: z.string().min(1),
  glob: z.string().min(1).optional(),
  maxMatches: z.number().int().min(1).max(20).optional(),
});

type ProjectSearchInput = z.infer<typeof projectSearchSchema>;

type ProjectSearchResult = {
  matchCount: number;
  matches: Array<{
    line: number;
    path: string;
    text: string;
  }>;
  summary: string;
};

type GrepMatch = { line: number; path: string; text: string };

/**
 * deepagents 1.17 把 `grepRaw` 换成了 `grep(pattern, path, glob, maxCount)`，
 * 返回 `{matches, truncated}`；旧版（1.8.x）只有 `grepRaw`。这里按能力探测二选一，
 * 否则升级后 `backend.grepRaw is not a function` 会抛进 superstep，整轮对话失败。
 */
type GrepLike = {
  grepRaw?: (
    pattern: string,
    path?: string | null,
    glob?: string | null,
  ) => unknown;
  grep?: (
    pattern: string,
    path?: string | null,
    glob?: string | null,
    maxCount?: number | null,
  ) => unknown;
};

function normalizeGrepResult(raw: unknown): GrepMatch[] | string {
  if (typeof raw === "string") return raw;
  if (Array.isArray(raw)) return raw as GrepMatch[];

  if (raw && typeof raw === "object") {
    const obj = raw as {
      matches?: unknown;
      error?: unknown;
      truncated?: unknown;
    };
    if (typeof obj.error === "string" && obj.error.length > 0) return obj.error;
    if (Array.isArray(obj.matches)) {
      return obj.matches
        .map((m) => m as { path?: unknown; line?: unknown; text?: unknown })
        .filter((m) => typeof m.path === "string")
        .map((m) => ({
          path: m.path as string,
          line: typeof m.line === "number" ? m.line : 0,
          text: typeof m.text === "string" ? m.text : "",
        }));
    }
  }

  return "Workspace search is unavailable in this runtime.";
}

export async function runProjectSearch(
  backend: BackendProtocol,
  input: ProjectSearchInput,
): Promise<ProjectSearchResult> {
  const searchable = backend as unknown as GrepLike;

  let rawMatches: GrepMatch[] | string;
  try {
    if (typeof searchable.grepRaw === "function") {
      rawMatches = normalizeGrepResult(
        await searchable.grepRaw(
          input.query,
          DEFAULT_SEARCH_ROOT,
          input.glob ?? null,
        ),
      );
    } else if (typeof searchable.grep === "function") {
      rawMatches = normalizeGrepResult(
        await searchable.grep(
          input.query,
          DEFAULT_SEARCH_ROOT,
          input.glob ?? null,
          input.maxMatches ?? DEFAULT_MAX_MATCHES,
        ),
      );
    } else {
      rawMatches = "Workspace search is unavailable in this runtime.";
    }
  } catch (error) {
    // 工具失败只该让这一次搜索失败，不能让整轮对话 500。
    rawMatches = `Workspace search failed: ${
      error instanceof Error ? error.message : String(error)
    }`;
  }

  if (typeof rawMatches === "string") {
    return {
      matchCount: 0,
      matches: [],
      summary: rawMatches,
    };
  }

  const sortedMatches = [...rawMatches].sort((left, right) => {
    if (left.path === right.path) {
      return left.line - right.line;
    }

    return left.path.localeCompare(right.path);
  });
  const matchCount = sortedMatches.length;
  const limitedMatches = sortedMatches.slice(
    0,
    input.maxMatches ?? DEFAULT_MAX_MATCHES,
  );
  const fileCount = new Set(sortedMatches.map((match) => match.path)).size;

  return {
    matchCount,
    matches: limitedMatches.map((match) => ({
      line: match.line,
      path: match.path,
      text: match.text,
    })),
    summary:
      matchCount === 0
        ? `No workspace matches found for "${input.query}".`
        : `Found ${matchCount} workspace match(es) for "${input.query}" across ${fileCount} file(s).`,
  };
}

export function createProjectSearchTool(
  backend: BackendProtocol | BackendFactory,
) {
  return tool(
    async (input, runtime: ToolRuntime) => {
      return await runProjectSearch(resolveBackend(backend, runtime), input);
    },
    {
      name: "project_search",
      description:
        "Search the Look workspace for matching project text without using shell execution.",
      schema: projectSearchSchema,
    },
  );
}

function resolveBackend(
  backend: BackendProtocol | BackendFactory,
  runtime: ToolRuntime,
): BackendProtocol {
  if (typeof backend === "function") {
    return backend({
      state: runtime.state,
    });
  }

  return backend;
}
