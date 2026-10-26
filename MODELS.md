# MODELS.md — 模型接入入口维护手册

> 以后给 Look 加模型（大脑 / 生图 / 视频）照这里做。最后更新：2026-10-24。

## 铁律

**模型 id 必须与中转站实测一致。** 加任何模型前先验证它真实存在：

```bash
# 用 .env.local 里的 OPENAI_API_KEY 查中转站实际提供的模型
curl -s -H "Authorization: Bearer *** <OPENAI_API_KEY>)" \
  $OPENAI_API_BASE/models | jq -r '.data[].id'
```

虚标的后果是实打实的：`404 Model "x" is not available for this group` → 对话直接失败、生图直接报错。
**加完必须真实生成一次再交付。**

## 入口 1：大脑（对话）模型

文件：`apps/server/src/http/models.ts`

```ts
const OPENAI_MODELS: ModelInfo[] = [
  { id: "openai:<中转站真实id>", name: "显示名", provider: "openai" },
  // ...
];
```

- 该数组同时是 `isKnownAgentModel` 白名单 → 不在名单的模型（含用户 localStorage 缓存的旧选择）在 run 解析时**自动回退默认模型**，不会 404
- server 是 `--watch`，保存即生效
- 默认模型在 `.env.local` 的 `LOOMIC_AGENT_MODEL`

## 入口 2：生图模型

文件：`apps/server/src/generation/providers/openai-image.ts`

1. `OPENAI_IMAGE_MODELS` 加条目（id 统一前缀 `openai-official/`）→ `/api/image-models` 与前端选择器自动带出
2. **先探明中转站的端点形态**：
   - 常规：`POST /v1/images/generations`（本 provider 默认路径）
   - 特例（如 `gemini-3.1-flash-image`）：中转站报 `Images API is not supported for this platform` → 走 `generateViaChat()`：`POST /v1/chat/completions`，从返回的 markdown 里解 `data:image/...;base64,`
3. **需要独立 key 时**（单模型授权的 key）：
   - `.env.local` 加新键（例：`GEMINI_IMAGE_API_KEY`）
   - `clientFor(model)` 加分支，返回专用 `OpenAI` 实例——**主 key 不动**
4. 尺寸/质量参数：`SIZES` 表按宽高比登记；chat 出图模式由模型自决尺寸

## 入口 2b：千问 / 阿里百炼（DashScope）生图 — 独立 provider

文件：`apps/server/src/generation/providers/qwen-image.ts`（`register-all.ts` 已按 key 存在自动注册）

- **协议不是 OpenAI 兼容**（compatible-mode 会报 `Unsupported model`），必须走原生同步端点：
  `POST https://dashscope.aliyuncs.com/api/v1/services/aigc/multimodal-generation/generation`
  body：`{ model, input: { messages: [{ role: "user", content: [{ text }] }] }, parameters: { size: "W*H", n } }`
- 响应在 `output.choices[0].message.content[0].image`（签名 OSS URL，服务端下载转 dataURL 规避 CORS）
- 密钥：`.env.local` 的 `QWEN_IMAGE_API_KEY`（可选 `QWEN_IMAGE_BASE_URL` 覆盖端点）
- **已实测通过的 8 个模型**（2026-10-26 批量探测）：qwen-image-3.0 / 3.0-pro / 2.1-pro / 2.0-pro / 2.0、wan2.7-image-pro / wan2.7-image、z-image-turbo
  （`qwen-flash-character` 400 不是生图；加新模型前先跑同样的真实生成探测）

## 入口 3：视频模型（预留）

- 路由已就位：`POST /api/agent/generate-video`（`http/generate.ts`）
- 分发位：`apps/server/src/generation/video-generation.ts`
- per-user 视频 key 字段思路同生图（`user_api_configs`）
- 拿到视频 API key 后：按生图模式照抄（注册 provider → 探端点 → 真实生成验收）

## 验收清单（每个新模型）

1. `GET /api/models`（或 `/api/image-models`）里能看到它
2. 真实调用一次成功出图/出字（不是只看列表）
3. 无效/旧模型 id 被白名单拦下并回退（对话不崩）
4. commit + push（同步约定）
