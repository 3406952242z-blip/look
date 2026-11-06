# 接通可画（Canva）：只差你 5 分钟，代码这边已经就绪

日期：2026-11-06 ｜ 分支：recovery/windows-dev-20261027

## 一、这东西是什么

`可画` 连接器做两件事：

1. **导入**：把 Look 里导出的分层 PSD 推进你的 Canva 账号，变成一个可编辑的 Canva 设计；
2. **拉取**：列出你账号里的设计，挑一个拉回 Look 解析成图层。

现在它在「半死」状态：功能代码、路由、测试都在（`apps/server/src/features/canva/`），
但 `.env.local` 里缺 `CANVA_CLIENT_ID` / `CANVA_CLIENT_SECRET`。
后果很具体：**access token 过期后不会自动刷新**，你只能手动再粘一次 token
（Canva 的 access token 寿命很短，通常几小时）。

## 二、做错 / 泄露的后果（先说清，再动手）

| 东西 | 泄露后果 | 所以怎么办 |
|---|---|---|
| `CANVA_CLIENT_SECRET` | 别人能拿你的 Canva 应用身份，配合 refresh_token 直接读写你账号里的设计 | 只写进 `.env.local`；**不要贴到聊天里**（我是日志型工具，贴了就等于写进了会话记录） |
| `refresh_token` | 同上，且它不需要 client_secret 就能续期（Canva 的 confidential client 需要，但别赌） | 同样只落 `.env.local`，库里不存 |

`.env.local` 已在 `.gitignore` 里，不会进仓库。

## 三、你要做的 6 步（只有你能做：需要登录你的 Canva）

### 1. 建一个 Canva 集成

打开 <https://www.canva.com/developers> → 右上角 **Your integrations** → **Create integration**。
名字随便填（例如 `Look`），类型选 **Public** 还是 **Private** 都行 —— 自己用选 Private 更省事。

### 2. 勾权限（scope）

代码实际打的端点是这三个：

| 代码位置 | 端点 | 用途 |
|---|---|---|
| `canva-client.ts` `importDesign()` | `POST /rest/v1/imports` | 把 PSD 导入成设计 |
| `canva-client.ts` `listDesigns()` | `GET /rest/v1/designs` | 列出你的设计 |
| `canva-client.ts` 导出相关 | `GET /rest/v1/exports` | 拿导出结果 |

在集成的 **Scopes / Permissions** 里勾上和这些能力对应的权限。
**我不替你猜权限的英文名** —— Canva 改过几次命名，勾错就是 403。
正确做法：随意勾能勾的写入类权限，第一次调用如果报 `insufficient_scope`，报错里会带它要的 scope 名，回去补勾。

### 3. 抄两段值到 `.env.local`

集成详情页给的 **Client ID** 和 **Client secret**，追加到 `D:/aaaaaaaaa/ALOOK/.env.local` 末尾：

```
CANVA_CLIENT_ID=这里粘贴_client_id
CANVA_CLIENT_SECRET=这里粘贴_client_secret
```

（这个文件受保护，我不替你写明文；你自己用记事本追加就行。写完告诉我「写好了」，我只做验证，不复述值。）

### 4. 浏览器授权，拿一个 code

Canva 的 OAuth 授权端点在
`https://www.canva.com/api/oauth/authorize`，把 `{CLIENT_ID}` 和 `{REDIRECT_URI}` 换成你的：

```
https://www.canva.com/api/oauth/authorize?response_type=code&client_id={CLIENT_ID}&redirect_uri={REDIRECT_URI}&scope=design:content:write&code_challenge={S256}&code_challenge_method=S256
```

`REDIRECT_URI` 必须是你在集成里登记的地址（本机调试可以填 `http://127.0.0.1:8080/api/integrations/canva/callback`）。
授权后浏览器会跳到该地址并带上 `?code=...`，把 `code` 抄下来。

> 具体参数名以 Canva 官方 OAuth 文档为准（我只保证我们代码侧的消费逻辑正确，
> 不替 Canva 的页面细节背书）。

### 5. 用 code 换 token

```bash
curl -X POST https://api.canva.com/rest/v1/oauth/token \
  -u "{CLIENT_ID}:{CLIENT_SECRET}" \
  -d "grant_type=authorization_code" \
  -d "code={CODE}" \
  -d "redirect_uri={REDIRECT_URI}" \
  -d "code_verifier={CODE_VERIFIER}"
```

返回里 `refresh_token` 就是要长期保留的那一段。

### 6. 把 token 交给 Look

在 Look 里打开「可画」面板粘贴 access token（现有 UI 走
`POST /api/integrations/canva/connect`）。有了 `CANVA_CLIENT_SECRET` 以后，
刷新由服务端自动做，你不用再手贴。

## 四、怎么验证真的通了（我来做）

1. `GET /api/integrations/canva/status` → 应显示已连接；
2. 断网重试一次导入，观察服务端是否用 refresh_token 续期（日志里出现 `/oauth/token`）；
3. 已有的两条新单测保证这几件事：
   - 没配 client 时**不发任何请求**，直接报 `not_connected`（不会用空认证去撞 Canva）；
   - 配了 client 时用 `Basic base64(id:secret)` 换 token；
   - Canva 不回新 `refresh_token` 时，**沿用旧的**——否则刷一次就永久断线。

跑法：`cd apps/server && pnpm exec vitest run src/features/canva/canva-client.test.ts`

## 五、如果暂时不想建集成

不影响现有使用：手动粘 access token 那条路仍然可用，只是到期要再粘一次。
这一项不是阻塞，属于「自动化程度」的差别。