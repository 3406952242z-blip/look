"use client";

/**
 * ProjectStyleButton — P1 项目风格文件入口
 *
 * 画布头部按钮，打开对话框编辑本项目的风格设定（色调、字体倾向、
 * 参考图描述等），保存到 projects.style_prompt。Agent 每轮对话都会
 * 自动注入 <project_style>，跨会话保持。
 */

import { useEffect, useState } from "react";
import { createPortal } from "react-dom";

import { useLocale } from "@/lib/i18n";
import { fetchProject, updateProject } from "@/lib/server-api";

export function ProjectStyleButton({
  accessToken,
  projectId,
}: {
  accessToken: string;
  projectId: string;
}) {
  const { t } = useLocale();
  const [open, setOpen] = useState(false);
  const [style, setStyle] = useState("");
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [hasStyle, setHasStyle] = useState(false);

  useEffect(() => {
    if (!open) return;
    setLoading(true);
    fetchProject(accessToken, projectId)
      .then((r) => {
        const sp = (r.project as any)?.style_prompt ?? "";
        setStyle(sp);
        setHasStyle(Boolean(sp));
      })
      .catch(() => {})
      .finally(() => setLoading(false));
  }, [open, accessToken, projectId]);

  const handleSave = async () => {
    setSaving(true);
    try {
      await updateProject(accessToken, projectId, {
        style_prompt: style.trim() || null,
      } as any);
      setHasStyle(Boolean(style.trim()));
      setOpen(false);
    } catch (e) {
      console.error("[project-style] save failed:", e);
    } finally {
      setSaving(false);
    }
  };

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        title={t("项目风格设定（Agent 生成时自动遵守）")}
        className={`flex h-8 items-center gap-1 rounded-full border-[0.5px] px-2.5 text-xs transition-colors ${
          hasStyle
            ? "border-accent bg-accent/10 text-foreground hover:bg-accent/20"
            : "border-border text-foreground hover:bg-muted"
        }`}
      >
        <svg
          aria-hidden="true"
          width="13"
          height="13"
          viewBox="0 0 24 24"
          fill="currentColor"
        >
          <path d="M12 2 15.09 8.26 22 9.27l-5 4.87 1.18 6.88L12 17.77l-6.18 3.25L7 14.14 2 9.27l6.91-1.01L12 2z" />
        </svg>
        {hasStyle ? t("风格已设") : t("风格")}
      </button>

      {open &&
        createPortal(
          /* biome-ignore lint/a11y/useKeyWithClickEvents: 点击是鼠标便捷路径（遮罩关闭/展开预览），键盘用户走 Esc 与同组按钮 */
          <div
            className="fixed inset-0 z-[200] flex items-center justify-center bg-black/40 backdrop-blur-sm"
            onClick={() => !saving && setOpen(false)}
          >
            {/* biome-ignore lint/a11y/useKeyWithClickEvents: 点击是鼠标便捷路径（遮罩关闭/展开预览），键盘用户走 Esc 与同组按钮 */}
            <div
              className="w-[520px] max-w-[95vw] rounded-2xl border-[0.5px] border-border bg-card p-4 shadow-card"
              onClick={(e) => e.stopPropagation()}
            >
              <h3 className="mb-1 text-sm font-semibold text-foreground">
                {t("项目风格文件")}
              </h3>
              <p className="mb-3 text-xs text-muted-foreground">
                {t("描述这个项目统一的色调、字体、材质与氛围。写好后，Agent 会照着它出图。")}
              </p>
              {loading ? (
                <div className="py-6 text-center text-sm text-muted-foreground">
                  {t("加载中…")}
                </div>
              ) : (
                <textarea
                  value={style}
                  onChange={(e) => setStyle(e.target.value)}
                  disabled={saving}
                  placeholder={
                    "例如：\n主色为墨绿 #1F3D2B 与奶油白 #F5EFE0；标题用思源宋体 Bold，正文用思源黑体；\n整体是复古胶片质感，暖色光晕，留白充足；参考图气质接近无印良品海报。"
                  }
                  className="h-48 w-full resize-none rounded-lg border border-border bg-background p-2.5 text-sm leading-relaxed text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-1 focus:ring-accent"
                />
              )}
              <div className="mt-3 flex items-center justify-between">
                {hasStyle && (
                  <button
                    type="button"
                    disabled={saving}
                    onClick={() => setStyle("")}
                    className="rounded-md px-2 py-1 text-xs text-muted-foreground hover:bg-muted"
                  >
                    {t("清空")}
                  </button>
                )}
                <div className="ml-auto flex gap-2">
                  <button
                    type="button"
                    disabled={saving}
                    onClick={() => setOpen(false)}
                    className="rounded-md px-3 py-1.5 text-xs text-muted-foreground hover:bg-muted"
                  >
                    {t("取消")}
                  </button>
                  <button
                    type="button"
                    disabled={saving || loading}
                    onClick={() => void handleSave()}
                    className="rounded-lg bg-accent px-4 py-1.5 text-xs font-medium text-accent-foreground disabled:opacity-40"
                  >
                    {saving ? "保存中…" : "保存"}
                  </button>
                </div>
              </div>
            </div>
          </div>,
          document.body,
        )}
    </>
  );
}
