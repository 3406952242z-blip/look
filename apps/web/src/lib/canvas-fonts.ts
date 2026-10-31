import { getServerBaseUrl } from "./env";

/**
 * 让画布文字用「我们发的字体」渲染，而不是用户机器上碰巧装了什么。
 *
 * 原来同一份设计在两台电脑上字宽、字形都不一样（中文尤其明显，全看系统的黑体是哪个），
 * 于是 SVG 转曲出来的路径也跟着不同 —— 客户收到的和设计师看到的不是同一个东西。
 *
 * 做法：给画布请求的每个字族补上 @font-face，拉丁字形用随包开源字体，中文用 Noto Sans SC
 * 并限定 unicode-range（只抢中文字符，emoji 仍走系统，避免把 emoji 弄成豆腐块）。
 * 画布、SVG 转曲、PSD 位图三处用的是同一份文件，所以导出的字形和屏幕一致。
 */

const LATIN = "U+0000-024F,U+2000-206F,U+20A0-20CF,U+2100-214F";
const CJK =
  "U+2E80-2FFF,U+3000-303F,U+3040-30FF,U+3400-4DBF,U+4E00-9FFF,U+F900-FAFF,U+FF00-FFEF";

type Rule = { family: string; file: string; range: string; note: string };

const RULES: Rule[] = [
  { family: "Excalifont", file: "Virgil", range: LATIN, note: "手绘体拉丁" },
  {
    family: "Virgil",
    file: "Virgil",
    range: LATIN,
    note: "手绘体拉丁（旧名）",
  },
  {
    family: "Helvetica",
    file: "Helvetica",
    range: LATIN,
    note: "→ Liberation Sans（度量兼容）",
  },
  {
    family: "Cascadia Code",
    file: "Cascadia Code",
    range: LATIN,
    note: "等宽",
  },
  {
    family: "CascadiaCode-Regular",
    file: "Cascadia Code",
    range: LATIN,
    note: "等宽（PSD 字体名）",
  },
  // 中文：画布上中文会落到这个兜底字族，只抢 CJK 区段，emoji 不受影响
  { family: "Excalifont", file: "Noto Sans SC", range: CJK, note: "中文" },
  { family: "Virgil", file: "Noto Sans SC", range: CJK, note: "中文" },
  { family: "Helvetica", file: "Noto Sans SC", range: CJK, note: "中文" },
  { family: "Cascadia Code", file: "Noto Sans SC", range: CJK, note: "中文" },
  {
    family: "Segoe UI Emoji",
    file: "Noto Sans SC",
    range: CJK,
    note: "中文兜底",
  },
];

const STYLE_ID = "look-canvas-fonts";

export function canvasFontStylesheet(baseUrl = getServerBaseUrl()): string {
  return RULES.map(
    (rule) =>
      `@font-face{font-family:"${rule.family}";src:url("${baseUrl}/api/fonts/web?family=${encodeURIComponent(
        rule.file,
      )}") format("woff2");font-display:swap;unicode-range:${rule.range};}`,
  ).join("\n");
}

/** 幂等：多次调用只插一次 */
export function ensureCanvasFonts(baseUrl = getServerBaseUrl()): void {
  if (typeof document === "undefined") return;
  if (document.getElementById(STYLE_ID)) return;
  const style = document.createElement("style");
  style.id = STYLE_ID;
  style.textContent = canvasFontStylesheet(baseUrl);
  document.head.appendChild(style);
}
