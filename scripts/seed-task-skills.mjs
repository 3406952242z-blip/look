/**
 * Five task-level skills — the difference from Lovart's Skill Book is packaging:
 * every one of these names what it needs, what it returns, and how it fails.
 * Idempotent: upserts by slug, then installs into every workspace.
 */
import { readFileSync } from "node:fs";

const env = Object.fromEntries(
  readFileSync(new URL("../.env.local", import.meta.url), "utf8")
    .split(/\r?\n/)
    .map((line) => line.match(/^([A-Z0-9_]+)\s*=\s*(.*)$/))
    .filter((match) => match !== null)
    .map((match) => [match[1], match[2].replace(/^["']|["']$/g, "")]),
);

const url = env.NEXT_PUBLIC_SUPABASE_URL;
const key = env.SUPABASE_SERVICE_ROLE_KEY;
const H = {
  apikey: key,
  authorization: `Bearer ${key}`,
  "content-type": "application/json",
  prefer: "return=representation,resolution=merge-duplicates",
};

const skills = [
  {
    slug: "xiaohongshu-cover",
    name: "小红书封面",
    category: "design",
    description:
      "3:4 竖版封面：一句钩子标题 + 一个主体 + 强对比配色，适合知识分享与产品种草",
    inputs: [
      { key: "topic", label: "主题", required: true, hint: "这条笔记讲什么" },
      {
        key: "hook",
        label: "钩子文案",
        required: true,
        hint: "≤12 字，封面上的那句话",
      },
      {
        key: "audience",
        label: "给谁看",
        required: false,
        hint: "如 新手设计师 / 宝妈",
      },
      {
        key: "tone",
        label: "调性",
        required: false,
        hint: "实用 / 精致 / 反差",
      },
    ],
    outputs: ["3:4 封面图 1242×1660", "可选：同款次图 2 张"],
    content: `# 小红书封面

## 什么时候用
用户要发小红书、要"封面"、要竖版笔记头图。

## 先问，再画
最少要拿到：主题、钩子文案（≤12 字）、给谁看。缺哪个就 \`ask_user_questions\` 问一个，不要自己编。

## 版式（三选一，先定再画）
1. **大字压主体**：标题占画面上 1/3，主体图压在标题下方，标题与背景强对比。适合干货/观点。
2. **左右分栏**：左 60% 主体（产品/人），右 40% 竖排大字。适合种草。
3. **深色留白**：深底 + 一个亮色主元素 + 极小字标注。适合高级感内容。

## 硬要求
- 画幅 3:4。画面上不要出现超过 12 个字的正文，其余信息放次图。
- 标题字重最粗，与画面其余字号差 ≥2 倍。
- 背景与字必须高对比（深底浅字或浅底深字），禁止浅灰字配白底。
- 配色最多三色；避免霓虹光效、金属质感。
- 中文必须逐字检查：生成后核对每个字，错一个字就重做，不要交付错字封面。

## 自检
□ 3:4 □ 标题 ≥ 画面 1/3 宽 □ 只有一句主文案 □ 字色与底色对比明显 □ 无错字 □ 无廉价质感

## 反例
把一整段文案塞进封面、四种颜色同时出现、标题和正文一样大、留白为 0。`,
  },
  {
    slug: "ecommerce-main-image",
    name: "电商主图",
    category: "design",
    description: "1:1 白底/场景主图：商品占画面 60-70%，卖点短标签，可直接上架",
    inputs: [
      {
        key: "product",
        label: "商品",
        required: true,
        hint: "是什么、什么材质",
      },
      {
        key: "sellingPoints",
        label: "卖点",
        required: true,
        hint: "2-3 个，每个 ≤6 字",
      },
      {
        key: "platform",
        label: "平台",
        required: false,
        hint: "淘宝 / 抖音 / Amazon",
      },
      {
        key: "style",
        label: "风格",
        required: false,
        hint: "白底棚拍 / 生活场景",
      },
    ],
    outputs: ["1:1 主图 2000×2000", "可选：场景图 + 细节图各 1"],
    content: `# 电商主图

## 什么时候用
要上架、要主图、要商品首图。

## 硬要求
- 画幅 1:1，商品占画面 **60-70%**，四周留白，不要顶边。
- 卖点标签最多 3 个，每个 ≤6 字，统一放在同一侧，字号一致。
- 商品本体必须清晰、无遮挡、不重复；logo 若有，保持原样不要重绘。
- 背景：白底要纯净（RGB 接近 255）或干净场景，不要杂乱道具。
- 禁止：夸张霓虹、漂浮碎片、假阴影、四色以上配色。

## 步骤
1. 确认商品与卖点，卖点按重要性排序（第一个放最显眼位置）。
2. 先出白底版（干净、可上架），确认商品形态无误。
3. 再出场景版（同一商品、同一角度），两版锚点一致：色温、光位、商品朝向。
4. 交付前逐张检查：商品有没有变形、文字有没有错、卖点是不是都还在。

## 自检
□ 1:1 □ 商品占比 60-70% □ 卖点 ≤3 且不遮挡商品 □ 无错字 □ 白底版可直接上架

## 反例
商品缩到画面角落、卖点堆成一片、加了反光光斑导致商品变形。`,
  },
  {
    slug: "brand-collateral",
    name: "品牌延展物",
    category: "design",
    description: "把已定的品牌视觉延展到名片/手提袋/杯套/易拉宝，保持锚点一致",
    inputs: [
      {
        key: "brandKit",
        label: "品牌套件",
        required: true,
        hint: "选择已建好的套件",
      },
      {
        key: "items",
        label: "延展物",
        required: true,
        hint: "如 名片 / 手提袋 / 杯套",
      },
      {
        key: "material",
        label: "材质工艺",
        required: false,
        hint: "牛皮纸 / 烫金 / 丝网印",
      },
    ],
    outputs: ["每件一张 1:1 或 4:5 效果图", "一份锚点对照表（色/字/图形位置）"],
    content: `# 品牌延展物

## 什么时候用
品牌视觉已定，要落到实物：名片、手提袋、杯套、包装盒、易拉宝、工服。

## 铁律：锚点不许动
延展只换载体，不换品牌。每个品类都先写一行锚点对照表，再画：
- 主色 hex、辅助色 hex
- 标题字体风格、正文字体风格
- 标志在版面中的相对位置与占幅（如居中、占宽 22%）

## 每件的版面规则
- **名片**：85×54mm 比例；标志居中或左上，联系信息 4 行以内，字号不小于 7pt。
- **手提袋**：正面标志占宽 25-35%，底部一行 slogan；侧面留白。
- **杯套**：标志居中，产地/口味一行小字，压虚线折痕。
- **易拉宝**：80×200cm 比例；上 1/3 标题，中段主体图，底部信息条。

## 工艺对应
牛皮纸 → 单色深墨；烫金 → 只烫标志或标题，不要大面积；丝网印 → 最多两色。

## 自检
□ 每件都用同一套色 □ 标志未被重绘变形 □ 字号不小于可读下限 □ 锚点对照表已附 □ 无渐变/发光等现代效果（除非品牌本身就是）

## 反例
每件风格各自发挥、标志位置每次都变、把 logo 当水印铺满。`,
  },
  {
    slug: "poster-design",
    name: "海报设计",
    category: "design",
    description: "单张海报：一个视觉重心 + 信息层级清晰 + 印刷安全边距",
    inputs: [
      {
        key: "purpose",
        label: "用途",
        required: true,
        hint: "活动 / 促销 / 展览 / 招聘",
      },
      {
        key: "copy",
        label: "必须出现的文案",
        required: true,
        hint: "标题 + 时间地点 + 主办",
      },
      {
        key: "size",
        label: "尺寸",
        required: true,
        hint: "A3 / 1080×1440 / 竖版 4:5",
      },
      {
        key: "mood",
        label: "氛围",
        required: false,
        hint: "冷静 / 热烈 / 复古",
      },
    ],
    outputs: ["一张成品海报", "可选：方形社媒版（裁切安全版）"],
    content: `# 海报设计

## 什么时候用
要一张海报、一张活动图、一张单页。

## 先定层级，再画
1. **一级**：标题（读它就知道是什么）
2. **二级**：时间 / 地点 / 一句说明
3. **三级**：主办方、二维码、细则
字号差：一级 : 二级 ≥ 2 倍；二级 : 三级 ≥ 1.4 倍。三级信息不许和二级同字号。

## 版面
- 一个视觉重心（图或字），其余元素围绕它排布。
- 边缘留 **≥4% 安全边距**，任何文字不得贴边或进入出血区。
- 竖版海报信息从上到下：标题 → 主体 → 时间地点 → 底部信息条。
- 配色三色以内；同一画面不要超过两种字体族。

## 生成策略
- 文字多的版式：先出**无文字版**画面（构图/氛围/主体），再用画布文字工具排版中文。让模型直接写中文，错字率极高。
- 必须让模型写中文时：只用短句，生成后逐字核对。

## 自检
□ 层级差达标 □ 无元素压边 □ 所有必现文案都在 □ 中文无错字 □ 颜色 ≤3 □ 竖版顶部与底部各有呼吸

## 反例
标题和日期一样大、二维码贴在出血线外、五颜六色、字体三种以上。`,
  },
  {
    slug: "resume-layout",
    name: "简历版面",
    category: "custom",
    description: "A4 单页简历：左窄深色栏 + 右宽白栏，量化描述，可直接打印",
    inputs: [
      {
        key: "role",
        label: "目标岗位",
        required: true,
        hint: "如 AI 设计师 / 品牌设计",
      },
      {
        key: "experience",
        label: "经历条目",
        required: true,
        hint: "公司/时间/做了什么/结果",
      },
      { key: "skills", label: "技能", required: false, hint: "工具与熟练度" },
    ],
    outputs: ["A4 单页 PDF 版面（210×297mm）", "可选：同版式英文版"],
    content: `# 简历版面

## 什么时候用
要简历、要作品集首页的个人介绍页、要投递用的单页。

## 版面结构（默认）
- 左侧深色窄栏（约 34%）：照片 → 联系方式 → 技能 → 工具 → 方法论
- 右侧白色宽栏（约 66%）：简介 → 经历 → 项目 → 获奖
- 两栏都填满，不留大片空白；内容用 \`justify-content: space-between\` 撑开。

## 内容规则
- 每条经历写成「背景 → 做了什么 → 结果」，结果必须有数字（数量/比例/时长）。
- 项目描述最多 3 行，第一行说清做了什么，第二行说方法，第三行说结果。
- 技能栏只写能当场演示的；不要写"精通 Office"这类无信息量项。

## 视觉规则
- 只用一套字体族（系统中文字体 + 一个无衬线英文字体），字号阶梯 3 级。
- 深色栏用深灰或品牌深色，不要纯黑；正文对比度 ≥ 4.5:1。
- 不要装饰性图标墙、不要彩色进度条、不要照片艺术化处理。

## 自检
□ A4 单页装得下且不拥挤 □ 每条经历有数字 □ 三处对齐（左栏基线/右栏标题/页脚）□ 打印后小字仍可读

## 反例
两页塞满、每条经历都是职责描述没有结果、四种颜色、进度条技能表。`,
  },
];

const skillsUrl = `${url}/rest/v1/skills`;
const results = [];
for (const skill of skills) {
  const row = {
    name: skill.name,
    slug: skill.slug,
    description: skill.description,
    category: skill.category,
    source: "system",
    author: "Loomic",
    version: "1.0.0",
    license: "internal",
    skill_content: skill.content,
    metadata: {
      inputs: skill.inputs,
      outputs: skill.outputs,
      taskLevel: true,
      categoryLabel: skill.category,
    },
    is_featured: false,
  };
  const response = await fetch(`${skillsUrl}?on_conflict=slug`, {
    method: "POST",
    headers: H,
    body: JSON.stringify(row),
  });
  const body = await response.json();
  if (!response.ok) {
    console.log("failed", skill.slug, JSON.stringify(body).slice(0, 200));
    continue;
  }
  results.push(body[0]);
  console.log(
    "upserted",
    skill.slug,
    "→",
    body[0]?.id?.slice(0, 8),
    `(${skill.content.length} chars)`,
  );
}

// Install into every workspace so they show up in the canvas skill grid.
const workspaces = await fetch(`${url}/rest/v1/workspaces?select=id&limit=20`, {
  headers: { apikey: key, authorization: `Bearer ${key}` },
}).then((r) => r.json());

for (const ws of workspaces) {
  for (const skill of results) {
    await fetch(
      `${url}/rest/v1/workspace_skills?on_conflict=workspace_id,skill_id`,
      {
        method: "POST",
        headers: H,
        body: JSON.stringify({
          workspace_id: ws.id,
          skill_id: skill.id,
          enabled: true,
        }),
      },
    );
  }
}

const check = await fetch(`${skillsUrl}?select=slug,source&order=slug`, {
  headers: { apikey: key, authorization: `Bearer ${key}` },
}).then((r) => r.json());
console.log(
  "total skills:",
  check.length,
  "| task-level:",
  check.filter((s) => s.source === "system").length,
);
console.log(check.map((s) => s.slug).join(", "));
