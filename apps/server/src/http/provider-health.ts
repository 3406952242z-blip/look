import type { FastifyInstance } from "fastify";

import { getProviderHealth } from "../generation/provider-catalog.js";

// ---------------------------------------------------------------------------
// 模型接口体检
//
// 供应商清单在 generation/provider-catalog.ts，这里只负责把它摆到接口上。
// 加一家供应商不用再改这个文件 —— 之前千问 / OpenAI / Gemini 三家是写死的，
// 其余供应商（火山、Replicate、Vertex、Metaso）压根不会出现在体检结果里。
// ---------------------------------------------------------------------------

export async function registerProviderHealthRoutes(app: FastifyInstance) {
  app.get("/api/provider-health", async (request, reply) => {
    const force = (request.query as { refresh?: string })?.refresh === "1";
    const { list, cached, checkedAt } = await getProviderHealth(force);
    return reply.send({ providers: list, cached, checkedAt });
  });
}
