import type { FastifyInstance } from "fastify";

import { type ModelInfo, modelListResponseSchema } from "@loomic/shared";
import type { ServerEnv } from "../config/env.js";

// ONLY models the configured relay (quya) actually serves. Anything else
// in this list hard-fails runs with 404 "not available for this group" —
// verified against GET /v1/models on 2026-10-24 (5 ids total).
const OPENAI_MODELS: ModelInfo[] = [
  { id: "openai:gpt-6.1-sol", name: "GPT-6.1 Sol", provider: "openai" },
  { id: "openai:gpt-6-sol", name: "GPT-6 Sol", provider: "openai" },
  { id: "openai:gpt-6-astra", name: "GPT-6 Astra", provider: "openai" },
  { id: "openai:gpt-5.6-sol", name: "GPT-5.6 Sol", provider: "openai" },
  { id: "openai:gpt-5.6-terra", name: "GPT-5.6 Terra", provider: "openai" },
];

// DashScope (Alibaba) — OpenAI-compatible endpoint with its OWN base URL and
// key (QWEN_IMAGE_API_KEY). Runtime swaps openAIApiBase/Key per-run when it
// sees a "dashscope:" prefix (verified 2026-10-26 against /v1/chat/completions).
const DASHSCOPE_MODELS: ModelInfo[] = [
  { id: "dashscope:qwen3.8-max", name: "Qwen 3.8 Max", provider: "openai" },
  { id: "dashscope:qwen3.8-flash", name: "Qwen 3.8 Flash", provider: "openai" },
  {
    id: "dashscope:deepseek-v4-pro-0813",
    name: "DeepSeek V4 Pro",
    provider: "openai",
  },
  { id: "dashscope:glm-5.3", name: "GLM 5.3", provider: "openai" },
];

const GOOGLE_MODELS: ModelInfo[] = [
  // Gemini 3 series (Preview)
  {
    id: "google:gemini-3.1-pro-preview",
    name: "Gemini 3.1 Pro",
    provider: "google",
  },
  {
    id: "google:gemini-3-flash-preview",
    name: "Gemini 3 Flash",
    provider: "google",
  },
  {
    id: "google:gemini-3.1-flash-lite-preview",
    name: "Gemini 3.1 Flash Lite",
    provider: "google",
  },
  // Gemini 2.5 series (GA)
  { id: "google:gemini-2.5-pro", name: "Gemini 2.5 Pro", provider: "google" },
  {
    id: "google:gemini-2.5-flash",
    name: "Gemini 2.5 Flash",
    provider: "google",
  },
  {
    id: "google:gemini-2.5-flash-lite",
    name: "Gemini 2.5 Flash Lite",
    provider: "google",
  },
];

/**
 * Every agent model id this deployment is willing to run. Client-supplied
 * overrides (localStorage pin, stale sessions) that are not in this list are
 * ignored at run resolution and fall back to the configured default — a
 * delisted/typo'd model must never hard-fail a run again.
 */
const ALL_KNOWN_AGENT_MODELS = new Set([
  ...OPENAI_MODELS.map((m) => m.id),
  ...GOOGLE_MODELS.map((m) => m.id),
  ...DASHSCOPE_MODELS.map((m) => m.id),
]);

export function isKnownAgentModel(modelId: string): boolean {
  return ALL_KNOWN_AGENT_MODELS.has(modelId);
}

export async function registerModelRoutes(
  app: FastifyInstance,
  env: ServerEnv,
) {
  app.get("/api/models", async (_request, reply) => {
    const models: ModelInfo[] = [];
    if (env.openAIApiKey) models.push(...OPENAI_MODELS);
    if (env.googleApiKey || env.googleVertexProject)
      models.push(...GOOGLE_MODELS);
    if (process.env.QWEN_IMAGE_API_KEY?.trim())
      models.push(...DASHSCOPE_MODELS);
    return reply.code(200).send(modelListResponseSchema.parse({ models }));
  });

  // ── P0 设置页：模型服务可视化状态（不暴露任何密钥）──────────────
  app.get("/api/providers/status", async (_request, reply) => {
    const maskKey = (key?: string) =>
      key ? `${key.slice(0, 6)}…${key.slice(-4)}` : null;
    const providers = [
      {
        id: "openai",
        name: "OpenAI 兼容接口",
        role: "Agent 大脑 + 图片(gpt-image-2) + 图片编辑",
        configured: Boolean(env.openAIApiKey),
        baseUrl: env.openAIApiBase ?? "https://api.openai.com/v1",
        keyHint: maskKey(env.openAIApiKey),
        modelCount: env.openAIApiKey ? OPENAI_MODELS.length : 0,
        envVars: "OPENAI_API_KEY / OPENAI_API_BASE",
        reserved: false,
      },
      {
        id: "google",
        name: "Google Gemini / Imagen / Veo",
        role: "Agent 大脑 + Imagen 图片 + Veo 视频",
        configured: Boolean(env.googleApiKey),
        baseUrl: "https://generativelanguage.googleapis.com",
        keyHint: maskKey(env.googleApiKey),
        modelCount: env.googleApiKey ? GOOGLE_MODELS.length : 0,
        envVars: "GOOGLE_API_KEY",
        reserved: false,
      },
      {
        id: "vertex",
        name: "Google Vertex AI",
        role: "企业级 Gemini / Imagen / Veo（服务账号）",
        configured: Boolean(env.googleVertexProject),
        baseUrl: env.googleVertexLocation ?? "global",
        keyHint: env.googleApplicationCredentials ? "服务账号 JSON" : null,
        modelCount: 0,
        envVars: "GOOGLE_VERTEX_PROJECT / GOOGLE_APPLICATION_CREDENTIALS",
        reserved: false,
      },
      {
        id: "replicate",
        name: "Replicate",
        role: "视频(Kling/Seedance/Veo/Wan) + Flux/nano-banana 图片",
        configured: Boolean(env.replicateApiToken),
        baseUrl: "https://api.replicate.com",
        keyHint: maskKey(env.replicateApiToken),
        modelCount: 0,
        envVars: "REPLICATE_API_TOKEN",
        reserved: false,
      },
      {
        id: "metaso",
        name: "Metaso MiniMax H3",
        role: "视频生成",
        configured: Boolean(env.metasoApiKey),
        baseUrl: env.metasoApiBase ?? "https://metaso.cn/api/minimax/",
        keyHint: maskKey(env.metasoApiKey),
        modelCount: 0,
        envVars: "METASO_API_KEY",
        reserved: false,
      },
      {
        id: "volces",
        name: "火山方舟 Seedance（官方 API）",
        role: "视频生成 · 接入位已预留",
        configured: false,
        baseUrl: "https://ark.cn-beijing.volces.com",
        keyHint: null,
        modelCount: 0,
        envVars: "VOLCES_API_KEY（预留）",
        reserved: true,
      },
      {
        id: "3d",
        name: "3D 生成 Tripo / Meshy",
        role: "文生3D / 图生3D · 接入位已预留（P2）",
        configured: false,
        baseUrl: null,
        keyHint: null,
        modelCount: 0,
        envVars: "TRIPO_API_KEY / MESHY_API_KEY（预留）",
        reserved: true,
      },
    ];
    return reply.code(200).send({ providers });
  });
}
