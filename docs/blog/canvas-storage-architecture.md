# 我们如何把一个 AI 设计工具的画布从 base64 里救出来

> 一个真实的存储架构改造记录，包含三个把我绕进去好几圈的坑。
> 项目：[Look](https://github.com/3406952242z-blip/look)（开源，MIT，fork 自 Loomic）

## 一开始，所有东西都塞在数据库里

画布类产品（Figma、Excalidraw、tldraw 这一类）的文档模型很朴素：一个 JSON，里面是 `elements` 和 `files`。`files` 装的是图片，而 Excalidraw 的默认约定是——`dataURL`，也就是把整张图 base64 编码后直接塞进 JSON。

单个小图标这么干没问题。AI 生成图这么干就是灾难：

- 一张 1024×1024 的 AI 生成 PNG，实测 **902 KB**
- base64 编码后膨胀到约 **1.2 MB**（+33%）
- 一个稍微像样的画布，十几二十张图，文档就是 **20–30 MB 的单个 JSON 行**

后果不是"慢一点"，是：

1. 每次打开画布都要传输几十 MB，国内网络下就是几十秒白屏
2. 每次自动保存都要上传几十 MB，并且数据库里那一行会变得巨大
3. Postgres 单行有 1 GB 上限，JSON 越大，任何一次 UPDATE 的代价越高
4. 移动端直接 OOM

所以第一件事就是把这堆 base64 挪出去。

## 方案：文档里只留标记

改造后分成两条路：

**大图（> 400 KB）走对象存储。** 保存时把 base64 上传到 Supabase Storage，然后文档里的 `dataURL` 换成一个自定义标记：

```
oss://workspace-assets/<workspace>/generated/1794645098692-d4487af2.png
```

读取时，服务端扫描所有 `files`，凡是 `oss://` 开头的就去签一个限时 URL，回填成 `storageUrl`：

```ts
if (dataURL.startsWith("oss://")) {
  const [bucket, ...rest] = dataURL.slice(6).split("/");
  const { data } = await storage.from(bucket).createSignedUrl(rest.join("/"), TTL);
  updatedFiles[fileId] = { ...file, dataURL: undefined, storageUrl: data.signedUrl };
}
```

前端拿到的就是 `{ id, mimeType, created, storageUrl }`，Excalidraw 用签名 URL 直接渲染，不再关心 base64。

**小图（≤ 400 KB）仍然内嵌。** 图标、贴纸、二维码这类东西，为了省一次网络往返继续走 `data:`。这是一条明确的取舍线，不是"以后再说"。

效果：文档体积从数十 MB 降到 KB 级，打开画布从几十秒降到秒级。仓库里现在 35 张画布，其中 27 张的图片全靠 `oss://` 标记活着。

以下是踩过的三个坑。

## 坑一：两套约定，一套加载端

改造过程中，写入方有两处：

- **用户保存画布** → 走 `extractFilesToStorage`，把 base64 换成 `dataURL: "oss://..."` 标记
- **Agent / worker 自动插图** → 走另一条路径，写的是 `storageUrl: "<签名 URL>"`

读取方只有一处，只认 `dataURL` 里的 `oss://` 前缀。

于是 Agent 生成的图出现了一个非常诡异的现象：**图成功生成、成功入库、能在文件列表里下载，但画布上就是一片空白，而且没有任何报错。**

追下去，数据库里那条 file 对象长这样：

```json
{ "id": "nw9all06mbrknkhvbsqx", "created": 1794645102985, "mimeType": "image/png" }
```

`dataURL` 和 `storageUrl` 两个字段**都不存在**。

根因在这一行：

```ts
let fileRef = publicUrl ?? dataURL;   // 两者都可能为空
...
...(embedDataURL ? { dataURL: fileRef } : { storageUrl: fileRef }),
```

当 `fileRef` 是 `undefined` 时，`{ storageUrl: undefined }` 在 JSON 序列化时会被**静默丢弃**。于是你得到了一个语法完全合法、字段齐全、就是没有图片地址的对象。

这件事的教训不是"要判空"，而是：

> **同一份数据有两条写入路径时，读取端必须能吃掉两种格式，或者写入端必须收敛成一条。** 中间状态下最危险的不是报错，是不报错。

现在的做法是：无论走哪条路径，落库前一律归一成 `oss://` 标记；`fileRef` 拿不到任何可用地址时**抛错**，宁可不插图，也不写一个哑元素。

## 坑二：PostgREST 对不存在的表不报错

做漏斗统计时，脚本查 `assets` 表拿资产数，得到 **0**。

第一反应是产品有 bug：明明生成了那么多图，资产是 0？

真相是表名不叫 `assets`，叫 `asset_objects`（65 条）。而 PostgREST 对不存在的表**不返回错误**，配合 `Prefer: count=exact` 就是干干净净的 `0`。

```
GET /rest/v1/assets?select=id        → 200, count: 0     （表不存在）
GET /rest/v1/asset_objects?select=id → 200, count: 65
```

一个 0 让你花了半小时去怀疑产品，而它只是路由表拼错了。现在的做法：量数之前先看 `database.ts` 的类型定义，那里是唯一的表名真相。

## 坑三：RLS 会让「空表」和「你无权看」长得一模一样

同一轮里，我用 pooler 角色 `loomic_worker` 直连数据库，`select count(*) from public.canvases` 得到 **0**。

差点得出"数据库被清空了"的结论。

实际有 35 张画布。原因是这个角色没有对应策略，RLS 把行全过滤掉了——**不报错，就是 0 行**。

于是同一个 0 有两种完全相反的解读：

| 看到的 | 可能是 |
| --- | --- |
| `count = 0` on 不存在的表 | 表名错了 |
| `count = 0` 且 RLS 生效 | 没权限 / 真的空 |

判断方法：用 `service_role` 再查一次。两者都 0 才是真 0。

## 顺带说两个导出上的决定

**SVG 出图必须转曲。** 收到的 SVG 里如果写着 `font-family: "思源黑体"`，而对方机器上没装，浏览器会换成默认字体——排版全乱，字距崩掉，logo 直接废掉。所以我们导出时把文字描成路径（`@visioncortex/vtracer` + 字体轮廓），代价是文件变大、文字不可再编辑，收益是**在任何机器上都长一模一样**。这是个没有中间选项的取舍，我们选了保真。

**分层 PSD 里，文字层放预渲染位图。** 真 PSD 文字层需要写字体名、字号、字距、段落样式，而对方打开时的字体替换同样会改版面。所以文字层给的是渲染好的位图，另外附上可编辑的文字元信息。想改字就改文本层再重新渲染，不想改就直接用——比"看起来能编辑、一打开就错位"诚实。

## 最后一个架构决定：配额检查必须放服务端

早期项目的通病是把"免费版最多 3 个项目"写在按钮的 `disabled` 上。只要有 API，这个限制就等于不存在。

我们把它挪到了服务端唯一的执行点：

```ts
await assertQuota(client, owner, "projects");   // HTTP 路由和 agent 工具都走这里
```

代价是要维护一个 `OWNER_COLUMN` 映射——`projects` 按 `workspace_id` 归属，`brand_kits` 按 `user_id` 归属，用错列算出来永远是 0 条，闸门静默失效。第一次写就踩了这个坑，现在用显式映射强制声明。

---

以上都是这个项目里真实发生过的事。代码在 [github.com/3406952242z-blip/look](https://github.com/3406952242z-blip/look)，上游是 [Loomic](https://github.com/fancyboi999/Loomic)，地基是他们的。

如果这篇对你有用，仓库里还有更多同类记录：转曲导出的字体子集化、Canva 的 PPTX 往返解析、异步生图任务的 PGMQ 重投。