"use client";

import type { ReadyAttachment } from "@/hooks/use-image-attachments";
import { HOME_INTENTS, type HomeIntent } from "@/lib/home-intents";
import { useLocale } from "@/lib/i18n";
import type {
  ImageGenerationPreference,
  ProjectSummary,
  VideoGenerationPreference,
} from "@loomic/shared";
import { motion } from "framer-motion";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";

import { DeleteProjectDialog } from "@/components/delete-project-dialog";
import { HomeDiscoveryGallery } from "@/components/home-discovery-gallery";
import { HomeExampleBrowser } from "@/components/home-example-browser";
import { HomePrompt, type HomePromptHandle } from "@/components/home-prompt";
import { HomeSkillFloor } from "@/components/home-skill-floor";
import { LoomicLogo } from "@/components/icons/loomic-logo";
import { LoadingScreen } from "@/components/loading-screen";
import { LogoMockupGuide } from "@/components/logo-mockup-guide";
import { HomeProjectsSkeleton } from "@/components/skeletons/home-skeleton";
import { useCreateProject } from "@/hooks/use-create-project";
import { useDeleteProject } from "@/hooks/use-delete-project";
import { useImageAttachments } from "@/hooks/use-image-attachments";
import { useAuth } from "@/lib/auth-context";
import { loadHomeDiscoveryCategories } from "@/lib/home-discovery-library";
import {
  type HomeDiscoverySelection,
  homeDiscoverySeedCategories,
} from "@/lib/home-discovery-seeds";
import { loadHomeExampleCategories } from "@/lib/home-example-library";
import {
  type HomeExampleSelection,
  homeExampleSeedCategories,
} from "@/lib/home-example-seeds";
import { EASE_OUT, hoverLift } from "@/lib/motion";
import { ApiAuthError, fetchProjects } from "@/lib/server-api";
import { formatDate } from "@/lib/utils";
import { Trash2 } from "lucide-react";

/** Maximum number of recent projects shown on the home page. */
const RECENT_PROJECTS_LIMIT = 4;

// ---------------------------------------------------------------------------
// Animation variants
// ---------------------------------------------------------------------------
// 与 lib/motion.ts 同一个缓动：入场快、收尾稳，位移只有 10px
const fadeUp = {
  hidden: { opacity: 0, y: 10 },
  visible: (i: number) => ({
    opacity: 1,
    y: 0,
    transition: { delay: i * 0.06, duration: 0.24, ease: EASE_OUT },
  }),
};

const cardStagger = {
  hidden: {},
  visible: { transition: { staggerChildren: 0.06, delayChildren: 0.1 } },
};

const cardItem = {
  hidden: { opacity: 0, y: 16, scale: 0.97 },
  visible: {
    opacity: 1,
    y: 0,
    scale: 1,
    transition: { duration: 0.4, ease: [0.25, 0.46, 0.45, 0.94] as const },
  },
};

// ---------------------------------------------------------------------------
// Home Page
// ---------------------------------------------------------------------------
export default function HomePage() {
  const { t, locale } = useLocale();
  const { session, signOut } = useAuth();
  const router = useRouter();

  const { create: createNewProject, creating } = useCreateProject();
  const handleDeleted = useCallback((id: string) => {
    setProjects((prev) => prev.filter((p) => p.id !== id));
  }, []);
  const { pendingId, deleting, requestDelete, confirmDelete, cancelDelete } =
    useDeleteProject({ onDeleted: handleDeleted });
  const [projects, setProjects] = useState<ProjectSummary[]>([]);
  const [projectsLoading, setProjectsLoading] = useState(true);
  const [homeDiscoveryCategories, setHomeDiscoveryCategories] = useState(
    homeDiscoverySeedCategories,
  );
  const [homeExampleCategories, setHomeExampleCategories] = useState(
    homeExampleSeedCategories,
  );
  const [selectedExample, setSelectedExample] =
    useState<HomeExampleSelection | null>(null);

  const promptRef = useRef<HomePromptHandle>(null);

  // Ref pattern: avoid token changes cascading through dep arrays
  const accessTokenRef = useRef(session?.access_token);
  accessTokenRef.current = session?.access_token;

  // Image attachments for the home prompt.
  // No projectId yet — uploads go to the general bucket; the project is created on submit.
  const {
    attachments: imageAttachments,
    addFiles,
    removeAttachment,
    clearAll: clearAttachments,
    isUploading,
    readyAttachments,
  } = useImageAttachments(session?.access_token ?? "");
  const signOutRef = useRef(signOut);
  signOutRef.current = signOut;
  const routerRef = useRef(router);
  routerRef.current = router;
  const hasInitialized = useRef(false);

  const getToken = useCallback(() => accessTokenRef.current, []);

  // -----------------------------------------------------------------------
  // Load recent projects
  // -----------------------------------------------------------------------
  const loadProjects = useCallback(async () => {
    const token = getToken();
    if (!token) return;
    setProjectsLoading(true);
    try {
      const data = await fetchProjects(token);
      setProjects(data.projects.slice(0, RECENT_PROJECTS_LIMIT));
    } catch (err) {
      if (err instanceof ApiAuthError) {
        await signOutRef.current();
        routerRef.current.replace("/login");
        return;
      }
      // Silently fail — the section just stays empty.
      console.warn("[home] failed to load recent projects", err);
    } finally {
      setProjectsLoading(false);
    }
  }, [getToken]);

  useEffect(() => {
    if (hasInitialized.current) return;
    hasInitialized.current = true;
    loadProjects();
  }, [loadProjects]);

  useEffect(() => {
    if (!session) {
      return;
    }

    let cancelled = false;

    void Promise.all([
      loadHomeExampleCategories(),
      loadHomeDiscoveryCategories(),
    ])
      .then(([exampleCategories, discoveryCategories]) => {
        if (cancelled) {
          return;
        }

        setHomeExampleCategories(exampleCategories);
        setHomeDiscoveryCategories(discoveryCategories);
      })
      .catch((error) => {
        console.warn("[home] failed to load home page seed content", error);
      });

    return () => {
      cancelled = true;
    };
  }, [session]);

  // -----------------------------------------------------------------------
  // Prompt submit → create project → navigate to canvas
  // -----------------------------------------------------------------------
  const handlePromptSubmit = useCallback(
    (
      prompt: string,
      attachments?: ReadyAttachment[],
      imageGenerationPreference?: ImageGenerationPreference,
      videoGenerationPreference?: VideoGenerationPreference,
      model?: string,
    ) => {
      setSelectedExample(null);
      clearAttachments();
      createNewProject({
        prompt,
        ...(attachments && attachments.length > 0 ? { attachments } : {}),
        ...(imageGenerationPreference ? { imageGenerationPreference } : {}),
        ...(videoGenerationPreference ? { videoGenerationPreference } : {}),
        ...(model ? { model } : {}),
      });
    },
    [createNewProject, clearAttachments],
  );

  const [logoGuideOpen, setLogoGuideOpen] = useState(false);

  const handleExampleSelect = useCallback(
    (selection: HomeExampleSelection) => {
      setSelectedExample(selection);
      // Follow the language switch: use the Chinese prompt variant when the
      // UI is Chinese (the model understands both).
      promptRef.current?.fill(
        locale === "zh" && selection.promptZh
          ? selection.promptZh
          : selection.prompt,
      );
      // Guided flows (e.g. logo mockup) open a step-by-step panel instead of
      // relying on the raw prompt alone.
      setLogoGuideOpen(selection.guide === "logo-mockup");
    },
    [locale],
  );

  const handleExampleClear = useCallback(() => {
    setSelectedExample(null);
  }, []);

  /**
   * A discovery card is a reference, not a command: fill the composer with the
   * case brief so the user can edit it, add detail, or send it as-is. Previously
   * this created a project and started a run the user never asked for.
   */
  const handleDiscoverySelect = useCallback(
    (selection: HomeDiscoverySelection) => {
      promptRef.current?.fill(selection.prompt);
      // A discovery card and an example card are two different sources for the
      // same composer — keep one at a time.
      setSelectedExample(null);
    },
    [],
  );


  /**
   * 一级意图 chip：要么把 brief 填进输入框（走真实生成管线），
   * 要么打开已经存在的流程。不做「点了没反应」的装饰。
   */
  const handleIntent = useCallback(
    (intent: HomeIntent) => {
      if (intent.opens === "logo-guide") {
        setLogoGuideOpen(true);
        return;
      }
      if (intent.prompt) {
        promptRef.current?.fill(intent.prompt);
      }
    },
    [setLogoGuideOpen],
  );

  // -----------------------------------------------------------------------
  // Render
  // -----------------------------------------------------------------------
  if (creating) {
    return <LoadingScreen />;
  }

  return (
    <div className="mx-auto flex w-full max-w-[1440px] flex-col items-center px-6 pt-10 pb-28 sm:px-10 sm:pb-14 md:pt-12 lg:pt-14">
      {/* Hero */}
      <motion.div
        initial="hidden"
        animate="visible"
        className="flex w-full flex-col items-center text-center"
      >
        {/* Logo + brand name */}
        <motion.div
          variants={fadeUp}
          custom={0}
          className="mb-3 flex items-center gap-2 md:mb-4"
        >
          <LoomicLogo className="size-7 text-foreground md:size-8" />
          <span className="text-xl font-semibold lowercase tracking-[0.18em] text-foreground md:text-2xl">
            look
          </span>
        </motion.div>

        <motion.h1
          variants={fadeUp}
          custom={1}
          className="mb-3 text-[32px] font-bold leading-[1.15] tracking-tight text-foreground sm:text-[44px] md:mb-4"
        >
          {t("创造力的边界不止是星辰大海")}
        </motion.h1>
        <motion.p
          variants={fadeUp}
          custom={2}
          className="mb-8 max-w-[560px] text-balance text-[17px] leading-[1.65] text-muted-foreground sm:text-[19px] md:mb-10"
        >
          {t("你的 AI 设计助手，从想法到作品")}
        </motion.p>

        {/* 一级意图：先选「要什么」，再写字。原来是空输入框面对用户，等于让人干想 */}
        <motion.div
          variants={fadeUp}
          custom={2.5}
          className="mb-4 flex w-full flex-wrap items-center justify-center gap-2 md:mb-5"
        >
          {HOME_INTENTS.map((intent) => (
            <button
              key={intent.id}
              type="button"
              onClick={() => handleIntent(intent)}
              title={intent.needsImage ? t("先在输入框里加一张图") : intent.label}
              className="flex min-h-[44px] items-center rounded-full border border-border bg-card px-4 text-sm text-muted-foreground transition-colors hover:border-foreground/30 hover:text-foreground"
            >
              {t(intent.label)}
            </button>
          ))}
        </motion.div>

        {/* Prompt input */}
        {/* 输入框限宽：hero 容器已与下方同宽，输入框必须自己收窄，
            否则 1300px 宽的单行输入框读起来要来回扫 */}
        <motion.div variants={fadeUp} custom={3} className="w-full max-w-[900px]">
          {logoGuideOpen && (
            <LogoMockupGuide
              locale={locale === "zh" ? "zh" : "en"}
              onClose={() => setLogoGuideOpen(false)}
              onLogo={(file) => addFiles([file])}
              onGenerate={(prompt) => promptRef.current?.fill(prompt)}
            />
          )}
          <HomePrompt
            ref={promptRef}
            onSubmit={handlePromptSubmit}
            disabled={creating}
            attachments={imageAttachments}
            onAddFiles={addFiles}
            onRemoveAttachment={removeAttachment}
            isUploading={isUploading}
            readyAttachments={readyAttachments}
            selectedSeed={selectedExample}
            onClearSelectedSeed={handleExampleClear}
          />
        </motion.div>

        <motion.div variants={fadeUp} custom={4} className="w-full">
          <HomeExampleBrowser
            categories={homeExampleCategories}
            selectedExample={selectedExample}
            onExampleSelect={handleExampleSelect}
          />
        </motion.div>
      </motion.div>

      {/* Design skills — the starting point, so it sits above the projects left behind */}
      <HomeSkillFloor />

      {/* Recent projects */}
      <div className="mt-12 w-full sm:mt-14 md:mt-20">
        <motion.div
          initial={{ opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ delay: 0.5, duration: 0.4, ease: "easeOut" }}
          className="mb-3 flex items-center justify-between md:mb-4"
        >
          <h2 className="text-lg font-semibold text-foreground sm:text-xl">
            {t("最近项目")}
          </h2>
          <Link
            href="/projects"
            className="flex min-h-[44px] items-center gap-1 text-sm text-muted-foreground transition-colors hover:text-foreground sm:text-[15px]"
          >
            {t("查看全部")}
            <span className="flex h-6 w-6 -rotate-90 items-center justify-center">
              <svg
                aria-hidden="true"
                xmlns="http://www.w3.org/2000/svg"
                fill="none"
                viewBox="0 0 13 8"
                className="h-[6px] w-[10px]"
              >
                <path
                  stroke="currentColor"
                  d="m1 .657 5.657 5.657L12.314.657"
                />
              </svg>
            </span>
          </Link>
        </motion.div>

        {projectsLoading ? (
          <HomeProjectsSkeleton />
        ) : (
          <motion.div
            variants={cardStagger}
            initial="hidden"
            animate="visible"
            className="grid grid-cols-2 gap-4 sm:grid-cols-[repeat(auto-fill,minmax(320px,1fr))] sm:gap-6"
          >
            {/* New project card */}
            <motion.button
              variants={cardItem}
              whileHover={hoverLift}
              whileTap={{ scale: 0.98 }}
              type="button"
              disabled={creating}
              onClick={() => createNewProject()}
              className="press surface-card aspect-[286/208] cursor-pointer bg-card p-2.5 sm:p-3.5"
            >
              <div className="flex h-full w-full flex-col items-center justify-center gap-2 rounded-xl bg-muted sm:gap-3">
                <svg
                  aria-hidden="true"
                  xmlns="http://www.w3.org/2000/svg"
                  fill="none"
                  viewBox="0 0 14 14"
                  className="h-5 w-5 text-foreground sm:h-6 sm:w-6"
                >
                  <path
                    fill="currentColor"
                    fillRule="evenodd"
                    d="M6.417 2.917a.583.583 0 0 1 1.166 0v3.5h3.5a.583.583 0 0 1 0 1.166h-3.5v3.5a.583.583 0 1 1-1.166 0v-3.5h-3.5a.583.583 0 1 1 0-1.166h3.5z"
                    clipRule="evenodd"
                  />
                </svg>
                <span className="text-xs font-semibold text-foreground sm:text-sm">
                  {t("新建项目")}
                </span>
              </div>
            </motion.button>

            {/* Project cards */}
            {projects.map((project) => (
              <motion.div
                key={project.id}
                variants={cardItem}
                whileHover={hoverLift}
                role="button"
                tabIndex={0}
                aria-label={`${t("打开项目")}：${project.name}`}
                className="press surface-card group relative aspect-[286/208] cursor-pointer bg-card p-2.5 text-left outline-none focus-visible:ring-2 focus-visible:ring-foreground/40 focus-visible:ring-offset-2 sm:p-3.5"
                onClick={() =>
                  router.push(`/canvas?id=${project.primaryCanvas.id}`)
                }
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault();
                    router.push(`/canvas?id=${project.primaryCanvas.id}`);
                  }
                }}
              >
                {/* Trash icon -- hover reveal */}
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    requestDelete(project.id);
                  }}
                  aria-label={`Delete ${project.name}`}
                  className="absolute right-3 top-3 z-10 flex size-8 items-center justify-center rounded-[4px] bg-foreground/70 text-background opacity-0 transition-all duration-300 hover:bg-foreground/80 group-hover:opacity-100 sm:right-5 sm:top-5"
                >
                  <Trash2 size={14} />
                </button>
                {/* Thumbnail */}
                <div className="aspect-[395/227] w-full overflow-hidden rounded-lg bg-muted">
                  {project.thumbnailUrl ? (
                    <img
                      src={project.thumbnailUrl}
                      alt=""
                      className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-[1.03]"
                      loading="lazy"
                      onError={(e) => {
                        (e.currentTarget as HTMLImageElement).style.display =
                          "none";
                      }}
                    />
                  ) : (
                    /* 空画布没有图可当封面 —— 用点阵 + 首字母占位，
                       比一块纯灰更能认出这是哪个项目 */
                    <div className="flex h-full w-full items-center justify-center bg-[radial-gradient(circle_at_1px_1px,var(--border)_1px,transparent_0)] [background-size:14px_14px]">
                      <span className="select-none text-2xl font-medium text-muted-foreground/40">
                        {project.name.trim().charAt(0) || "L"}
                      </span>
                    </div>
                  )}
                </div>
                {/* Info */}
                <div className="mt-2 flex items-center justify-between sm:mt-3">
                  <div className="truncate text-xs text-foreground sm:text-sm">
                    {project.name}
                  </div>
                </div>
                <div className="mt-0.5 text-xs text-muted-foreground sm:text-xs">
                  更新于 {formatDate(project.updatedAt)}
                </div>
              </motion.div>
            ))}
          </motion.div>
        )}
      </div>

      <HomeDiscoveryGallery
        categories={homeDiscoveryCategories}
        onCaseSelect={handleDiscoverySelect}
      />

      {/* Delete confirmation dialog */}
      <DeleteProjectDialog
        open={pendingId !== null}
        deleting={deleting}
        onConfirm={confirmDelete}
        onCancel={cancelDelete}
      />
    </div>
  );
}
