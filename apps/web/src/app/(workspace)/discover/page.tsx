"use client";



import { ExternalLink, Loader2, Sparkles, Star } from "lucide-react";

import { useMemo, useState } from "react";



import { useAuth } from "@/lib/auth-context";

import { getServerBaseUrl } from "@/lib/env";

import { ArrowUpRight } from "lucide-react";

import { SkillsBrowser } from "@/components/skills/skills-browser";

import { useLocale } from "@/lib/i18n";

import {

  INSPIRATION_CARDS,

  INSPIRATION_CATEGORIES,

  type InspirationCard,

} from "@/lib/inspiration-library";

import {

  DESIGN_SITES,

  DESIGN_SITE_CATEGORIES,

  type DesignSite,

} from "@/lib/inspiration-sites";



type ExtractResult = {

  site: string;

  pageUrl: string;

  title: string | null;

  description: string | null;

  imageUrl: string | null;

  prompt: string;

  thin: boolean;

};



/**

 * 工作台内的灵感库。

 *

 * 两个页签：

 *  1. 灵感卡 —— 内置 24 张，提示词写具体了，点一下就能开工（本地版没有社区数据，

 *     所以内容必须自带）。

 *  2. 找素材 —— 常用设计站外链 +「粘链接 → 提取提示词 → 收藏素材」。

 *     提取读的是页面自己声明的 og:/twitter: 元数据，不是让模型看图瞎编；

 *     抓不到就明说抓不到，不假装成功。

 */

export default function DiscoverPage() {

  const { t } = useLocale();

  const { session } = useAuth();

  // 一级：这里能用什么（技能 / 灵感 / 品牌）。二级只属于「灵感」——
  // 灵感卡与设计站是同一件事（找参考），不该各占一个一级入口。
  const [tab, setTab] = useState<"skills" | "inspiration" | "brand">("skills");
  const [subTab, setSubTab] = useState<"ideas" | "sites">("ideas");



  const [query, setQuery] = useState("");

  const [category, setCategory] = useState<string>("全部");

  const [copiedId, setCopiedId] = useState<string | null>(null);



  const [siteFilter, setSiteFilter] = useState<string>("全部");

  const [sourceUrl, setSourceUrl] = useState("");

  const [extracting, setExtracting] = useState(false);

  const [extractError, setExtractError] = useState<string | null>(null);

  const [result, setResult] = useState<ExtractResult | null>(null);

  const [promptDraft, setPromptDraft] = useState("");

  const [collecting, setCollecting] = useState(false);

  const [collectMsg, setCollectMsg] = useState<string | null>(null);



  const cards = useMemo(() => {

    const q = query.trim().toLowerCase();

    return INSPIRATION_CARDS.filter((card) => {

      if (category !== "全部" && card.category !== category) return false;

      if (!q) return true;

      return (

        card.title.toLowerCase().includes(q) ||

        card.prompt.toLowerCase().includes(q) ||

        card.category.toLowerCase().includes(q)

      );

    });

  }, [query, category]);



  const sites = useMemo(

    () =>

      siteFilter === "全部"

        ? DESIGN_SITES

        : DESIGN_SITES.filter((site) => site.category === siteFilter),

    [siteFilter],

  );



  const startWith = (prompt: string) => {

    try {

      sessionStorage.setItem("look:seed-prompt", prompt);

    } catch {

      /* 隐私模式下写不进去就只是不带预填 */

    }

    // 用整页跳转而不是 router.push：在这个外壳里 push 到 /home 会被拦回原页。

    window.location.assign("/home");

  };



  const copyPrompt = async (card: InspirationCard) => {

    try {

      await navigator.clipboard.writeText(card.prompt);

      setCopiedId(card.id);

      setTimeout(() => setCopiedId(null), 1600);

    } catch {

      setCopiedId(null);

    }

  };



  const openSite = (site: DesignSite) => {

    window.open(site.url, "_blank", "noopener,noreferrer");

  };



  const extract = async () => {

    const url = sourceUrl.trim();

    if (!url) return;

    setExtracting(true);

    setExtractError(null);

    setResult(null);

    setCollectMsg(null);

    try {

      const response = await fetch(`${getServerBaseUrl()}/api/inspiration/extract`, {

        method: "POST",

        headers: { "content-type": "application/json" },

        body: JSON.stringify({ url }),

      });

      const body = await response.json().catch(() => null);

      if (!response.ok) {

        setExtractError(body?.error?.message ?? `${t("提取失败")}（${response.status}）`);

        return;

      }

      setResult(body as ExtractResult);

      setPromptDraft((body as ExtractResult).prompt);

    } catch {

      setExtractError(t("连不上服务端，重开一次应用再试。"));

    } finally {

      setExtracting(false);

    }

  };



  const collect = async () => {

    if (!result?.imageUrl) return;

    const token = session?.access_token;

    if (!token) {

      setCollectMsg(t("登录状态失效了，重开一次应用。"));

      return;

    }

    setCollecting(true);

    setCollectMsg(null);

    try {

      const response = await fetch(`${getServerBaseUrl()}/api/inspiration/collect`, {

        method: "POST",

        headers: {

          "content-type": "application/json",

          authorization: `Bearer ${token}`,

        },

        body: JSON.stringify({

          imageUrl: result.imageUrl,

          title: result.title ?? undefined,

          site: result.site,

        }),

      });

      const body = await response.json().catch(() => null);

      setCollectMsg(

        response.ok

          ? t("已收藏到素材库，标签「灵感收藏」")

          : (body?.error?.message ?? t("收藏失败")),

      );

    } catch {

      setCollectMsg(t("收藏失败，图可能不允许外链。"));

    } finally {

      setCollecting(false);

    }

  };



  return (

    <div className="mx-auto w-full max-w-[1440px] px-6 py-10 sm:px-10 sm:py-12">

      <header className="mb-8">

        <p className="mb-2 text-xs font-semibold uppercase tracking-[0.18em] text-muted-foreground">

          <span className="hidden sm:inline">Skills · Inspiration · Brand</span>

        </p>

        <h1 className="text-[28px] font-semibold leading-tight tracking-tight sm:text-[32px]">

          {t("灵感")}

        </h1>

        <p className="mt-3 max-w-[70ch] text-[15px] leading-7 text-muted-foreground">

          {t("技能、灵感、品牌素材都在这一页：挑一个技能直接开工，翻一张灵感卡照着来，或者把作品链接的质感拆成提示词。")}

        </p>

      </header>



      {/* 一级：页面级分类，用下划线。此前这里和下面的「探索/收藏/个人」都是
          同样的胶囊+填充态，两排长得一样，读起来就是两排并列的 tab —— 层级只能
          靠位置猜。下划线把「这是哪一页」和「这一页看哪一批」彻底分开。 */}
      <div className="mb-5 flex items-center gap-6 border-b border-border">

        {[

          { id: "skills" as const, label: t("技能") },

          { id: "inspiration" as const, label: t("灵感") },

          { id: "brand" as const, label: t("品牌") },

        ].map((item) => (

          <button

            key={item.id}

            type="button"

            onClick={() => setTab(item.id)}

            aria-pressed={tab === item.id}

            className={`-mb-px min-h-[40px] min-w-[52px] border-b-2 px-2 pb-2.5 text-sm font-medium transition-colors ${

              tab === item.id

                ? "border-foreground text-foreground"

                : "border-transparent text-muted-foreground hover:text-foreground"

            }`}

          >

            {item.label}

          </button>

        ))}

      </div>

      {/* 灵感内部的二级切换：灵感卡 / 找素材 */}

      {tab === "inspiration" && (

        <div className="mb-5 flex items-center gap-1">

          {[

            { id: "ideas" as const, label: t("灵感卡") },

            { id: "sites" as const, label: t("找素材") },

          ].map((item) => (

            <button

              key={item.id}

              type="button"

              onClick={() => setSubTab(item.id)}

              aria-pressed={subTab === item.id}

              className={`h-7 rounded-full px-2.5 text-xs transition-colors ${

                subTab === item.id

                  ? "bg-muted text-foreground"

                  : "text-muted-foreground hover:text-foreground"

              }`}

            >

              {item.label}

            </button>

          ))}

        </div>

      )}



      {tab === "skills" ? (

        <SkillsBrowser embedded />

      ) : tab === "brand" ? (

        <section className="flex flex-col gap-6">

          {/* 品牌套件不是「另一个页面」，是这套技能的输入源：色、字、标、图、语气
              定了之后，每一项技能的产出都从它出发。所以这里给的是五个入口，
              不是五张说明卡 —— 每一张点进去都是那一类资产本身。 */}
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">

            {[

              {

                title: t("配色"),

                body: t("主色、辅助色与纸白。定了之后，主图、海报、封面的提示词会带上这套颜色。"),

                preview: (

                  <div className="flex gap-1.5">

                    {["#8B5E4C", "#C9A96E", "#7FA18B", "#8B8680", "#F6F3EC"].map((hex) => (

                      <span

                        key={hex}

                        className="size-7 rounded-full ring-1 ring-inset ring-black/10"

                        style={{ backgroundColor: hex }}

                      />

                    ))}

                  </div>

                ),

              },

              {

                title: t("字体"),

                body: t("标题与正文的字体。中文字体版权要可商用，选定一次，全站复用。"),

                preview: (

                  <span className="text-[28px] font-semibold leading-none tracking-tight text-foreground">

                    Aa<span className="ml-1.5 text-[15px] font-normal text-muted-foreground">Bb</span>

                  </span>

                ),

              },

              {

                title: t("标志"),

                body: t("横版、竖版、单色三套，用在每张出图的角落，不重画。"),

                preview: (

                  <svg viewBox="0 0 48 24" className="h-7 w-14" aria-hidden>

                    <circle cx="12" cy="12" r="9" fill="none" stroke="currentColor" strokeWidth="1.5" />

                    <path d="M24 21 33 3" stroke="currentColor" strokeWidth="1.5" fill="none" />

                    <circle cx="39" cy="12" r="3" fill="currentColor" />

                  </svg>

                ),

              },

              {

                title: t("图片"),

                body: t("产品图、场景图与拍摄风格。同一件商品换角度，会让人以为不是同一件。"),

                preview: (

                  <div className="flex gap-1">

                    {[0, 1, 2].map((i) => (

                      <span

                        key={i}

                        className="size-7 rounded-[5px] border border-border bg-gradient-to-br from-neutral-200 to-neutral-400"

                      />

                    ))}

                  </div>

                ),

              },

              {

                title: t("规范"),

                body: t("标志什么时候用横版、什么时候用单色。这一页是给外包和印刷厂看的。"),

                preview: (

                  <div className="flex flex-col gap-1">

                    {[44, 36, 28].map((w) => (

                      <span key={w} className="h-1 rounded-full bg-foreground/25" style={{ width: w }} />

                    ))}

                  </div>

                ),

              },

              {

                title: t("语气"),

                body: t("文案怎么写、不要哪些词。这一项最省时间：它决定了每次生成的腔调。"),

                preview: (

                  <span className="rounded-md bg-muted px-2 py-1 text-xs text-muted-foreground">

                    {t("不要「赋能」「生态」")}

                  </span>

                ),

              },

            ].map((item) => (

              <a

                key={item.title}

                href="/brand-kit"

                className="group flex flex-col justify-between gap-5 rounded-2xl border border-border bg-card p-5 transition-colors hover:border-foreground/30"

              >

                <div className="flex h-12 items-center text-foreground/80">{item.preview}</div>

                <div>

                  <h2 className="flex items-center gap-1.5 text-base font-semibold text-foreground">

                    {item.title}

                    <ArrowUpRight className="size-3.5 text-muted-foreground opacity-0 transition-opacity group-hover:opacity-100" />

                  </h2>

                  <p className="mt-1.5 text-sm leading-6 text-muted-foreground">{item.body}</p>

                </div>

              </a>

            ))}

          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-border bg-card px-5 py-4">

            <p className="text-sm text-muted-foreground">

              {t("这几项填完之后，本页每一个技能的产出都会自动贴合你的品牌。")}

            </p>

            <a

              href="/brand-kit"

              className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-foreground px-4 text-sm font-medium text-background transition-opacity hover:opacity-90"

            >

              {t("打开品牌套件")}

              <ArrowUpRight className="size-3.5" />

            </a>

          </div>

        </section>

      ) : subTab === "ideas" ? (

        <>

          <div className="mb-6 flex flex-col gap-4 sm:flex-row sm:items-center">

            <input

              value={query}

              onChange={(event) => setQuery(event.target.value)}

              placeholder={t("搜灵感：海报、Logo、包装、社媒…")}

              className="h-11 w-full rounded-xl border border-border bg-card px-4 text-sm outline-none transition-colors focus:border-foreground/40 sm:max-w-md"

            />

            <span className="text-sm text-muted-foreground">

              {t("共")} {cards.length} {t("张")}

            </span>

          </div>



          <div className="mb-8 flex flex-wrap gap-2">

            {["全部", ...INSPIRATION_CATEGORIES].map((item) => {

              const active = category === item;

              return (

                <button

                  key={item}

                  type="button"

                  onClick={() => setCategory(item)}

                  className={`h-9 rounded-full border px-4 text-sm transition-colors ${

                    active

                      ? "border-foreground bg-foreground text-background"

                      : "border-border bg-card text-foreground/70 hover:border-foreground/30"

                  }`}

                >

                  {item === "全部" ? t("全部") : item}

                </button>

              );

            })}

          </div>



          {cards.length === 0 ? (

            <div className="rounded-2xl border border-dashed border-border py-20 text-center text-sm text-muted-foreground">

              {t("没有匹配的灵感，换个词试试。")}

            </div>

          ) : (

            <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-4">

              {cards.map((card) => (

                <article

                  key={card.id}

                  className="group flex cursor-pointer flex-col"

                >

                  {/* 与技能卡同一套骨架：4:3 封面 + 浮在角上的分类 + 标题 + 两行说明。
                      封面就是这条提示词的产物，所以「点进去看到什么」和「封面长什么样」
                      本来就是同一件事 —— 这正是两张卡能收进一个网格的前提。 */}
                  <div className="relative overflow-hidden rounded-xl border border-border bg-muted">

                    <img

                      src={card.image}

                      alt=""

                      loading="lazy"

                      className="aspect-[4/3] w-full object-cover transition-transform duration-300 group-hover:scale-[1.02]"

                    />

                    <span className="absolute left-2 top-2 rounded-full bg-background/85 px-2 py-0.5 text-[11px] text-foreground backdrop-blur-sm">

                      {card.category}

                    </span>

                  </div>

                  <h2 className="mt-3 text-[15px] font-medium leading-6 text-foreground">

                    {card.title}

                  </h2>

                  <p className="mt-1 line-clamp-2 text-[13px] leading-5 text-muted-foreground">

                    {card.hint}

                  </p>

                  <div className="mt-2 flex items-center gap-3 text-xs">

                    <button

                      type="button"

                      onClick={() => startWith(card.prompt)}

                      className="text-foreground/80 underline-offset-4 transition-colors hover:text-foreground hover:underline"

                    >

                      {t("用它开始")}

                    </button>

                    <span aria-hidden className="text-border">·</span>

                    <button

                      type="button"

                      onClick={() => copyPrompt(card)}

                      className="text-muted-foreground transition-colors hover:text-foreground"

                    >

                      {copiedId === card.id ? t("已复制") : t("复制提示词")}

                    </button>

                  </div>

                </article>

              ))}

            </div>

          )}

        </>

      ) : (

        <>

          <section className="mb-10 rounded-[14px] border border-border bg-card p-5 sm:p-6">

            <h2 className="mb-1 text-base font-medium">{t("粘一条作品链接")}</h2>

            <p className="mb-4 text-[13px] leading-6 text-muted-foreground">

              {t("支持任意公开页面：读到它的标题、描述和主图，套成一条能直接改的提示词。读不到会直说。")}

            </p>

            <div className="flex flex-col gap-2 sm:flex-row">

              <input

                value={sourceUrl}

                onChange={(event) => setSourceUrl(event.target.value)}

                onKeyDown={(event) => {

                  if (event.key === "Enter") void extract();

                }}

                placeholder="https://www.behance.net/gallery/..."

                className="h-11 w-full rounded-xl border border-border bg-background px-4 text-sm outline-none transition-colors focus:border-foreground/40"

              />

              <button

                type="button"

                onClick={() => void extract()}

                disabled={extracting || !sourceUrl.trim()}

                className="inline-flex h-11 shrink-0 items-center justify-center gap-2 rounded-xl bg-foreground px-5 text-sm font-medium text-background transition-opacity hover:opacity-90 disabled:opacity-40"

              >

                {extracting ? (

                  <Loader2 className="size-4 animate-spin" />

                ) : (

                  <Sparkles className="size-4" />

                )}

                {t("提取提示词")}

              </button>

            </div>



            {extractError ? (

              <p className="mt-3 text-[13px] text-destructive">{extractError}</p>

            ) : null}



            {result ? (

              <div className="mt-5 grid gap-5 border-t border-border pt-5 sm:grid-cols-[220px_1fr]">

                <div className="overflow-hidden rounded-xl border border-border bg-muted">

                  {result.imageUrl ? (

                    // biome-ignore lint/performance/noImgElement: 外链主图不走 next/image 优化

                    <img

                      src={result.imageUrl}

                      alt={result.title ?? "参考图"}

                      className="h-[220px] w-full object-cover"

                      referrerPolicy="no-referrer"

                    />

                  ) : (

                    <div className="flex h-[220px] items-center justify-center px-3 text-center text-xs text-muted-foreground">

                      {t("这个页面没给主图")}

                    </div>

                  )}

                </div>

                <div className="min-w-0">

                  <p className="mb-1 truncate text-sm font-medium">

                    {result.title ?? t("未命名作品")}

                  </p>

                  <p className="mb-3 truncate text-xs text-muted-foreground">

                    {result.site}

                    {result.description ? ` · ${result.description}` : ""}

                  </p>

                  <textarea

                    value={promptDraft}

                    onChange={(event) => setPromptDraft(event.target.value)}

                    rows={7}

                    className="w-full resize-y rounded-xl border border-border bg-background p-3 font-mono text-xs leading-6 outline-none transition-colors focus:border-foreground/40"

                  />

                  {result.thin ? (

                    <p className="mt-2 text-xs text-muted-foreground">

                      {t("这个站点没声明元数据，提示词是按骨架给的草稿，改两处再用。")}

                    </p>

                  ) : null}

                  <div className="mt-3 flex flex-wrap gap-2">

                    <button

                      type="button"

                      onClick={() => startWith(promptDraft)}

                      className="h-10 rounded-xl bg-foreground px-4 text-sm font-medium text-background transition-opacity hover:opacity-90"

                    >

                      {t("用它开始")}

                    </button>

                    <button

                      type="button"

                      onClick={() => void collect()}

                      disabled={collecting || !result.imageUrl}

                      className="inline-flex h-10 items-center gap-2 rounded-xl border border-border px-4 text-sm text-foreground/70 transition-colors hover:border-foreground/30 disabled:opacity-40"

                    >

                      {collecting ? (

                        <Loader2 className="size-4 animate-spin" />

                      ) : (

                        <Star className="size-4" />

                      )}

                      {t("收藏素材")}

                    </button>

                    <button

                      type="button"

                      onClick={() =>

                        window.open(result.pageUrl, "_blank", "noopener,noreferrer")

                      }

                      className="inline-flex h-10 items-center gap-2 rounded-xl border border-border px-4 text-sm text-foreground/70 transition-colors hover:border-foreground/30"

                    >

                      <ExternalLink className="size-4" />

                      {t("打开原页")}

                    </button>

                  </div>

                  {collectMsg ? (

                    <p className="mt-2 text-xs text-muted-foreground">{collectMsg}</p>

                  ) : null}

                </div>

              </div>

            ) : null}

          </section>



          <div className="mb-5 flex flex-wrap items-center gap-2">

            {DESIGN_SITE_CATEGORIES.map((item) => {

              const active = siteFilter === item;

              return (

                <button

                  key={item}

                  type="button"

                  onClick={() => setSiteFilter(item)}

                  className={`h-9 rounded-full border px-4 text-sm transition-colors ${

                    active

                      ? "border-foreground bg-foreground text-background"

                      : "border-border bg-card text-foreground/70 hover:border-foreground/30"

                  }`}

                >

                  {t(item)}

                </button>

              );

            })}

          </div>



          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">

            {sites.map((site) => (

              <button

                key={site.id}

                type="button"

                onClick={() => openSite(site)}

                className="group flex flex-col items-start rounded-[14px] border border-border bg-card p-4 text-left transition-[transform,box-shadow,border-color] duration-200 hover:-translate-y-0.5 hover:border-foreground/20 hover:shadow-md"

              >

                <span className="mb-2 flex w-full items-center justify-between">

                  <span className="text-sm font-medium">{site.name}</span>

                  <ExternalLink className="size-3.5 text-muted-foreground transition-colors group-hover:text-foreground" />

                </span>

                <span className="mb-2 rounded-full bg-muted px-2 py-0.5 text-xs text-muted-foreground">

                  {t(site.category)}

                </span>

                <span className="text-xs leading-5 text-muted-foreground">

                  {t(site.note)}

                </span>

              </button>

            ))}

          </div>

        </>

      )}

    </div>

  );

}

