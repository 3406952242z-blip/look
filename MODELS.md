# 扩展模型

Look 的模型分成三类：对话、生图、视频。加一个模型是两件事——改代码登记它，配好它要用的 key。不涉及画布和前端。

本文写给「想接自己的模型或自己的网关」的部署者。如果你只用官方 API、什么都不加，可以整篇跳过。

---

## 一条硬性前提：id 必须真实存在

模型 id 写错的表现不是启动时报个警告，是运行时才炸：`404 Model "x" is not available for this group`。对话当场失败，生图当场报错，而且往往是你 demo 到一半才发现。

所以加任何模型之前，先用**它将来真要走的那把 key 和那个端点**，把可用列表列一遍：

```bash
curl -s -H "Authorization: Bearer $OPENAI_API_KEY" \
  "$OPENAI_API_BASE/models" | jq -r '.data[].id'
```

列表里出现 ≠ 能用。有些端点会把没授权的模型也列出来，真正调用时才返回 403/404。**加完必须真实生成一次再提交。**

---

## 入口 1：对话模型

文件：`apps/server/src/http/models.ts`

```ts
const OPENAI_MODELS: ModelInfo[] = [
  { id: "openai:<provider-model-id>", name: "显示名", provider: "openai" },
  // ...
];
```

三个容易忽略的点：

- 这个数组同时是 `isKnownAgentModel` 白名单。不在名单里的模型（包括用户浏览器里缓存的旧选择）在 run 解析阶段会**自动回退到默认模型**，不会 404。这是故意的，不要删。
- server 以 `--watch` 运行，保存即生效。
- 默认模型由 `.env.local` 的 `LOOMIC_AGENT_MODEL` 决定。

### 1b：阿里百炼 / DashScope 对话模型

文件：`apps/server/src/http/models.ts`（`DASHSCOPE_MODELS`）+ `apps/server/src/agent/runtime.ts`（前缀路由）

- id 用 `dashscope:<百炼模型 id>`。runtime 见到这个前缀会把该次 run 的 `openAIApiBase` 换成
  `https://dashscope.aliyuncs.com/compatible-mode/v1`，key 换成 `QWEN_IMAGE_API_KEY`，剥掉前缀后交给 OpenAI SDK。
- 百炼的**对话**模型走 compatible-mode（OpenAI 兼容的 `chat/completions`）可以直接用。
- 但百炼的**生图**模型不走 compatible，见下面入口 2b。
- key：`QWEN_IMAGE_API_KEY`。端点可用 `DASHSCOPE_API_BASE` 覆盖。

加新模型的顺序：先用上面那条 `curl` 打百炼的 `/models`（或直接发一个最小 `chat/completions`）确认 200 且有 `content` → 在 `DASHSCOPE_MODELS` 加一行 → 前端模型选择器会自动带出。

---

## 入口 2：生图模型

文件：`apps/server/src/generation/providers/openai-image.ts`

1. 在 `OPENAI_IMAGE_MODELS` 加条目，id 统一带 `openai-official/` 前缀。加完 `/api/image-models` 和前端选择器自动带出。
2. **先确认这个端点的形态**，两种可能：
   - 常规：`POST /v1/images/generations`，provider 默认就走这条。
   - 少数网关不支持 Images API（返回 `Images API is not supported for this platform`），只能走 `generateViaChat()`：`POST /v1/chat/completions`，再从返回 markdown 里解 `data:image/...;base64,`。
3. **需要给某个模型独立 key 时**（比如单模型授权的 key）：
   - `.env.local` 加一个新变量，例如 `GEMINI_IMAGE_API_KEY`。
   - 在 `clientFor(model)` 里加分支返回专用的 `OpenAI` 实例。**主 key 不要动**——一个模型的特例不该影响其他模型。
4. 尺寸/质量：`SIZES` 表按宽高比登记。走 chat 出图的模型，尺寸由模型自己决定。

### 2b：阿里百炼 / DashScope 生图 —— 独立 provider

文件：`apps/server/src/generation/providers/qwen-image.ts`（`register-all.ts` 会按 key 是否存在自动注册）

**协议不是 OpenAI 兼容**，compatible-mode 会报 `Unsupported model`。必须走原生同步端点：

```
POST https://dashscope.aliyuncs.com/api/v1/services/aigc/multimodal-generation/generation
body: {
  model,
  input:      { messages: [{ role: "user", content: [{ text }] }] },
  parameters: { size: "W*H", n }
}
```

结果在 `output.choices[0].message.content[0].image`，是一个签名 OSS URL。服务端会先把它下载成 dataURL 再返回，绕开浏览器 CORS。

key：`QWEN_IMAGE_API_KEY`；端点可用 `QWEN_IMAGE_BASE_URL` 覆盖。

---

## 入口 3：视频模型（骨架已就位）

- 路由：`POST /api/agent/generate-video`（`apps/server/src/http/generate.ts`）
- 分发位：`apps/server/src/generation/video-generation.ts`
- 每个用户的视频 key 字段思路和生图一致（`user_api_configs`）

接一个真实视频 provider 的时候，按生图那套照做：注册 provider → 探明端点形态 → 真实生成一次验收。

---

## 验收清单（每加一个模型都走一遍）

1. `GET /api/models` 或 `/api/image-models` 里能看到它。
2. 真实调用一次，出图/出字成功——不是只看列表里有。
3. 填一个无效的旧 id，确认被白名单拦下并回退，对话不崩。
4. 提交。