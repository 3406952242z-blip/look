/**
 * 首页的一级意图。
 *
 * 原则来自对标产品：chip 不是装饰，每个 chip 必须落到一个真实执行路径上，
 * 否则点了没反应比不显示更糟。
 *   - prompt 型：把一段结构化 brief 填进输入框（走同一条真实生成管线）
 *   - opens 型：打开已有的真实流程（Logo 效果图引导）
 */

export type HomeIntentId = "poster" | "logo" | "brand" | "retouch";

export interface HomeIntent {
  id: HomeIntentId;
  /** 中文标签，同时是 i18n 的 key */
  label: string;
  /** 填进输入框的 brief 模板；opens 型没有 */
  prompt?: string;
  /** 打开已有的流程而不是填字 */
  opens?: "logo-guide";
  /** 需要用户先提供一张图 */
  needsImage?: boolean;
}

export const HOME_INTENTS: HomeIntent[] = [
  {
    id: "poster",
    label: "海报设计",
    prompt: "设计一张海报，主题是「」，竖版 3:4，风格：极简 / 高级，主标题文案：",
  },
  {
    id: "logo",
    label: "Logo 设计",
    opens: "logo-guide",
  },
  {
    id: "brand",
    label: "品牌视觉",
    prompt: "为一个品牌设计视觉方案，行业：，品牌调性：，需要用到的主色：",
  },
  {
    id: "retouch",
    label: "改图",
    prompt: "把这张图改成：",
    needsImage: true,
  },
];
