"use client";

import { AnimatePresence, motion } from "framer-motion";
import { ListFilter, Plus, Search, ShieldCheck } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import type { SkillCategory, SkillDetail, SkillListItem } from "@loomic/shared";

import { SkillsSkeleton } from "@/components/skeletons/skills-skeleton";
import { CreateSkillDialog } from "@/components/skills/create-skill-dialog";
import { ImportPanel } from "@/components/skills/import-panel";
import { MarketplacePanel } from "@/components/skills/marketplace-panel";
import { PublishedPanel } from "@/components/skills/published-panel";
import { SkillCard } from "@/components/skills/skill-card";
import { SkillDetailDialog } from "@/components/skills/skill-detail-dialog";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { useAuth } from "@/lib/auth-context";
import { startSkill } from "@/lib/community-api";
import { useLocale } from "@/lib/i18n";
import {
  ApiAuthError,
  createSkill,
  deleteSkill,
  fetchSkillDetail,
  fetchSkills,
  setSkillFavorite,
  fetchWorkspaceSkills,
  installSkill,
  toggleSkill,
  uninstallSkill,
} from "@/lib/server-api";
import { cn } from "@/lib/utils";

// ---------------------------------------------------------------------------
// Tab types
// ---------------------------------------------------------------------------

/**
 * 三个 tab 按「谁的视角」分，而不是按安装状态分：
 *   探索 = 目录里能用的全部（官方 + 社区 + 自己的）
 *   收藏 = 我星标过的
 *   个人 = 我创建的 + 导入入口
 * 安装/启停仍然是卡片上的开关，和 tab 正交。
 */
type SkillsTab = "explore" | "favorites" | "mine";

const TAB_LABELS: Record<SkillsTab, string> = {
  explore: "探索",
  favorites: "收藏",
  mine: "个人",
};

const TABS: SkillsTab[] = ["explore", "favorites", "mine"];

// ---------------------------------------------------------------------------
// Category filter options
// ---------------------------------------------------------------------------

const CATEGORIES: Array<{ value: SkillCategory; label: string }> = [
  { value: "brand", label: "品牌" },
  { value: "delivery", label: "设计交付" },
  { value: "image", label: "图像" },
  { value: "ui", label: "界面" },
  { value: "tool", label: "实用工具" },
  { value: "custom", label: "自定义" },
];

// ---------------------------------------------------------------------------
// Animation variants
// ---------------------------------------------------------------------------

const containerVariants = {
  hidden: {},
  visible: { transition: { staggerChildren: 0.05 } },
};

const emptyVariants = {
  hidden: { opacity: 0, y: 8 },
  visible: { opacity: 1, y: 0, transition: { duration: 0.3 } },
};

// ---------------------------------------------------------------------------
// SkillsPage
// ---------------------------------------------------------------------------

/**
 * 技能橱窗本体。
 *
 * 抽成组件是为了让「灵感」页能把技能、灵感、品牌收进同一个入口 —— 侧栏里
 * 不再有两个都在讲「这里能用什么」的地方。`embedded` 只控制页头与容器边距，
 * 内部状态（视角、筛选、详情弹层、试用）两处行为完全一致。
 */
export function SkillsBrowser({ embedded = false }: { embedded?: boolean }) {
  const { t } = useLocale();
  const { session } = useAuth();

  // Token ref pattern (same as settings page)
  const accessTokenRef = useRef(session?.access_token);
  accessTokenRef.current = session?.access_token;
  const hasInitialized = useRef(false);

  const getToken = useCallback(() => accessTokenRef.current, []);

  // Tab state
  const [activeTab, setActiveTab] = useState<SkillsTab>("explore");

  // Data state
  const [skills, setSkills] = useState<SkillListItem[]>([]);
  const [pageLoading, setPageLoading] = useState(true);

  // Filter state (installed tab only)
  const [searchQuery, setSearchQuery] = useState("");
  const [selectedCategories, setSelectedCategories] = useState<
    Set<SkillCategory>
  >(new Set());
  const [officialOnly, setOfficialOnly] = useState(false);

  // Dialog state (installed tab only)
  const [createOpen, setCreateOpen] = useState(false);
  const [detailSkill, setDetailSkill] = useState<SkillDetail | null>(null);
  const [detailOpen, setDetailOpen] = useState(false);
  const [detailLoading, setDetailLoading] = useState(false);

  // ---------------------------------------------------------------------------
  // Data loading
  // ---------------------------------------------------------------------------

  const loadSkills = useCallback(async () => {
    const token = getToken();
    if (!token) return;

    try {
      const [catalog, workspace] = await Promise.all([
        fetchSkills(token),
        fetchWorkspaceSkills(token).catch(() => ({
          skills: [] as SkillListItem[],
        })),
      ]);

      // Merge install status from workspace into catalog
      const installedMap = new Map(
        (workspace.skills as SkillListItem[]).map((ws: SkillListItem) => [
          ws.id,
          ws,
        ]),
      );
      const merged = (catalog.skills as SkillListItem[]).map(
        (skill: SkillListItem) => {
          const ws = installedMap.get(skill.id);
          return ws
            ? {
                ...skill,
                installed: true,
                enabled: ws.enabled ?? true,
                installedAt: ws.installedAt,
              }
            : { ...skill, installed: false, enabled: false };
        },
      );
      setSkills(merged);
    } catch (err) {
      if (err instanceof ApiAuthError) return;
      console.error("Failed to fetch skills:", err);
    }
  }, [getToken]);

  useEffect(() => {
    if (hasInitialized.current) return;
    if (!session?.access_token) return;
    hasInitialized.current = true;

    (async () => {
      setPageLoading(true);
      await loadSkills();
      setPageLoading(false);
    })();
  }, [session?.access_token, loadSkills]);

  // ---------------------------------------------------------------------------
  // Filtered skills
  // ---------------------------------------------------------------------------

  const filteredSkills = useMemo(() => {
    let result = skills;

    // Search filter
    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase();
      result = result.filter(
        (s) =>
          s.name.toLowerCase().includes(q) ||
          s.description.toLowerCase().includes(q),
      );
    }

    // Category filter
    if (selectedCategories.size > 0) {
      result = result.filter((s) => selectedCategories.has(s.category));
    }

    // Official only filter
    if (officialOnly) {
      result = result.filter((s) => s.source === "system");
    }

    return result;
  }, [skills, searchQuery, selectedCategories, officialOnly]);

  // tab 再切一刀：探索看全部，收藏只看星标，个人只看自己建的。
  // 搜索/分类筛选先作用在上面，所以三个 tab 的筛选行为一致。
  const tabSkills = useMemo(() => {
    if (activeTab === "favorites") {
      return filteredSkills.filter((s) => s.favorited);
    }
    if (activeTab === "mine") {
      return filteredSkills.filter((s) => s.source === "user");
    }
    return filteredSkills;
  }, [activeTab, filteredSkills]);

  const emptyCopy =
    activeTab === "favorites"
      ? {
          title: "还没有收藏",
          hint: "点卡片右下角的星标，把常用的技能收进来",
        }
      : activeTab === "mine"
        ? {
            title: "还没有自己的技能",
            hint: "新建一个，或从 JSON / 目录导入",
          }
        : {
            title: "暂无技能",
            hint: "创建自定义技能来扩展您智能体的能力",
          };

  // ---------------------------------------------------------------------------
  // Category toggle
  // ---------------------------------------------------------------------------

  const toggleCategory = useCallback((cat: SkillCategory) => {
    setSelectedCategories((prev) => {
      const next = new Set(prev);
      if (next.has(cat)) {
        next.delete(cat);
      } else {
        next.add(cat);
      }
      return next;
    });
  }, []);

  // ---------------------------------------------------------------------------
  // Actions
  // ---------------------------------------------------------------------------

  /**
   * 收藏：先乐观翻状态，请求失败再翻回来。
   * 收藏是轻操作，不快照不 loading，翻错了立刻纠正即可。
   */
  const handleToggleFavorite = useCallback(
    async (skillId: string) => {
      const token = getToken();
      if (!token) return;

      const current = skills.find((s) => s.id === skillId);
      const next = !current?.favorited;

      // 星要立刻变色，旁边的收藏数也要立刻跟着动。
      // 只改 favorited 的话，星亮了但数字还是旧的 —— 用户会觉得"没点上"，
      // 而数据库那边其实已经加过了。两个字段必须同一次状态更新里一起写。
      // 注意别用辅助函数回包 `...s`：那样写反顺序会把 favorited 覆盖回原值，
      // 表现是星不亮、数字一直涨。
      const applyFavorite = (s: (typeof skills)[number], on: boolean) => ({
        ...s,
        favorited: on,
        favoriteCount: Math.max(0, (s.favoriteCount ?? 0) + (on ? 1 : -1)),
      });

      setSkills((prev) =>
        prev.map((s) => (s.id === skillId ? applyFavorite(s, next) : s)),
      );

      try {
        await setSkillFavorite(token, skillId, next);
      } catch (err) {
        if (err instanceof ApiAuthError) return;
        setSkills((prev) =>
          prev.map((s) => (s.id === skillId ? applyFavorite(s, !next) : s)),
        );
        console.error("Failed to toggle favorite:", err);
      }
    },
    [getToken, skills],
  );

  const handleToggle = useCallback(
    async (skillId: string, enabled: boolean) => {
      const token = getToken();
      if (!token) return;

      // Optimistic update
      setSkills((prev) =>
        prev.map((s) => (s.id === skillId ? { ...s, enabled } : s)),
      );

      try {
        await toggleSkill(token, skillId, enabled);
      } catch {
        // Revert on failure
        setSkills((prev) =>
          prev.map((s) => (s.id === skillId ? { ...s, enabled: !enabled } : s)),
        );
      }
    },
    [getToken],
  );

  const handleCardClick = useCallback(
    async (skill: SkillListItem) => {
      const token = getToken();
      if (!token) return;

      setDetailLoading(true);
      setDetailOpen(true);

      try {
        const result = await fetchSkillDetail(token, skill.id);
        setDetailSkill(result.skill);
      } catch (err) {
        if (err instanceof ApiAuthError) return;
        // Fallback: display as much as we have
        setDetailSkill({
          ...skill,
          license: null,
          skillContent: "",
          createdBy: null,
        });
      } finally {
        setDetailLoading(false);
      }
    },
    [getToken],
  );

  const handleInstall = useCallback(
    async (skillId: string) => {
      const token = getToken();
      if (!token) return;
      try {
        await installSkill(token, skillId);
        await loadSkills();
      } catch (err) {
        console.error("Failed to install skill:", err);
      }
    },
    [getToken, loadSkills],
  );

  const handleUninstall = useCallback(
    async (skillId: string) => {
      const token = getToken();
      if (!token) return;
      try {
        await uninstallSkill(token, skillId);
        setDetailOpen(false);
        await loadSkills();
      } catch (err) {
        console.error("Failed to uninstall skill:", err);
      }
    },
    [getToken, loadSkills],
  );

  const handleCreate = useCallback(
    async (data: {
      name: string;
      description: string;
      category: SkillCategory;
      skillContent: string;
      files?: Array<{ filePath: string; content: string }>;
    }) => {
      const token = getToken();
      if (!token) return;
      try {
        await createSkill(token, data);
        await loadSkills();
      } catch (err) {
        console.error("Failed to create skill:", err);
      }
    },
    [getToken, loadSkills],
  );

  const handleDelete = useCallback(
    async (skillId: string) => {
      const token = getToken();
      if (!token) return;
      await deleteSkill(token, skillId);
      setDetailOpen(false);
      await loadSkills();
    },
    [getToken, loadSkills],
  );

  /**
   * 试用技能。
   *
   * 后端只会回两样东西：一个画布地址，或者一段组装好的提示词。有画布就直接
   * 进去；没有就把提示词交给首页输入框 —— 走和灵感库「用它开始」同一条路
   * （sessionStorage + 整页跳转，因为外壳里 router.push("/home") 会被拦回去）。
   * 原来是 window.alert，长提示词糊成一片且复制不出来，等于试用链断了。
   */
  const handleStart = useCallback(
    async (skillId: string, action: "canvas" | "brief") => {
      const token = getToken();
      if (!token) return;
      const result = await startSkill(token, skillId, action, {});
      if (result.canvasUrl) {
        window.location.href = result.canvasUrl;
        return;
      }
      try {
        sessionStorage.setItem("look:seed-prompt", result.brief.prompt);
      } catch {
        /* 隐私模式下写不进去，就只是不带预填 */
      }
      window.location.assign("/home");
    },
    [getToken],
  );

  /** After marketplace install or URL import, reload the installed skills list */
  const handleExternalInstall = useCallback(async () => {
    await loadSkills();
  }, [loadSkills]);

  // 导入完跳到「个人」，那里才是自己技能的家
  const switchToInstalled = useCallback(() => {
    setActiveTab("mine");
  }, []);

  // ---------------------------------------------------------------------------
  // Loading
  // ---------------------------------------------------------------------------

  if (pageLoading) {
    return <SkillsSkeleton />;
  }

  // ---------------------------------------------------------------------------
  // Render
  // ---------------------------------------------------------------------------

  const hasActiveFilters =
    searchQuery.trim().length > 0 ||
    selectedCategories.size > 0 ||
    officialOnly;

  return (
    <div
      className={cn(
        embedded ? "" : "mx-auto w-full max-w-[1440px] px-6 py-10 sm:px-10 sm:py-12",
      )}
    >
      {!embedded && (
        <>
          <h1 className="text-[28px] font-semibold leading-tight tracking-tight sm:text-[32px]">
            {t("技能")}
          </h1>
          <p className="mt-2 mb-6 text-balance text-sm text-muted-foreground sm:mb-8 sm:text-base">
            {t("为您的智能体提供预封装且可重复的最佳实践与工具")}
          </p>
        </>
      )}

      {/* 一行装下全部筛选：视角（探索/收藏/个人）+ 分类 + 搜索 + 官方。
          原来视角是一排下划线 tab、筛选是另一排按钮，两排占掉首屏近 120px，
          而它们其实是同一件事——「我要看哪一批技能」。 */}
      <div className="mb-4 flex flex-wrap items-center gap-2 sm:mb-6 sm:gap-3">
        <div className="flex items-center gap-0.5 rounded-md bg-muted/50 p-0.5">
          {TABS.map((tab) => (
            <button
              key={tab}
              type="button"
              onClick={() => setActiveTab(tab)}
              aria-pressed={activeTab === tab}
              className={cn(
                "min-h-[32px] whitespace-nowrap rounded px-2.5 text-[13px] font-medium transition-colors sm:min-h-[26px]",
                activeTab === tab
                  ? "bg-background text-foreground shadow-sm"
                  : "text-muted-foreground hover:text-foreground",
              )}
            >
              {t(TAB_LABELS[tab])}
            </button>
          ))}
        </div>
            {/* Category filter */}
            <DropdownMenu>
              <DropdownMenuTrigger
                render={
                  <Button
                    variant="outline"
                    size="sm"
                    className="min-h-[44px] sm:min-h-0"
                  >
                    <ListFilter className="size-3.5" />
                    {t("筛选")}
                    {selectedCategories.size > 0 && (
                      <span className="ml-1 flex h-4 w-4 items-center justify-center rounded-full bg-foreground text-xs font-medium text-background">
                        {selectedCategories.size}
                      </span>
                    )}
                  </Button>
                }
              />
              <DropdownMenuContent align="start" sideOffset={4}>
                {CATEGORIES.map((cat) => (
                  <DropdownMenuCheckboxItem
                    key={cat.value}
                    checked={selectedCategories.has(cat.value)}
                    onClick={() => toggleCategory(cat.value)}
                  >
                    {cat.label}
                  </DropdownMenuCheckboxItem>
                ))}
              </DropdownMenuContent>
            </DropdownMenu>

            {/* Search -- full width on mobile, constrained on desktop */}
            <div className="relative order-last w-full sm:order-none sm:max-w-sm sm:flex-1">
              <Search className="absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground" />
              <input
                type="text"
                placeholder={t("搜索技能...")}
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                aria-label={t("搜索技能")}
                className="h-10 w-full rounded-lg border border-input bg-transparent pl-8 pr-3 text-sm outline-none transition-colors placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 sm:h-7"
              />
            </div>

            {/* Official filter toggle */}
            <Button
              variant={officialOnly ? "default" : "outline"}
              size="sm"
              className="min-h-[44px] sm:min-h-0"
              onClick={() => setOfficialOnly((p) => !p)}
            >
              <ShieldCheck className="size-3.5" />
              {t("官方")}
            </Button>
          </div>


      {/* 新建技能入口只属于「个人」 */}
      {activeTab === "mine" && (
        <>
          {/* Add Custom Skill Banner */}
          <motion.div
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.25 }}
            className="mb-4 flex items-center gap-3 rounded-xl border border-border bg-card p-3 sm:mb-6 sm:gap-5 sm:p-5"
          >
            {/* Puzzle illustration */}
            <div className="hidden sm:flex shrink-0 items-center justify-center">
              <div className="relative h-16 w-20">
                {/* Card 1 */}
                <div className="absolute left-0 top-1 h-14 w-12 rounded-lg border border-border bg-secondary shadow-sm" />
                {/* Card 2 (overlapping) */}
                <div className="absolute left-5 top-0 h-14 w-12 rounded-lg border border-border bg-card shadow-sm flex items-center justify-center">
                  <svg
                    aria-hidden="true"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth={1.5}
                    className="size-6 text-muted-foreground"
                  >
                    <path d="M15.39 4.39a1 1 0 0 0 1.68-.474 2.5 2.5 0 1 1 3.014 3.015 1 1 0 0 0-.474 1.68l1.683 1.682a2.414 2.414 0 0 1 0 3.414L19.61 15.39a1 1 0 0 1-1.68-.474 2.5 2.5 0 1 0-3.014 3.015 1 1 0 0 1 .474 1.68l-1.683 1.682a2.414 2.414 0 0 1-3.414 0L8.61 19.61a1 1 0 0 0-1.68.474 2.5 2.5 0 1 1-3.014-3.015 1 1 0 0 0 .474-1.68l-1.683-1.682a2.414 2.414 0 0 1 0-3.414L4.39 8.61a1 1 0 0 1 1.68.474 2.5 2.5 0 1 0 3.014-3.015 1 1 0 0 1-.474-1.68l1.683-1.682a2.414 2.414 0 0 1 3.414 0z" />
                  </svg>
                </div>
              </div>
            </div>

            <div className="flex-1 min-w-0">
              <h3 className="text-sm font-medium text-foreground">
                {t("添加自定义技能")}
              </h3>
              <p className="mt-0.5 text-xs text-muted-foreground">
                {t("添加技能以解锁您智能体的新功能")}
              </p>
            </div>

            <Button size="sm" onClick={() => setCreateOpen(true)}>
              <Plus className="size-3.5" />
              {t("添加")}
            </Button>
          </motion.div>

        </>
      )}

          {/* Skills Grid */}
          {tabSkills.length === 0 ? (
            <motion.div
              variants={emptyVariants}
              initial="hidden"
              animate="visible"
              className="flex flex-col items-center justify-center py-20 text-center"
            >
              <div className="mb-4 flex h-12 w-12 items-center justify-center rounded-full bg-muted">
                <Search className="size-5 text-muted-foreground" />
              </div>
              <p className="text-sm font-medium text-foreground">
                {hasActiveFilters ? t("未找到匹配的技能") : emptyCopy.title}
              </p>
              <p className="mt-1 text-xs text-muted-foreground">
                {hasActiveFilters ? t("尝试调整搜索或筛选条件") : emptyCopy.hint}
              </p>
            </motion.div>
          ) : (
            <motion.div
              variants={containerVariants}
              initial="hidden"
              animate="visible"
              className="grid grid-cols-1 gap-x-4 gap-y-7 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4"
            >
              <AnimatePresence mode="popLayout">
                {tabSkills.map((skill) => (
                  <SkillCard
                    key={skill.id}
                    skill={skill}
                    onToggle={handleToggle}
                    onClick={handleCardClick}
                    onUninstall={handleUninstall}
                    onToggleFavorite={handleToggleFavorite}
                  />
                ))}
              </AnimatePresence>
            </motion.div>
          )}

      {/* 个人页底部：从文件导入 */}
      {activeTab === "mine" && (
        <div className="mt-10">
          <ImportPanel
            accessToken={getToken}
            onImported={handleExternalInstall}
            onSwitchToInstalled={switchToInstalled}
          />
        </div>
      )}

      {/* 探索页底部：社区技能包（别人发布的可装包，和目录是两回事） */}
      {activeTab === "explore" && (
        <div className="mt-10 space-y-6">
          <PublishedPanel
            accessToken={getToken}
            onInstalled={handleExternalInstall}
          />
          <MarketplacePanel
            accessToken={getToken}
            onInstalled={handleExternalInstall}
          />
        </div>
      )}

      {/* Dialogs (installed tab only, but keep mounted for animation) */}
      <CreateSkillDialog
        open={createOpen}
        onOpenChange={setCreateOpen}
        onSubmit={handleCreate}
      />

      <SkillDetailDialog
        skill={detailSkill}
        open={detailOpen}
        onOpenChange={(open) => {
          setDetailOpen(open);
          if (!open) setDetailSkill(null);
        }}
        onInstall={handleInstall}
        onUninstall={handleUninstall}
        onDelete={handleDelete}
        onStart={handleStart}
      />
    </div>
  );
}
