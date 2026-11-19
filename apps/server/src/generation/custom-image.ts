/**
 * 自定义端点的图片执行器。
 *
 * 支持四种协议，覆盖绝大多数服务商：
 *   openai       POST {base}/images/generations | /images/edits（有无参考图自动切）
 *   openai-chat  POST {base}/chat/completions，从回复里挖图片（Gemini 兼容网关常用）
 *   replicate    POST {base}/predictions → 轮询 urls.get
 *   raw          直接 POST 到 baseUrl，body 由 extraBody 说了算（各家私有协议兜底）
 *
 * 模型名不做任何校验——用户填什么就发给上游什么。「支持所有模型」这句话的
 * 兑现点就在这里。
 */

import type {
  GeneratedImage,
  ImageGenerateParams,
} from "./types.js";
import { GenerationError, fetchAsBase64 } from "./utils.js";
import {
  buildAuth,
  buildUrl,
  pollUntilDone,
  readUpstreamError,
  type CustomEndpointConfig,
} from "./custom-endpoint.js";

const PROVIDER = "custom";

/** 画幅 → OpenAI 的 size 参数。自定义端点未必认这些比例，认不出就退回 1024x1024。 */
function sizeFor(aspectRatio: string | undefined): string {
  switch (aspectRatio) {
    case "16:9":
      return "1536x1024";
    case "9:16":
      return "1024x1536";
    case "4:3":
      return "1408x1056";
    case "3:4":
      return "1056x1408";
    default:
      return "1024x1024";
  }
}

/** 从各种奇怪的返回体里挖出图片地址或 base64。 */
function harvestImageUrls(body: unknown): string[] {
  const urls: string[] = [];
  const walk = (node: unknown, keyHint = ""): void => {
    if (!node) return;
    if (typeof node === "string") {
      // OpenAI 官方的返回是 { data: [{ b64_json: "..." }] } —— 纯 base64，没有
      // data: 前缀，也不是 URL。只认 URL 的解析器在这里会全军覆没，
      // 而恰恰上游越「标准」越容易踩这个坑。
      if (/^(b64_json|b64|base64|imageBase64|image)$/i.test(keyHint) && node.length > 64) {
        urls.push(`data:image/png;base64,${node}`);
        return;
      }
      if (/^https?:\/\//.test(node) || node.startsWith("data:image/")) {
        urls.push(node);
      }
      return;
    }
    if (Array.isArray(node)) {
      for (const item of node) walk(item, keyHint);
      return;
    }
    if (typeof node === "object") {
      for (const [k, value] of Object.entries(node as Record<string, unknown>)) {
        walk(value, k);
      }
    }
  };
  walk(body);
  // 只要图片，别把请求里回显的提示词 URL 也算进来
  return urls.filter(
    (u) =>
      u.startsWith("data:image/") ||
      /\.(png|jpe?g|webp)(\?|$)/i.test(u) ||
      /\/image/i.test(u),
  );
}

async function toGeneratedImage(url: string): Promise<GeneratedImage> {
  // 统一成 base64 data URL：上游图床的链接有效期可能很短，直接存链接会过期
  if (url.startsWith("data:")) {
    const mime = /^data:([^;]+);/.exec(url)?.[1] ?? "image/png";
    return { url, mimeType: mime, width: 0, height: 0 };
  }
  const { data, mimeType } = await fetchAsBase64(PROVIDER, url);
  return { url: `data:${mimeType};base64,${data}`, mimeType, width: 0, height: 0 };
}

export async function generateWithCustomEndpoint(
  cfg: CustomEndpointConfig,
  params: ImageGenerateParams,
): Promise<GeneratedImage> {
  const { headers, query } = buildAuth(cfg);
  const hasRefs = Boolean(params.inputImages?.length);
  const bodyBase: Record<string, unknown> = {
    model: params.model,
    prompt: params.prompt,
    n: 1,
    ...cfg.extraBody,
  };

  if (cfg.protocol === "replicate") {
    // Replicate 的 input 形状各家模型都不同，全交给 extraBody，只补常用的两个
    const input: Record<string, unknown> = {
      prompt: params.prompt,
      ...(hasRefs ? { image: params.inputImages?.[0] } : {}),
      ...cfg.extraBody,
    };
    const res = await fetch(buildUrl(cfg.baseUrl, "/predictions", query), {
      method: "POST",
      headers: { ...headers, "Content-Type": "application/json" },
      body: JSON.stringify({ version: params.model, input }),
    });
    if (!res.ok) throw await readUpstreamError(res, PROVIDER);
    const created = (await res.json()) as {
      urls?: { get?: string };
      id?: string;
      status?: string;
      error?: string;
    };
    if (created.error) {
      throw new GenerationError(PROVIDER, "generation_failed", created.error);
    }
    const pollUrl =
      created.urls?.get ?? buildUrl(cfg.baseUrl, `/predictions/${created.id}`, {});
    const output = await pollUntilDone({
      url: pollUrl,
      headers,
      provider: PROVIDER,
      interpret: (raw) => {
        const b = raw as { status?: string; output?: unknown; error?: unknown };
        if (b.status === "failed" || b.status === "canceled") {
          return { done: false, failed: String(b.error ?? b.status) };
        }
        if (b.status === "succeeded") return { done: true, output: b.output };
        return { done: false };
      },
    });
    const first = harvestImageUrls(output)[0];
    if (!first) {
      throw new GenerationError(PROVIDER, "empty_output", "上游没返回图片地址");
    }
    return toGeneratedImage(first);
  }

  if (cfg.protocol === "openai-chat") {
    const content: unknown[] = [{ type: "text", text: params.prompt }];
    for (const img of params.inputImages ?? []) {
      content.push({ type: "image_url", image_url: { url: img } });
    }
    const res = await fetch(buildUrl(cfg.baseUrl, "/chat/completions", query), {
      method: "POST",
      headers: { ...headers, "Content-Type": "application/json" },
      body: JSON.stringify({
        model: params.model,
        messages: [{ role: "user", content }],
        ...cfg.extraBody,
      }),
    });
    if (!res.ok) throw await readUpstreamError(res, PROVIDER);
    const body = await res.json();
    const first = harvestImageUrls(body)[0];
    if (!first) {
      throw new GenerationError(
        PROVIDER,
        "empty_output",
        "这个端点没返回图片（openai-chat 协议要求回复里带图片 URL 或 data URL）",
      );
    }
    return toGeneratedImage(first);
  }

  if (cfg.protocol === "raw") {
    const res = await fetch(buildUrl(cfg.baseUrl, "", query), {
      method: "POST",
      headers: { ...headers, "Content-Type": "application/json" },
      body: JSON.stringify(bodyBase),
    });
    if (!res.ok) throw await readUpstreamError(res, PROVIDER);
    const first = harvestImageUrls(await res.json())[0];
    if (!first) {
      throw new GenerationError(PROVIDER, "empty_output", "上游没返回图片地址");
    }
    return toGeneratedImage(first);
  }

  // openai 协议：有参考图走 edits（multipart），没有走 generations（JSON）
  if (hasRefs) {
    const form = new FormData();
    form.set("model", params.model);
    form.set("prompt", params.prompt);
    form.set("n", "1");
    for (const [k, v] of Object.entries(cfg.extraBody)) {
      if (typeof v === "string") form.set(k, v);
      else form.set(k, JSON.stringify(v));
    }
    for (const [i, img] of (params.inputImages ?? []).entries()) {
      const blob = await (await fetch(img)).blob();
      const name = `ref-${i}.png`;
      form.set(
        i === 0 ? "image" : `image[${i}]`,
        new File([blob], name, { type: blob.type || "image/png" }),
      );
    }
    if (params.mask) {
      const maskBlob = await (await fetch(params.mask)).blob();
      form.set("mask", new File([maskBlob], "mask.png", { type: "image/png" }));
    }
    const res = await fetch(buildUrl(cfg.baseUrl, "/images/edits", query), {
      method: "POST",
      headers,
      body: form,
    });
    if (!res.ok) throw await readUpstreamError(res, PROVIDER);
    const first = harvestImageUrls(await res.json())[0];
    if (!first) {
      throw new GenerationError(PROVIDER, "empty_output", "上游没返回图片地址");
    }
    return toGeneratedImage(first);
  }

  const res = await fetch(buildUrl(cfg.baseUrl, "/images/generations", query), {
    method: "POST",
    headers: { ...headers, "Content-Type": "application/json" },
    body: JSON.stringify({
      ...bodyBase,
      size: sizeFor(params.aspectRatio),
    }),
  });
  if (!res.ok) throw await readUpstreamError(res, PROVIDER);
  const first = harvestImageUrls(await res.json())[0];
  if (!first) {
    throw new GenerationError(PROVIDER, "empty_output", "上游没返回图片地址");
  }
  return toGeneratedImage(first);
}