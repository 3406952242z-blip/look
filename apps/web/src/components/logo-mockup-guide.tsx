"use client";

/**
 * LogoMockupGuide — "把 Logo 放到一切物料上"案例的引导式流程：
 *   ① 上传你的 logo → ② 勾选物料 → ③ 一键合成完整提示词填入输入框。
 * logo 文件通过 onLogo 回调交给上层加入聊天附件，发送时随提示词一起
 * 交给 Agent 生图。
 */

import { ImageIcon, Sparkles, X } from "lucide-react";
import { useRef, useState } from "react";

import { cn } from "@/lib/utils";

const MATERIALS = [
  { id: "mug", zh: "马克杯", en: "ceramic mug" },
  { id: "card", zh: "名片", en: "business cards" },
  { id: "cap", zh: "棒球帽", en: "baseball cap" },
  { id: "tee", zh: "T恤", en: "cotton tee" },
  { id: "tote", zh: "帆布袋", en: "canvas tote bag" },
  { id: "box", zh: "礼盒", en: "gift box packaging" },
  { id: "sticker", zh: "贴纸", en: "sticker sheet" },
  { id: "phone", zh: "手机壳", en: "phone case" },
  { id: "poster", zh: "海报", en: "poster on a wall" },
  { id: "sign", zh: "店招", en: "storefront sign" },
];

const STYLES = [
  { id: "studio", zh: "棚拍产品图", en: "clean studio product shot" },
  { id: "scene", zh: "生活场景", en: "lifestyle scene" },
  { id: "render", zh: "3D 渲染", en: "polished 3D render" },
];

interface LogoMockupGuideProps {
  onClose: () => void;
  /** Deliver the picked logo file upward (added as a chat attachment). */
  onLogo: (file: File) => void;
  /** Deliver the composed prompt into the input box. */
  onGenerate: (prompt: string) => void;
  locale: "zh" | "en";
}

export function LogoMockupGuide({
  onClose,
  onLogo,
  onGenerate,
  locale,
}: LogoMockupGuideProps) {
  const zh = locale === "zh";
  const fileRef = useRef<HTMLInputElement>(null);
  const [logoName, setLogoName] = useState<string | null>(null);
  const [materials, setMaterials] = useState<string[]>([
    "mug",
    "card",
    "cap",
    "tote",
  ]);
  const [style, setStyle] = useState("studio");

  const toggleMaterial = (id: string) => {
    setMaterials((prev) =>
      prev.includes(id) ? prev.filter((m) => m !== id) : [...prev, id],
    );
  };

  const handleFile = (file: File) => {
    if (!file.type.startsWith("image/")) return;
    setLogoName(file.name);
    onLogo(file);
  };

  const composePrompt = () => {
    const matList = MATERIALS.filter((m) => materials.includes(m.id));
    const styleName = STYLES.find((s) => s.id === style);
    const mats = (
      zh ? matList.map((m) => m.zh) : matList.map((m) => m.en)
    ).join("、");
    const prompt = zh
      ? `把我上传的 logo 应用到以下物料上：${mats}。风格：${styleName?.zh}。要求：logo 保持原始比例与配色，印刷/贴附效果自然真实（有材质与光影细节）；整体色调协调克制，浅色干净背景，多物体错落摆放构图，商业产品摄影质感，柔和棚拍光，浅景深。`
      : `Apply my uploaded logo onto these items: ${mats}. Style: ${styleName?.en}. Requirements: keep the logo's exact proportions and colours; make the print/application look natural and realistic with material and lighting detail; cohesive restrained palette, clean light background, items arranged in a loose editorial composition, commercial product photography, soft studio light, shallow depth of field.`;
    onGenerate(prompt);
    onClose();
  };

  return (
    <div className="mb-3 rounded-xl border border-accent/40 bg-accent text-accent-foreground/5 p-3">
      <div className="mb-2 flex items-center gap-2">
        <ImageIcon className="size-4 text-accent-foreground/70" />
        <span className="text-sm font-medium">
          {zh ? "Logo 物料工坊" : "Logo mockup studio"}
        </span>
        <button
          type="button"
          onClick={onClose}
          className="ml-auto rounded-md p-1 text-muted-foreground hover:text-foreground"
          aria-label={zh ? "关闭" : "Close"}
        >
          <X className="size-4" />
        </button>
      </div>

      {/* Step 1 — upload logo */}
      <button
        type="button"
        onClick={() => fileRef.current?.click()}
        className={cn(
          "mb-2 flex w-full items-center gap-2 rounded-lg border border-dashed px-3 py-2 text-left text-xs transition-colors hover:border-accent/60",
          logoName ? "border-solid border-accent/50" : "",
        )}
      >
        {logoName ? (
          <>
            <span className="text-green-600">✓</span>
            <span className="truncate">{logoName}</span>
            <span className="ml-auto text-muted-foreground">
              {zh ? "点击更换" : "Click to replace"}
            </span>
          </>
        ) : (
          <span className="text-muted-foreground">
            {zh
              ? "① 上传你的 logo（PNG/SVG，透明底最佳）"
              : "① Upload your logo (PNG/SVG, transparent preferred)"}
          </span>
        )}
        <input
          ref={fileRef}
          type="file"
          accept="image/*"
          className="hidden"
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) handleFile(f);
            e.target.value = "";
          }}
        />
      </button>

      {/* Step 2 — materials */}
      <p className="mb-1.5 text-xs text-muted-foreground">
        {zh ? "② 选择物料（可多选）" : "② Pick materials (multi-select)"}
      </p>
      <div className="mb-2 flex flex-wrap gap-1.5">
        {MATERIALS.map((m) => {
          const active = materials.includes(m.id);
          return (
            <button
              key={m.id}
              type="button"
              onClick={() => toggleMaterial(m.id)}
              className={cn(
                "rounded-full border px-2.5 py-1 text-xs transition-colors",
                active
                  ? "border-accent bg-accent/20 font-medium text-foreground"
                  : "border-border text-muted-foreground hover:text-foreground",
              )}
            >
              {zh ? m.zh : m.en}
            </button>
          );
        })}
      </div>

      {/* Step 3 — style */}
      <p className="mb-1.5 text-xs text-muted-foreground">
        {zh ? "③ 选择风格" : "③ Pick a style"}
      </p>
      <div className="mb-3 flex flex-wrap gap-1.5">
        {STYLES.map((s) => (
          <button
            key={s.id}
            type="button"
            onClick={() => setStyle(s.id)}
            className={cn(
              "rounded-full border px-2.5 py-1 text-xs transition-colors",
              style === s.id
                ? "border-accent bg-accent/20 font-medium text-foreground"
                : "border-border text-muted-foreground hover:text-foreground",
            )}
          >
            {zh ? s.zh : s.en}
          </button>
        ))}
      </div>

      <button
        type="button"
        onClick={composePrompt}
        disabled={!logoName || materials.length === 0}
        className="flex h-9 w-full items-center justify-center gap-2 rounded-lg bg-primary text-sm font-medium text-primary-foreground transition-colors hover:bg-primary/90 disabled:opacity-50"
      >
        <Sparkles className="size-4" />
        {zh ? "生成提示词并开始" : "Compose prompt & start"}
      </button>
    </div>
  );
}
