/**
 * One-off: move inline base64 canvas images into Storage.
 *
 * Canvases saved before the write path was fixed kept whole photos inline in
 * `content.files[..].dataURL`, which made every load a multi-megabyte transfer.
 * This walks every canvas with the service role, uploads each base64 file to
 * `project-assets/canvas-files/<workspaceId>/<canvasId>/<fileId>.<ext>` (the
 * workspace prefix is what the storage policy checks), and rewrites the row with
 * an `oss://` marker. Idempotent: files already marked are skipped.
 *
 * Usage: node scripts/migrate-canvas-files.mjs [--dry]
 */
import { readFileSync } from "node:fs";

const env = Object.fromEntries(
  readFileSync(new URL("../.env.local", import.meta.url), "utf8")
    .split(/\r?\n/)
    .map((l) => l.match(/^([A-Z0-9_]+)\s*=\s*(.*)$/))
    .filter(Boolean)
    .map((m) => [m[1], m[2].replace(/^["']|["']$/g, "")]),
);

const SUPA = env.NEXT_PUBLIC_SUPABASE_URL.replace(/\/$/, "");
const KEY = env.SUPABASE_SERVICE_ROLE_KEY;
const BUCKET = "project-assets";
const MARKER = "oss://";
const DRY = process.argv.includes("--dry");

const H = { apikey: KEY, Authorization: `Bearer ${KEY}` };

const extOf = (mime) =>
  ({
    "image/png": "png",
    "image/jpeg": "jpg",
    "image/webp": "webp",
    "image/svg+xml": "svg",
    "image/gif": "gif",
  })[mime] ?? "bin";

const rows = await (
  await fetch(`${SUPA}/rest/v1/canvases?select=id,project_id,content`, {
    headers: H,
  })
).json();

const projectIds = [...new Set(rows.map((r) => r.project_id).filter(Boolean))];
const projects = projectIds.length
  ? await (
      await fetch(
        `${SUPA}/rest/v1/projects?select=id,workspace_id&id=in.(${projectIds.join(",")})`,
        { headers: H },
      )
    ).json()
  : [];
const workspaceOf = new Map(projects.map((p) => [p.id, p.workspace_id]));

let scanned = 0;
let extracted = 0;
let bytesFreed = 0;

for (const row of rows) {
  const files = row.content?.files ?? {};
  const tiny = Object.entries(files).filter(([, f]) =>
    f?.dataURL?.startsWith(MARKER),
  );
  if (tiny.length === Object.keys(files).length) continue;
  scanned++;

  const workspaceId = workspaceOf.get(row.project_id);
  const nextFiles = { ...files };
  let changed = false;

  for (const [fileId, file] of Object.entries(files)) {
    const dataURL = file?.dataURL;
    if (typeof dataURL !== "string" || !dataURL.startsWith("data:")) continue;
    const m = dataURL.match(/^data:([^;]+);base64,(.+)$/s);
    if (!m) continue;

    const [, mime, b64] = m;
    const objectPath = workspaceId
      ? `canvas-files/${workspaceId}/${row.id}/${fileId}.${extOf(mime)}`
      : `canvas-files/${row.id}/${fileId}.${extOf(mime)}`;

    if (DRY) {
      console.log(
        `[dry] ${row.id} ${fileId} ${(b64.length / 1024).toFixed(0)}KB -> ${objectPath}`,
      );
      continue;
    }

    const up = await fetch(
      `${SUPA}/storage/v1/object/${BUCKET}/${objectPath}`,
      {
        method: "POST",
        headers: { ...H, "content-type": mime, "x-upsert": "true" },
        body: Buffer.from(b64, "base64"),
      },
    );
    if (!up.ok) {
      console.log(
        `upload FAILED ${up.status} ${row.id}/${fileId}: ${(await up.text()).slice(0, 120)}`,
      );
      continue;
    }

    bytesFreed += b64.length;
    nextFiles[fileId] = {
      ...file,
      dataURL: `${MARKER}${BUCKET}/${objectPath}`,
    };
    changed = true;
    extracted++;
  }

  if (changed) {
    const patch = await fetch(`${SUPA}/rest/v1/canvases?id=eq.${row.id}`, {
      method: "PATCH",
      headers: {
        ...H,
        "content-type": "application/json",
        Prefer: "return=minimal",
      },
      body: JSON.stringify({ content: { ...row.content, files: nextFiles } }),
    });
    if (!patch.ok) console.log(`patch FAILED ${patch.status} for ${row.id}`);
  }
}

console.log(
  `canvases=${rows.length} withInlineFiles=${scanned} filesExtracted=${extracted} freed=${(bytesFreed / 1024 / 1024).toFixed(2)}MB`,
);
