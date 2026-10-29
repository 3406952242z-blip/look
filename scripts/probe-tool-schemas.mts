/**
 * The failure that made agent runs reply "处理过程中遇到问题" was not the model:
 * LangChain converts each tool's zod schema to JSON Schema before calling the model, and
 * a ZodEffects (z.preprocess / z.transform) cannot be represented. This probe performs
 * that conversion for every tool the main agent exposes, so the regression is caught in
 * a second instead of surfacing as a generic apology in the UI.
 */
import { loadServerEnv } from "../apps/server/src/config/env.js";
import { createMainAgentTools } from "../apps/server/src/agent/tools/index.js";

const { zodToJsonSchema } = (await import("zod-to-json-schema")) as unknown as {
  zodToJsonSchema: (schema: unknown) => { type?: string };
};

loadServerEnv();

const tools = createMainAgentTools(
  { execute: async () => ({ ok: true }), executeStream: async () => ({ ok: true }) } as never,
  { createUserClient: () => ({ from: () => ({}) }) },
);

let failures = 0;
for (const tool of tools as unknown as { name: string; schema?: unknown }[]) {
  if (!tool.schema) {
    console.log(`- ${tool.name}: no schema`);
    continue;
  }
  try {
    const jsonSchema = zodToJsonSchema(tool.schema);
    console.log(`OK   ${tool.name} -> ${jsonSchema.type ?? "object"}`);
  } catch (error) {
    failures += 1;
    console.log(`FAIL ${tool.name} -> ${(error as Error).message}`);
  }
}

console.log(`\n${tools.length} tools, ${failures} cannot be converted`);
process.exit(failures === 0 ? 0 : 1);
