"use client";

import {
  Download,
  ImagePlus,
  Loader2,
  Search,
  Sparkles,
  Tag,
  Trash2,
  WandSparkles,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  type AssetLibraryItem,
  deleteLibraryAsset,
  insertAsset,
  listAssets,
  runAssetTool,
  updateAssetTags,
  uploadAsset,
} from "@/lib/assets-api";
import { useAuth } from "@/lib/auth-context";
import { useLocale } from "@/lib/i18n";

const toolLabels = {
  upscale: "2x / 4x 放大",
  "remove-background": "去近白背景",
  mockup: "换背景 / 样机",
} as const;
type Tool = keyof typeof toolLabels;

export function AssetsPage() {
  const { t } = useLocale();
  const { session } = useAuth();
  const token = session?.access_token;
  const [assets, setAssets] = useState<AssetLibraryItem[]>([]);
  const [query, setQuery] = useState("");
  const [tool, setTool] = useState<Tool>("upscale");
  const [scale, setScale] = useState<2 | 4>(2);
  const [threshold, setThreshold] = useState(238);
  const [feather, setFeather] = useState(18);
  const [background, setBackground] = useState("#18233e");
  const [backgroundEnd, setBackgroundEnd] = useState("#e77954");
  const [gradient, setGradient] = useState(true);
  const [tagDraft, setTagDraft] = useState("");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const load = useCallback(async () => {
    if (!token) return;
    try {
      setAssets(await listAssets(token, query));
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "素材加载失败");
    }
  }, [query, token]);

  useEffect(() => {
    void load();
  }, [load]);

  const selected = useMemo(
    () => assets.find((item) => item.id === selectedId) ?? assets[0],
    [assets, selectedId],
  );

  const upload = async (file: File) => {
    if (!token) return;
    setBusy("upload");
    try {
      const created = await uploadAsset(
        token,
        file,
        tagDraft
          .split(",")
          .map((tag) => tag.trim())
          .filter(Boolean),
      );
      setAssets((current) => [created, ...current]);
      setTagDraft("");
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "上传失败");
    } finally {
      setBusy(null);
    }
  };

  const runTool = async () => {
    if (!token || !selected) return;
    setBusy("tool");
    try {
      const payload: Record<string, unknown> = { assetId: selected.id, tool };
      if (tool === "upscale") payload.scale = scale;
      if (tool === "remove-background") {
        payload.threshold = threshold;
        payload.feather = feather;
      }
      if (tool === "mockup")
        payload.background = gradient
          ? {
              type: "gradient",
              startColor: background,
              endColor: backgroundEnd,
              angle: 135,
            }
          : { type: "solid", color: background };
      const output = await runAssetTool(token, payload);
      setAssets((current) => [output, ...current]);
      setSelectedId(output.id);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "工具运行失败");
    } finally {
      setBusy(null);
    }
  };

  const remove = async (asset: AssetLibraryItem) => {
    if (!token || !window.confirm(`删除「${asset.name}」？`)) return;
    setBusy(asset.id);
    try {
      await deleteLibraryAsset(token, asset.id);
      setAssets((current) => current.filter((item) => item.id !== asset.id));
    } catch (err) {
      setError(err instanceof Error ? err.message : "删除失败");
    } finally {
      setBusy(null);
    }
  };

  const saveTags = async (asset: AssetLibraryItem) => {
    if (!token) return;
    const raw = window.prompt("标签（逗号分隔）", asset.tags.join(", "));
    if (raw === null) return;
    setBusy(asset.id);
    try {
      const updated = await updateAssetTags(token, asset.id, raw.split(","));
      setAssets((current) =>
        current.map((item) => (item.id === updated.id ? updated : item)),
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : "标签保存失败");
    } finally {
      setBusy(null);
    }
  };

  const download = (asset: AssetLibraryItem) => {
    if (!asset.url) return;
    const link = document.createElement("a");
    link.href = asset.url;
    link.download = asset.name;
    link.click();
  };

  const insert = async (asset: AssetLibraryItem) => {
    if (!token) return;
    const canvasId = window.prompt("输入要插入的画布 ID");
    if (!canvasId) return;
    setBusy(asset.id);
    try {
      await insertAsset(token, asset.id, canvasId);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "插入画布失败");
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="mx-auto w-full max-w-[1440px] px-6 py-10 sm:px-10 sm:py-12">
      <header className="mb-8 flex flex-col gap-5 md:flex-row md:items-end md:justify-between">
        <div>
          <p className="mb-2 text-xs font-semibold uppercase tracking-[0.18em] text-muted-foreground">
            Asset workspace
          </p>
          <h1 className="text-[28px] font-semibold leading-tight tracking-tight sm:text-[32px]">
            {t("全局素材库")}
          </h1>
          <p className="mt-2 max-w-[65ch] text-sm text-muted-foreground">
            {t(
              "上传文件、生成物和品牌素材统一管理。文件在 Storage，数据库只保存路径和元数据。",
            )}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Input
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder={t("搜索名称或格式")}
            className="h-10 w-56"
            aria-label={t("搜索素材")}
          />
          <Button
            type="button"
            onClick={() => fileRef.current?.click()}
            disabled={busy === "upload"}
            className="h-10"
          >
            <ImagePlus /> {t("上传素材")}
          </Button>
          <input
            ref={fileRef}
            type="file"
            accept="image/*"
            className="hidden"
            onChange={(event) => {
              const file = event.target.files?.[0];
              if (file) void upload(file);
              event.currentTarget.value = "";
            }}
          />
        </div>
      </header>

      {error && (
        <div
          role="alert"
          className="mb-5 rounded-lg border border-destructive/30 bg-destructive/10 px-4 py-3 text-sm text-destructive"
        >
          {error}
        </div>
      )}

      <section className="mb-9 grid gap-5 lg:grid-cols-[minmax(0,1fr)_360px]">
        <div className="rounded-2xl border border-border bg-card p-5 shadow-[0_10px_28px_-20px_oklch(0.2_0_0/0.5)]">
          <div className="mb-4 flex items-center justify-between">
            <div>
              <p className="text-xs font-semibold uppercase tracking-[0.16em] text-muted-foreground">
                Selected asset
              </p>
              <h2 className="mt-1 text-lg font-semibold">{t("成品小工具")}</h2>
            </div>
            <Sparkles className="size-5 text-accent-foreground" />
          </div>
          <div className="grid gap-5 md:grid-cols-[180px_minmax(0,1fr)]">
            <div className="flex min-h-40 items-center justify-center rounded-xl bg-[linear-gradient(45deg,#eee_25%,transparent_25%),linear-gradient(-45deg,#eee_25%,transparent_25%),linear-gradient(45deg,transparent_75%,#eee_75%),linear-gradient(-45deg,transparent_75%,#eee_75%)] bg-[length:16px_16px] bg-[position:0_0,0_8px,8px_-8px,-8px_0] p-3">
              {selected?.url ? (
                <img
                  src={selected.url}
                  alt={selected.name}
                  className="max-h-36 max-w-full object-contain"
                />
              ) : (
                <p className="text-center text-xs text-muted-foreground">
                  {t("先选择一个素材")}
                </p>
              )}
            </div>
            <div className="space-y-4">
              <select
                value={tool}
                onChange={(event) => setTool(event.target.value as Tool)}
                className="h-10 w-full rounded-lg border border-input bg-background px-3 text-sm"
                aria-label={t("选择素材工具")}
              >
                {Object.entries(toolLabels).map(([key, label]) => (
                  <option key={key} value={key}>
                    {label}
                  </option>
                ))}
              </select>
              {tool === "upscale" && (
                <div className="flex gap-2">
                  {([2, 4] as const).map((value) => (
                    <Button
                      key={value}
                      type="button"
                      variant={scale === value ? "default" : "outline"}
                      onClick={() => setScale(value)}
                    >
                      Lanczos {value}x
                    </Button>
                  ))}
                </div>
              )}
              {tool === "remove-background" && (
                <div className="grid grid-cols-2 gap-3">
                  <label className="text-xs text-muted-foreground">
                    {t("近白阈值")}
                    <input
                      type="number"
                      min="160"
                      max="255"
                      value={threshold}
                      onChange={(event) =>
                        setThreshold(Number(event.target.value))
                      }
                      className="mt-1 h-9 w-full rounded-lg border border-input bg-background px-2 text-sm"
                    />
                  </label>
                  <label className="text-xs text-muted-foreground">
                    {t("边缘羽化")}
                    <input
                      type="number"
                      min="0"
                      max="64"
                      value={feather}
                      onChange={(event) =>
                        setFeather(Number(event.target.value))
                      }
                      className="mt-1 h-9 w-full rounded-lg border border-input bg-background px-2 text-sm"
                    />
                  </label>
                </div>
              )}
              {tool === "mockup" && (
                <div className="space-y-3">
                  <label className="flex items-center gap-3 text-sm">
                    <input
                      type="checkbox"
                      checked={gradient}
                      onChange={(event) => setGradient(event.target.checked)}
                    />{" "}
                    {t("渐变背景")}
                  </label>
                  <div className="flex flex-wrap items-center gap-3 text-sm">
                    {t("起点")}{" "}
                    <input
                      type="color"
                      value={background}
                      onChange={(event) => setBackground(event.target.value)}
                      className="h-9 w-16 rounded border border-input"
                    />{" "}
                    {gradient && (
                      <>
                        <span>{t("终点")}</span>
                        <input
                          type="color"
                          value={backgroundEnd}
                          onChange={(event) =>
                            setBackgroundEnd(event.target.value)
                          }
                          className="h-9 w-16 rounded border border-input"
                        />
                      </>
                    )}
                    <span className="font-mono text-xs text-muted-foreground">
                      {gradient
                        ? `${background} → ${backgroundEnd}`
                        : background}
                    </span>
                  </div>
                </div>
              )}
              <p className="text-xs leading-5 text-muted-foreground">
                {t(
                  "去背景仅适用于纯色/近白背景；它会将符合阈值的背景变为透明 PNG，并对阈值带做边缘羽化，不承诺复杂摄影背景抠图。换背景/样机要求输入已经透明的主体 PNG；不会假装替主体抠图。",
                )}
              </p>
              <Button
                type="button"
                onClick={() => void runTool()}
                disabled={!selected || busy === "tool"}
                className="h-10"
              >
                <WandSparkles />{" "}
                {busy === "tool" ? "处理中…" : "运行并保存到素材库"}
              </Button>
            </div>
          </div>
        </div>
        <div className="rounded-2xl border border-border bg-muted/30 p-5">
          <p className="text-xs font-semibold uppercase tracking-[0.16em] text-muted-foreground">
            Workflow
          </p>
          <ol className="mt-4 space-y-4 text-sm">
            <li className="flex gap-3">
              <span className="flex size-6 shrink-0 items-center justify-center rounded-full bg-foreground text-xs text-background">
                1
              </span>
              {t("上传或选择图片")}
            </li>
            <li className="flex gap-3">
              <span className="flex size-6 shrink-0 items-center justify-center rounded-full bg-foreground text-xs text-background">
                2
              </span>
              {t("选择工具和参数")}
            </li>
            <li className="flex gap-3">
              <span className="flex size-6 shrink-0 items-center justify-center rounded-full bg-foreground text-xs text-background">
                3
              </span>
              {t("真实生成 PNG，结果自动回库")}
            </li>
          </ol>
        </div>
      </section>

      <div className="mb-4 flex items-center justify-between">
        <h2 className="text-lg font-semibold">
          {t("全部素材")}{" "}
          <span className="ml-2 text-sm font-normal text-muted-foreground">
            {assets.length}
          </span>
        </h2>
        <p className="text-xs text-muted-foreground">
          <Tag className="mr-1 inline size-3" />
          {t("点击标签编辑")}
        </p>
      </div>
      {assets.length === 0 ? (
        <div className="flex flex-col items-center gap-4 rounded-2xl border border-dashed border-border py-20 text-center">
          <p className="text-sm text-muted-foreground">
            {t("还没有素材。生成一张，或者上传一张，都会落到这里。")}
          </p>
          <div className="flex flex-wrap justify-center gap-2">
            <Link
              href="/home"
              className="h-10 rounded-xl bg-foreground px-4 text-sm font-medium leading-10 text-background"
            >
              {t("去首页生成")}
            </Link>
            <button
              type="button"
              onClick={() => fileRef.current?.click()}
              className="h-10 rounded-xl border border-border px-4 text-sm text-foreground/70"
            >
              {t("上传文件")}
            </button>
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-2 gap-4 sm:grid-cols-[repeat(auto-fill,minmax(220px,1fr))]">
          {assets.map((asset) => (
            <article
              key={asset.id}
              className={`group overflow-hidden rounded-[14px] border bg-card transition-[transform,box-shadow,border-color] duration-200 hover:-translate-y-0.5 hover:shadow-md ${selected?.id === asset.id ? "border-foreground ring-1 ring-foreground" : "border-border hover:border-foreground/20"}`}
            >
              <button
                type="button"
                onClick={() => setSelectedId(asset.id)}
                className="block w-full text-left"
              >
                <div className="flex aspect-[4/3] items-center justify-center bg-muted/30 p-3">
                  {asset.url ? (
                    <img
                      src={asset.url}
                      alt={asset.name}
                      loading="lazy"
                      className="max-h-full max-w-full object-contain"
                    />
                  ) : (
                    <span className="text-xs text-muted-foreground">
                      {t("预览不可用")}
                    </span>
                  )}
                </div>
              </button>
              <div className="space-y-2 p-3">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="truncate text-sm font-medium">{asset.name}</p>
                    <p className="mt-1 text-xs text-muted-foreground">
                      {asset.source === "tool"
                        ? "工具成品"
                        : asset.source === "generated"
                          ? "生成物"
                          : asset.source === "brand"
                            ? "品牌素材"
                            : "上传文件"}
                      {asset.width && asset.height
                        ? ` · ${asset.width}×${asset.height}`
                        : ""}
                    </p>
                  </div>
                  <span className="rounded-full bg-muted px-2 py-1 text-[11px] text-muted-foreground">
                    {asset.mimeType?.split("/")[1] ?? "file"}
                  </span>
                </div>
                <div className="flex min-h-5 flex-wrap gap-1">
                  {asset.tags.map((tag) => (
                    <span
                      key={tag}
                      className="rounded bg-accent/20 px-1.5 py-0.5 text-[11px] text-accent-foreground"
                    >
                      #{tag}
                    </span>
                  ))}
                </div>
                <div className="flex items-center gap-1 border-t border-border pt-2">
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={() => download(asset)}
                    title={t("下载")}
                  >
                    <Download />
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={() => void insert(asset)}
                    title={t("插入画布")}
                  >
                    {t("插入")}
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={() => void saveTags(asset)}
                    title={
                      asset.source === "brand"
                        ? "品牌素材标签由品牌套件管理"
                        : "编辑标签"
                    }
                    disabled={asset.source === "brand"}
                  >
                    <Tag />
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={() => void remove(asset)}
                    title={
                      asset.source === "brand" ? "请在品牌套件中删除" : "删除"
                    }
                    disabled={asset.source === "brand"}
                    className="ml-auto text-destructive"
                  >
                    <Trash2 />
                  </Button>
                  {busy === asset.id && (
                    <Loader2 className="size-4 animate-spin text-muted-foreground" />
                  )}
                </div>
              </div>
            </article>
          ))}
        </div>
      )}
    </div>
  );
}
