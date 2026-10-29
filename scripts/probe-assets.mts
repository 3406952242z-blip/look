import { readFileSync } from "node:fs";
import sharp from "sharp";

import {
  compositeBackground,
  removeNearWhiteBackground,
  upscaleImage,
} from "../apps/server/src/features/assets/image-tools.js";

const env = Object.fromEntries(
  readFileSync(new URL("../.env.local", import.meta.url), "utf8")
    .split(/\r?\n/)
    .map((line) => line.match(/^([A-Z0-9_]+)\s*=\s*(.*)$/))
    .filter(Boolean)
    .map((match) => [match![1]!, match![2]!.replace(/^["']|["']$/g, "")]),
);
const url = env.SUPABASE_URL ?? env.NEXT_PUBLIC_SUPABASE_URL;
const key = env.SUPABASE_SERVICE_ROLE_KEY;
if (!url || !key) throw new Error("SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are required");
const headers = { apikey: key, Authorization: `Bearer ${key}` };

async function rest(path: string, init: RequestInit = {}) {
  const response = await fetch(`${url}/rest/v1/${path}`, {
    ...init,
    headers: { ...headers, ...(init.headers ?? {}) },
  });
  const text = await response.text();
  if (!response.ok) throw new Error(`${init.method ?? "GET"} ${path}: ${response.status} ${text}`);
  return text ? JSON.parse(text) : null;
}

async function storageUpload(path: string, bytes: Buffer) {
  const response = await fetch(`${url}/storage/v1/object/project-assets/${path}`, {
    method: "POST",
    headers: { ...headers, "content-type": "image/png", "x-upsert": "true" },
    body: new Uint8Array(bytes),
  });
  if (!response.ok) throw new Error(`storage upload failed: ${response.status} ${await response.text()}`);
}

const users = await rest("profiles?select=id&email=eq.test%40loomic.dev&limit=1");
const userId = users[0]?.id as string | undefined;
if (!userId) throw new Error("test profile not found");
const workspaces = await rest(`workspaces?select=id&owner_user_id=eq.${userId}&limit=1`);
const workspaceId = workspaces[0]?.id as string | undefined;
if (!workspaceId) throw new Error("test workspace not found");

const input = await sharp({
  create: { width: 24, height: 16, channels: 4, background: { r: 250, g: 250, b: 248, alpha: 1 } },
})
  .composite([
    {
      input: await sharp({
        create: { width: 10, height: 10, channels: 4, background: { r: 38, g: 88, b: 190, alpha: 1 } },
      }).png().toBuffer(),
      left: 7,
      top: 3,
    },
    {
      input: await sharp({
        create: { width: 2, height: 2, channels: 4, background: { r: 232, g: 232, b: 232, alpha: 1 } },
      }).png().toBuffer(),
      left: 5,
      top: 7,
    },
  ])
  .png()
  .toBuffer();

const cutout = await removeNearWhiteBackground(input, { threshold: 238, feather: 18 });
const upscale = await upscaleImage(input, 2);
const mockup = await compositeBackground(cutout, {
  type: "gradient",
  startColor: "#18233e",
  endColor: "#e77954",
  angle: 135,
});

const outputs = [
  { name: "probe-assets-upscale-2x.png", bytes: upscale, metadata: { tool: "upscale", scale: 2 } },
  { name: "probe-assets-transparent.png", bytes: cutout, metadata: { tool: "remove-background", threshold: 238, feather: 18 } },
  { name: "probe-assets-mockup.png", bytes: mockup, metadata: { tool: "mockup", background: "gradient" } },
];
const records: Array<{ id: string; name: string; width: number; height: number; alphaMin: number; alphaMax: number }> = [];
for (const output of outputs) {
  const metadata = await sharp(output.bytes).metadata();
  const stats = await sharp(output.bytes).ensureAlpha().stats();
  const path = `${workspaceId}/library/probe-${Date.now()}-${output.name}`;
  await storageUpload(path, output.bytes);
  const rows = await rest("asset_objects", {
    method: "POST",
    headers: { "content-type": "application/json", Prefer: "return=representation" },
    body: JSON.stringify({
      workspace_id: workspaceId,
      bucket: "project-assets",
      object_path: path,
      mime_type: "image/png",
      byte_size: output.bytes.byteLength,
      created_by: userId,
      name: output.name,
      source: "tool",
      tags: ["probe", output.metadata.tool],
      width: metadata.width,
      height: metadata.height,
      metadata: output.metadata,
    }),
  });
  const row = rows[0];
  records.push({
    id: row.id,
    name: row.name,
    width: metadata.width!,
    height: metadata.height!,
    alphaMin: stats.channels[3]!.min,
    alphaMax: stats.channels[3]!.max,
  });
}

const saved = await rest(`asset_objects?select=id,name,width,height,source,tags,metadata&id=in.(${records.map((record) => record.id).join(",")})`);
console.log(JSON.stringify({
  input: { width: 24, height: 16 },
  outputs: records,
  savedRecords: saved,
  notes: {
    transparentAlpha: "cutout has alpha min 0 and max 255; mockup is opaque after composition",
    storage: "bytes uploaded to project-assets; DB stores object_path + metadata",
  },
}, null, 2));
