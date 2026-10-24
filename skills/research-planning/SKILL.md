---
name: research-planning
description: 资料驱动策划。Use when the user asks to 策划/脑暴/出方向 based on a local folder of documents (brief、PDF、表格、笔记), or says "读取某个文件夹的资料做方案".
license: MIT
metadata:
  author: loomic-selfuse
  version: "1.0"
---

# 资料驱动策划（Research → Directions → Canvas Layout）

把用户指定文件夹里的资料读进来，产出方向方案，并在画布上生成一张平面布局图。

## 工作流（按顺序执行）

1. **读资料**：调用 `read_local_folder` 工具，path 用用户给的绝对路径。
   - 只能读允许根目录内的路径（默认 `D:/aaaaaa`，可用 `LOOMIC_DOCS_ROOT` 环境变量扩展）。
   - 文本文件（.md/.txt/.csv/.json 等）直接读正文；PDF/Office 等二进制只报告存在性——如果关键资料在二进制里，明确告诉用户哪些文件没能解析、建议导出为 .md/.txt。
2. **提炼约束**：从资料中提取目标用户、卖点、渠道、必须遵守的事实（价格、规格、禁用词）。
3. **出方向**：给出 3 个创意方向，每个方向包含：
   - 一句话定位（面向谁、解决什么、凭什么信）
   - 视觉基调（色调、质感、参考意象）
   - 首批需要的物料清单（尺寸/渠道）
   用 `create_editable_text` 把三个方向写到画布上。
4. **画布局图**：用 `create_editable_rectangles` + `create_editable_text` 在画布上生成一张平面布局图：
   - 顶部一个大矩形做"项目标题条"（写项目名 + 日期）
   - 三个方向并排成三列卡片（矩形做卡片底、文字写方向名/定位/基调）
   - 底部一行小卡片列出首批物料（按渠道写尺寸）
5. **收尾**：总结哪些资料缺口会影响下一步（如缺少产品实拍图、缺少品牌色定义），并建议用户把关键图片"存为主体"以便后续一致性生成。

## 约束

- 不要凭空编造资料里没有的事实；资料缺失就明说。
- 布局图坐标要对齐（同一行 y 相同、等宽卡片），不要重叠。
- 全部产出落在画布上，不要只在聊天里输出文字。
