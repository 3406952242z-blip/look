import { readFile } from "node:fs/promises";
import path from "node:path";

// Served from the web app (not under /api, which the single-port gateway sends
// to the API server). Reads the id of the build that is actually running so a
// long-lived tab can tell that a newer one exists.
export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const buildId = (
      await readFile(path.join(process.cwd(), ".next", "BUILD_ID"), "utf8")
    ).trim();
    return Response.json(
      { buildId },
      { headers: { "cache-control": "no-store" } },
    );
  } catch {
    return Response.json(
      { buildId: null },
      { headers: { "cache-control": "no-store" } },
    );
  }
}
