import { readFile } from "node:fs/promises";
import path from "node:path";

// Served from the web app (not under /api, which the single-port gateway sends
// to the API server). Reads the id of the build that is actually running so a
// long-lived tab can tell that a newer one exists.
export const dynamic = "force-dynamic";

// 桌面版用 distDir=.next-standalone 构建，写死 ".next" 会让这个接口永远报上一个
// 版本的 id —— BuildWatcher 就永远等不到更新。按优先级探测，谁在就读谁。
const CANDIDATE_DIRS = [
  process.env.LOOK_DIST_DIR,
  ".next-standalone",
  ".next",
].filter((dir): dir is string => Boolean(dir));

export async function GET() {
  for (const dir of CANDIDATE_DIRS) {
    try {
      const buildId = (
        await readFile(path.join(process.cwd(), dir, "BUILD_ID"), "utf8")
      ).trim();
      if (buildId) {
        return Response.json(
          { buildId },
          { headers: { "cache-control": "no-store" } },
        );
      }
    } catch {
      // 换下一个候选目录
    }
  }

  return Response.json(
    { buildId: null },
    { headers: { "cache-control": "no-store" } },
  );
}
