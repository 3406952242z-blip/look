# 导出能力：竞品怎么做的，我们该改什么

调研于 2026-10-31。分「公开事实」与「推断」，推断都标了。

## 一、Lovart 的分层 PSD 是什么

- **官方文档**：图片→PNG/JPEG，视频→MP4，幻灯片→PDF/PPTX，版式→HTML，**已矢量化的对象→SVG**，
  多个对象→PSD。PSD 只对「多选多个对象」开放；SVG 只给已矢量化的对象
  （说明它的 SVG 是描摹路线，不是原生矢量出口）。
  <https://www.lovart.ai/docs/export-your-assets/export-formats>
- **2026-05 更新**：文字从「和位图焊死」改成 background image + positioned text layers
  <https://www.lovart.ai/es/blog/lovart-product-update-may-2026>
- **方法论文是公开的**：OmniPSD（arXiv 2512.09247），作者单位含 Lovart AI。
  Flux Kontext + 多个 LoRA（文字擦除 / 前景抽取 / 背景修复）迭代：
  每次抽一层前景存成 RGBA 层 → 擦掉 → 修复被遮挡的背景。文字用 PaddleOCR 取内容 +
  字体检索重新渲染成 editable text object。**层数由模型决定，不是用户意图**。
  <https://arxiv.org/abs/2512.09247>
- 智能对象：文档/论文全篇无提及（推断：没有）。要证实只能拿到真文件搜 `SoLd`/`SoLE` 键。

对我们：我们的层是**用户意图层**（画布上本来就是文字/图片/形状），比模型猜的层更可预期。
不要在这条上自研分解模型 —— 见第四节。

## 二、SVG 里的文字：行业默认是转曲，我们不是

| 工具 | 默认 | 依据 |
|---|---|---|
| Figma | **转曲** | `svgOutlineText` 默认 true，UI 里是 Outline text 勾选框（默认勾） |
| Illustrator | 保留文字 | Fonts 三选一，Convert To Outlines 是选项不是默认 |
| Affinity | 复选框 | Export text as curves，说明写最清楚：勾上=不依赖对方字体，不勾=对方必须有字体 |

原因：SVG 的 `<text>` 只存字符 + 字体名，字体在打开者机器上解析；SVG 默认不嵌字体，
`@font-face` 在 Illustrator / 刻字机 / 打印 RIP 上普遍不可靠，嵌商业字体还常违反授权。
刀模/刻字机很多根本不实现 `<text>` —— 不是换字体，是**整段消失**。

**这条是我们现在唯一会在客户那儿直接翻车的点**：Excalidraw 的 exportToSvg 输出真 `<text>`，
我们没有任何转曲选项。今天起至少做到「说出来」（导出提示里报文字段数），下一步做真转曲。

## 三、层分解：能做，但不该自研

- 现状已被商品化：Canva Magic Layers（自研 Design Model）、字节 Seedream 5.0 的
  `layer_decomposition` 参数（$0.03/图，最多 16 层，带 z_index/bbox/name）、
  阿里 Qwen-Image-Layered（20B，开源权重）、LayerD（Apache-2.0，直出 PSD）。
- 开源里唯一「直接出 PSD」的是 LayerD（BiRefNet + 补全，CPU 可跑），为平面设计稿设计，
  仓库已归档只读。OmniPSD 要 24GB 显存（fp8 12GB），Qwen-Image-Layered 要 40GB —— 4060 8GB 不匹配。
- 分层信号主线是「matting alpha + 生成式补背景」，不是深度估计（深度只能做前景/背景二分，
  对平面设计图无效）。真正的隐藏成本是**补洞**：拆完不补，用户一挪物体就是黑洞。
- 硬骨头：软阴影不要拆（和物体像素级黏连），接触阴影要重新生成而不是抠旧的。
- 商业证据两极：Canva 把它做成核心叙事、有一批只做这件事的 SaaS 活着（说明有付费意愿）；
  但专业设计师明确不买（"It would take me 10 minutes to recreate it"）。
  结论：**付费方是非设计师，「改得动」是卖点，「16 层」不是**。

## 四、决定（本轮已落地 / 待做）

已做：
- SVG 导出会统计文字段数，导出的提示里明确写「⚠ N 段文字仍是文字（依赖对方装同名字体；印刷/刀模交付请用 PSD）」。
  把风险说给用户，而不是让它到客户那儿才爆。

已完成（2026-10-31 第二轮）：
- **SVG 文字转曲**：导出默认把 `<text>` 换成 `<path>`，工具栏有「转曲」勾选框可关。实测同一张画布：
  `<text>` 0 个 / `<path>` 1 个，字形坐标是真路径；关掉则保留文字。
- **字体从哪来**：浏览器拿到的是 woff2（opentype.js 解析不了），所以由服务端 `/api/fonts/file`
  用老 UA 向 Google Fonts 取 TTF 并落盘缓存；画布自带的字族用随包字体
  （`apps/server/assets/fonts/`，来自 Excalidraw 的 OFL 字体）。
  `Helvetica → Liberation Sans`（度量兼容，不挪版）、`MicrosoftYaHei / Segoe UI → Noto Sans SC`
  （字形不同、字宽相近，导出提示里如实说）。取不到就保留 `<text>` 并报「N 段没转成功」。
- **PSD 文字层位图兜底**：文字层同时写文字对象与预渲染位图（Photoshop 自己也是这么存的），
  消掉「要求更新文字图层」弹窗与缺字体替换。实测：`x-text-layers 1 · x-text-rasters 1`。

待做，按性价比排序：
1. ~~SVG 文字转曲~~ 已完成。
   实现路线：opentype.js 解析字体 → 把 `<text>` 换成 `<path>`；字体要么随包放，
   要么按老 UA 找 Google Fonts 要 TTF（woff2 解析不了）。同时出 `-text` 与 `-outlined` 两份。
2. **PSD 文字层写预渲染位图兜底** —— ag-psd 已知问题：新建文字层缺 image data 时，
   Photoshop 打开会弹「更新文字图层」；字体只按名字匹配，缺字体就替换。
   写入位图 + 用 PostScript 名 + 字体白名单，能同时消掉弹窗和替换。
3. **层分解：不自研**。要做得接 Seedream 的 `layer_decomposition`，
   我们只做编排 / 清洗命名 / 按 bbox 归一化贴层 / 画布交互。
   范围锁死「文字 + 主体(1-3) + 背景」三类，不做阴影层、不做递归分层；
   只对 AI 生成的平面图开放，写实照片默认关闭；加质量门，拆不干净就直说。
4. **位图描摹**：`@visioncortex/vtracer`（wasm，无原生依赖）半天能接，但只开「logo/字标」
   窄入口、限色数，明确标「风格化转换」。照片转矢量所有引擎都翻车，不给入口。

## 五、可画（Canva）能不能当插件用

- **我们的分层 PSD → 可画**：`POST https://api.canva.com/rest/v1/imports`，`application/octet-stream`
  + `Import-Metadata`（base64 标题 + `mime_type: image/vnd.adobe.photoshop`），scope `design:content:write`，
  限流 20 次/分。`.psd` 是官方支持格式，导入后是**可编辑设计**。
- **可画的 Magic Layers 当分层引擎**：能发起（`Create image-to-design import job` 就是 Magic Layers），
  但结果**拿不回分层** —— Connect API 的导出只有整页 pdf/jpg/png/gif/pptx/mp4，没有逐元素导出。
- **所以我们的做法**：用 **PPTX 导出**当入口。可画导出的 PPTX 里文字还是文字、图形还是矢量、
  图片还是原图，位置尺寸都在 XML 里 —— 这是读回来的结构，不是截图猜层。
  解析 `ppt/slides/slide1.xml` + `_rels` + `media/`，把 sp/pic 变成图层，再走已有的 PSD 写入器。
- 已知边界：组合（`grpSp`）内部的形状先不递归（组内是相对坐标，搞错整体错位）；
  渐变/阴影/混合模式 PPTX 表达不了，会丢；一张图铺满的设计没有层可拆，那种只能走 Seedream。

### 反向：分层 PSD → 可画（已实现）

`POST /api/integrations/canva/push`：画布 → 分层 PSD（服务端 buildPsd）→ `POST api.canva.com/rest/v1/imports`
（octet-stream + `Import-Metadata`，`mime_type: image/vnd.adobe.photoshop`，标题 base64）→ 轮询 import job → 返回 designId/url。
先查连接再拼 PSD：不然用户要等整套导出才看到"令牌过期"。
