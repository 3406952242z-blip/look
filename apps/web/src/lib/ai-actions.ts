/**
 * 五个「一句话就能用」的图像操作。
 *
 * 它们对应 Higgsfield Photoshop 插件那五个工具（Angles / Expand / Remove BG /
 * Relight / Mockup），但实现路径不同，别混为一谈：
 *
 *   edit     靠生成式编辑模型改写画面。能做到「像」，做不到像素级确定。
 *   canvas   纯程序算几何。确定性 100%，但只解决「画幅」这一件事。
 *   endpoint 需要一个专用模型（抠图）。走用户自己配的渠道，不占我方额度。
 *
 * 诚实的分界线：Angles 和 Relight 本质是「让模型重新画一遍」，出来的东西不是
 * 原来那张图的精确旋转/打光。Expand 和 Mockup 里几何部分是真算出来的，只有
 * 补像素交给模型。Remove BG 用专用分割模型，结果最可靠。
 */

export type AiActionId = "angles" | "expand" | "remove-bg" | "relight" | "mockup";

export type AiActionEngine = "edit" | "canvas" | "endpoint";

export interface AiActionOption {
  value: string;
  zh: string;
  en: string;
}

export interface AiActionParam {
  key: string;
  zh: string;
  en: string;
  options: AiActionOption[];
  /** 不在 prompt 里出现、只影响前端渲染的参数（比如目标画幅） */
  rendererOnly?: boolean;
}

export interface AiAction {
  id: AiActionId;
  zh: string;
  en: string;
  /** 一句话说明「能做什么、做不到什么」，界面直接展示，避免用户预期错位 */
  hintZh: string;
  hintEn: string;
  engine: AiActionEngine;
  params: AiActionParam[];
  /** 把用户选的参数拼成给编辑模型的指令 */
  buildPrompt?: (choice: Record<string, string>, geo?: { sides: string; ratio: string }) => string;
}

const ANGLE_OPTIONS: AiActionOption[] = [
  { value: "front", zh: "正面平视", en: "Eye-level front" },
  { value: "three-quarter", zh: "45° 斜侧", en: "45° three-quarter" },
  { value: "high", zh: "高位俯拍", en: "High angle looking down" },
  { value: "low", zh: "低位仰拍", en: "Low angle looking up" },
  { value: "side", zh: "正侧面", en: "Pure side profile" },
  { value: "top", zh: "正俯视（顶视）", en: "Top-down flat lay" },
];

const LIGHT_OPTIONS: AiActionOption[] = [
  { value: "soft-window-left", zh: "左侧柔和窗光", en: "Soft window light from left" },
  { value: "golden-right", zh: "右后侧黄金时刻逆光", en: "Golden-hour rim light from back right" },
  { value: "top-hard", zh: "顶光硬影", en: "Hard overhead light with crisp shadows" },
  { value: "overcast", zh: "阴天散射", en: "Overcast diffused daylight" },
  { value: "rembrandt", zh: "伦勃朗侧光", en: "Rembrandt side lighting" },
  { value: "neon-night", zh: "夜色霓虹", en: "Night neon ambience" },
];

const SURFACE_OPTIONS: AiActionOption[] = [
  { value: "studio-white", zh: "纯白影棚", en: "Seamless white studio" },
  { value: "walnut", zh: "胡桃木台面", en: "Walnut tabletop" },
  { value: "marble", zh: "白色大理石", en: "White marble slab" },
  { value: "concrete", zh: "灰色水泥", en: "Raw grey concrete" },
  { value: "linen", zh: "米色亚麻布", en: "Beige linen cloth" },
  { value: "sand", zh: "细沙地面", en: "Fine sand surface" },
];

const RATIO_OPTIONS: AiActionOption[] = [
  { value: "16:9", zh: "16:9 横屏", en: "16:9" },
  { value: "4:3", zh: "4:3 横屏", en: "4:3" },
  { value: "1:1", zh: "1:1 方形", en: "1:1" },
  { value: "3:4", zh: "3:4 竖屏", en: "3:4" },
  { value: "9:16", zh: "9:16 竖屏", en: "9:16" },
];

export const AI_ACTIONS: AiAction[] = [
  {
    id: "angles",
    zh: "改视角",
    en: "Angles",
    hintZh: "换机位重拍同一主体，保留光感和材质。是重画一遍，不是精确旋转。",
    hintEn: "Re-shoot the subject from another camera angle. Re-renders rather than rotating pixels.",
    engine: "edit",
    params: [{ key: "angle", zh: "机位", en: "Camera angle", options: ANGLE_OPTIONS }],
    buildPrompt: (c) => {
      const angle = ANGLE_OPTIONS.find((o) => o.value === c.angle) ?? ANGLE_OPTIONS[1]!;
      return [
        `Rephotograph the exact same subject from this camera angle: ${angle.en}.`,
        "Keep the subject's shape, materials, colors, texture and lighting direction identical —",
        "only the viewpoint may change. Same background context, same framing distance.",
        "Do not redesign, stylize, or add elements.",
      ].join(" ");
    },
  },
  {
    id: "expand",
    zh: "扩图",
    en: "Expand",
    hintZh: "按比例撑开画布，空白区交给模型补。画幅是算出来的，不会歪。",
    hintEn: "Extends the real canvas first, then lets the model fill the new area.",
    engine: "canvas",
    params: [
      { key: "ratio", zh: "目标画幅", en: "Target ratio", options: RATIO_OPTIONS, rendererOnly: true },
      { key: "direction", zh: "扩展方向", en: "Grow", options: [
        { value: "both", zh: "两侧对称", en: "both sides" },
        { value: "horizontal", zh: "只看左右", en: "horizontally" },
        { value: "vertical", zh: "只看上下", en: "vertically" },
      ] },
    ],
    buildPrompt: (_c, geo) =>
      [
        `The image was extended with blank ${geo?.sides ?? "margins"} to reach ${geo?.ratio ?? "the target"} aspect ratio.`,
        "Fill ONLY the blank areas with content that seamlessly continues the existing scene:",
        "same perspective, same lens, same lighting, same texture and color palette.",
        "Treat the original pixels as sacred — do not repaint, recrop, or move them.",
      ].join(" "),
  },
  {
    id: "remove-bg",
    zh: "抠图去背",
    en: "Remove BG",
    hintZh: "用专用分割模型，边缘最干净。需要先在「我的 API」里配一个支持抠图的渠道。",
    hintEn: "Uses a dedicated segmentation model. Needs a channel configured under My API.",
    engine: "endpoint",
    params: [],
  },
  {
    id: "relight",
    zh: "重打光",
    en: "Relight",
    hintZh: "换光源方向与色温，不改几何。属于生成式近似，细节会有出入。",
    hintEn: "Changes light direction and color temperature without moving geometry.",
    engine: "edit",
    params: [{ key: "light", zh: "光源", en: "Lighting", options: LIGHT_OPTIONS }],
    buildPrompt: (c) => {
      const light = LIGHT_OPTIONS.find((o) => o.value === c.light) ?? LIGHT_OPTIONS[0]!;
      return [
        `Relight this image with ${light.en}.`,
        "Keep every object's geometry, position, material and the camera identical.",
        "Only the light direction, color temperature, highlights and shadow shapes may change.",
        "Do not add, remove, or restyle any object.",
      ].join(" ");
    },
  },
  {
    id: "mockup",
    zh: "产品样机",
    en: "Mockup",
    hintZh: "把产品放进场景，光影跟着场景走。几何留白由程序算，产品本身不改。",
    hintEn: "Places the product into a scene; product pixels stay untouched.",
    engine: "edit",
    params: [
      { key: "surface", zh: "场景", en: "Scene", options: SURFACE_OPTIONS },
      { key: "shadow", zh: "投影", en: "Shadow", options: [
        { value: "soft-contact", zh: "柔和贴地影", en: "soft contact shadow" },
        { value: "long-cast", zh: "长投影", en: "long cast shadow" },
        { value: "none", zh: "无投影", en: "no shadow" },
      ] },
    ],
    buildPrompt: (c) => {
      const surface = SURFACE_OPTIONS.find((o) => o.value === c.surface) ?? SURFACE_OPTIONS[0]!;
      const shadow = c.shadow === "long-cast"
        ? "a long cast shadow to the lower right"
        : c.shadow === "none"
          ? "no shadow at all"
          : "a soft contact shadow directly beneath";
      return [
        `Place the product shown in this image onto ${surface.en}, centered, shot from the same eye level.`,
        `Add ${shadow} consistent with an overhead diffused light source.`,
        "Keep the product's shape, proportions, label, text and colors pixel-accurate —",
        "do not redraw the packaging, do not invent copy, do not change the logo.",
        "The product must remain fully visible and not be cropped.",
      ].join(" ");
    },
  },
];

export function getAiAction(id: AiActionId): AiAction | undefined {
  return AI_ACTIONS.find((a) => a.id === id);
}

export function defaultChoice(action: AiAction): Record<string, string> {
  const out: Record<string, string> = {};
  for (const p of action.params) out[p.key] = p.options[0]?.value ?? "";
  return out;
}