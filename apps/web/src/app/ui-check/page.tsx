"use client";

import { useLocale } from "@/lib/i18n";
import { useEffect, useState } from "react";

/**
 * 一个只报告事实的页面：视口、像素密度、系统缩放、以及三档字号的实际渲染尺寸。
 * 用它替代"看着像多大"的猜测——用户截图这一页，就能确定该按哪个宽度定标。
 */
export default function UiCheckPage() {
  const { t } = useLocale();
  const [info, setInfo] = useState<Record<string, string> | null>(null);

  useEffect(() => {
    const vv = window.visualViewport;
    setInfo({
      "视口 CSS 宽 × 高": `${window.innerWidth} × ${window.innerHeight}`,
      "设备像素比 DPR": String(window.devicePixelRatio),
      "浏览器缩放 (visualViewport)": vv ? vv.scale.toFixed(3) : "n/a",
      屏幕物理分辨率: `${window.screen.width} × ${window.screen.height}`,
      屏幕可用区域: `${window.screen.availWidth} × ${window.screen.availHeight}`,
      "根字号 (html font-size)": getComputedStyle(document.documentElement)
        .fontSize,
      "正文 0.875rem =": `${parseFloat(getComputedStyle(document.documentElement).fontSize) * 0.875}px`,
      页面语言: document.documentElement.lang,
      实际中文字体:
        getComputedStyle(document.body).fontFamily.split(",")[0] ?? "未知",
      构建号: process.env.NEXT_PUBLIC_BUILD_ID ?? "未注入",
    });
  }, []);

  return (
    <main
      style={{
        padding: 40,
        fontFamily: "system-ui, sans-serif",
        background: "#fff",
        color: "#111",
      }}
    >
      <h1 style={{ fontSize: 40, margin: "0 0 8px" }}>{t("屏幕与字号诊断")}</h1>
      <p style={{ fontSize: 20, margin: "0 0 32px", color: "#444" }}>
        {t("请把整页截图发给我，我看到数字就能定方案。")}
      </p>

      {info ? (
        <table
          style={{ borderCollapse: "collapse", fontSize: 24, marginBottom: 40 }}
        >
          <tbody>
            {Object.entries(info).map(([k, v]) => (
              <tr key={k}>
                <td style={{ padding: "10px 24px 10px 0", color: "#666" }}>
                  {k}
                </td>
                <td
                  style={{
                    padding: "10px 0",
                    fontWeight: 700,
                    fontVariantNumeric: "tabular-nums",
                  }}
                >
                  {v}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : (
        <p style={{ fontSize: 24 }}>{t("读取中…")}</p>
      )}

      <h2 style={{ fontSize: 28, margin: "0 0 16px" }}>
        {t("三档字号对照（请告诉我哪一行看得清）")}
      </h2>
      <div style={{ display: "grid", gap: 20 }}>
        <p style={{ fontSize: 12, margin: 0 }}>
          {t("12px：灵感发现 · 品牌套件 · 最近项目 · 更新于 2026-10-30")}
        </p>
        <p style={{ fontSize: 14, margin: 0 }}>
          {t("14px：灵感发现 · 品牌套件 · 最近项目 · 更新于 2026-10-30")}
        </p>
        <p style={{ fontSize: 16, margin: 0 }}>
          {t("16px：灵感发现 · 品牌套件 · 最近项目 · 更新于 2026-10-30")}
        </p>
        <p style={{ fontSize: 18, margin: 0 }}>
          {t("18px：灵感发现 · 品牌套件 · 最近项目 · 更新于 2026-10-30")}
        </p>
        <p style={{ fontSize: 20, margin: 0 }}>
          {t("20px：灵感发现 · 品牌套件 · 最近项目 · 更新于 2026-10-30")}
        </p>
      </div>

      <h2 style={{ fontSize: 28, margin: "40px 0 16px" }}>
        {t("灰色对照（哪个能看清）")}
      </h2>
      <div style={{ display: "grid", gap: 14, fontSize: 15 }}>
        <p style={{ margin: 0, color: "#999" }}>
          {t("#999：浅灰，现在的辅助文字大致是这个")}
        </p>
        <p style={{ margin: 0, color: "#666" }}>{t("#666：中灰")}</p>
        <p style={{ margin: 0, color: "#111" }}>{t("#111：近黑")}</p>
      </div>
    </main>
  );
}
