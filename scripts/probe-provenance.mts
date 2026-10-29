/**
 * Provenance proof without paying for a generation: insert an existing stored image with
 * provenance metadata, read the element back, then remove it.
 */
import { readFileSync } from "node:fs";

const env = Object.fromEntries(
  readFileSync(new URL("../.env.local", import.meta.url), "utf8")
    .split(/\r?\n/)
    .map((l) => l.match(/^([A-Z0-9_]+)\s*=\s*(.*)$/))
    .filter((m) => m !== null)
    .map((m) => [m[1], m[2].replace(/^["']|["']$/g, "")]),
);

const { registerAllProviders } = await import(
  "../apps/server/src/generation/providers/register-all.js"
);
const { loadServerEnv } = await import("../apps/server/src/config/env.js");
const { insertImageElement } = await import(
  "../apps/server/src/features/canvas/canvas-element-writer.js"
);
registerAllProviders(loadServerEnv());

const url = env.NEXT_PUBLIC_SUPABASE_URL;
const key = env.SUPABASE_SERVICE_ROLE_KEY;
const H = { apikey: key, authorization: `Bearer ${key}`, "content-type": "application/json" };

const canvasId = "2c4abece-990e-4934-819e-ef80860911f5";

// Reuse a real image we already produced: the public URL holds the storage path.
const commissions = await (
  await fetch(`${url}/rest/v1/design_commissions?select=last_image_url&last_image_url=not.is.null&limit=1`, {
    headers: H,
  })
).json();
const publicUrl = commissions?.[0]?.last_image_url as string | undefined;
if (!publicUrl) throw new Error("no commission image to reuse");
const objectPath = publicUrl.split("/project-assets/")[1];
if (!objectPath) throw new Error(`cannot derive path from ${publicUrl}`);
console.log("reusing object:", objectPath);

const readCanvas = async () => {
  const rows = await fetch(`${url}/rest/v1/canvases?select=content&id=eq.${canvasId}`, {
    headers: H,
  }).then((r) => r.json());
  return rows[0];
};

const writeCanvas = async (content: unknown) => {
  await fetch(`${url}/rest/v1/canvases?id=eq.${canvasId}`, {
    method: "PATCH",
    headers: { ...H, prefer: "return=minimal" },
    body: JSON.stringify({ content }),
  });
};

// Minimal chainable stand-in for the supabase client that insertImageElement expects.
function canvasBuilder() {
  let pendingUpdate: Record<string, unknown> | null = null;
  const builder: Record<string, unknown> = {
    select: () => builder,
    eq: () => builder,
    single: async () => ({ data: await readCanvas(), error: null }),
    update: (payload: Record<string, unknown>) => {
      pendingUpdate = payload;
      return builder;
    },
    then: async (resolve: (value: { error: null }) => unknown) => {
      if (pendingUpdate?.content) await writeCanvas(pendingUpdate.content);
      return resolve({ error: null });
    },
  };
  return builder;
}

const client = {
  from: () => canvasBuilder(),
  storage: {
    from: () => ({
      download: async (path: string) => {
        const response = await fetch(`${url}/storage/v1/object/project-assets/${path}`, {
          headers: { apikey: key, authorization: `Bearer ${key}` },
        });
        if (!response.ok) return { data: null, error: { message: `HTTP ${response.status}` } };
        return { data: await response.blob(), error: null };
      },
    }),
  },
};

const result = await insertImageElement(
  client,
  {
    canvasId,
    objectPath,
    width: 512,
    height: 512,
    mimeType: "image/png",
    title: "provenance probe",
    provenance: {
      model: "openai-official/gemini-3.1-flash-image",
      prompt: "深墨绿底，中央一枚手绘感的咖啡豆线稿",
      runId: "probe-run-1",
      source: "probe",
    },
  },
);
console.log("inserted element:", result.elementId);

const check = await fetch(`${url}/rest/v1/canvases?select=content&id=eq.${canvasId}`, {
  headers: H,
}).then((r) => r.json());
const elements = check[0]?.content?.elements ?? [];
const element = elements.find((e) => e.id === result.elementId);
console.log("customData:", JSON.stringify(element?.customData));

// Clean up so the probe leaves no residue on the canvas.
const cleaned = elements.filter((e) => e.id !== result.elementId);
await fetch(`${url}/rest/v1/canvases?id=eq.${canvasId}`, {
  method: "PATCH",
  headers: { ...H, prefer: "return=minimal" },
  body: JSON.stringify({ content: { ...check[0].content, elements: cleaned } }),
});
console.log("cleaned, elements now:", cleaned.length);