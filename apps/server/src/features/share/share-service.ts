import { randomBytes } from "node:crypto";

import type {
  AuthenticatedUser,
  UserSupabaseClient,
} from "../../supabase/user.js";

/**
 * Share links and element-level comments.
 *
 * The reviewer's path is deliberately account-free: a designer sends a link, the client
 * clicks it, pins a comment on the exact thing that is wrong, and the designer sees the
 * note on that element. No signup, no screenshot, no "左边那个再大一点" in WeChat.
 */

export type CanvasBrief = {
  requiredText?: string[] | undefined;
  brandColors?: string[] | undefined;
  forbiddenText?: string[] | undefined;
  targetSize?: string | undefined;
};

export type CanvasBriefInput = {
  requiredText?: string[] | undefined;
  brandColors?: string[] | undefined;
  forbiddenText?: string[] | undefined;
  targetSize?: string | undefined;
};

export type SharePayload = {
  token: string;
  canvasId: string;
  allowComments: boolean;
};

/** readByToken 的返回值；缓存就存这个形状 */
const OSS_MARKER_PREFIX = "oss://";

export type PublicShareRead = {
  canvasId: string;
  name: string;
  content: unknown;
  allowComments: boolean;
  comments: PublicComment[];
};

export type PublicComment = {
  id: string;
  elementId: string | null;
  x: number | null;
  y: number | null;
  authorName: string;
  body: string;
  resolved: boolean;
  createdAt: string;
};

/** 快照列表里的一项：只够画一个下拉框，不含内容 */
export type CanvasVersionSummary = {
  id: string;
  label: string;
  createdAt: string;
};

export class ShareError extends Error {
  constructor(
    readonly code: string,
    message: string,
    readonly statusCode = 400,
  ) {
    super(message);
  }
}

type AdminClient = {
  from: (table: string) => any;
};

function token(): string {
  // 16 bytes of url-safe randomness: short enough to paste, long enough to not guess.
  return randomBytes(16).toString("base64url");
}

/** 拼 Storage 公共 URL；拿不到就返回 null，交给本站接口兜底 */
function storagePublicUrl(file: Record<string, unknown>): string | null {
  const storageUrl = file.storageUrl;
  if (typeof storageUrl === "string" && storageUrl.startsWith("http")) {
    return storageUrl;
  }
  const marker = file.dataURL;
  if (typeof marker !== "string" || !marker.startsWith(OSS_MARKER_PREFIX))
    return null;
  const ref = marker.slice(OSS_MARKER_PREFIX.length);
  const slash = ref.indexOf("/");
  if (slash < 0) return null;
  const base =
    process.env.SUPABASE_URL ?? process.env.NEXT_PUBLIC_SUPABASE_URL ?? "";
  if (!base) return null;
  return `${base.replace(/\/$/, "")}/storage/v1/object/public/${ref.slice(0, slash)}/${ref.slice(slash + 1)}`;
}

/**
 * 公开分享用的画布内容。
 *
 * 图片 base64 在这里被剥掉：一张 1.76MB 的 JSON 全耗在 8 张图的 dataURL 上，
 * 而分享页只是看图，不需要把图塞进 JSON 里等它一次性下载完。
 * 改成每个文件一个 URL（`/api/share/:token/file/:id`，带 immutable 缓存），
 * 浏览器可以并行取、二次打开直接用缓存，JSON 本体降到几十 KB。
 */
async function publicCanvasContent(
  raw: unknown,
  shareToken: string,
): Promise<unknown> {
  if (!raw || typeof raw !== "object") return raw;
  const content = raw as {
    elements?: { fileId?: string | null }[];
    files?: Record<
      string,
      { mimeType?: string; created?: number } & Record<string, unknown>
    >;
    [key: string]: unknown;
  };
  const elements = content.elements ?? [];
  const used = new Set(
    elements
      .map((element) => element.fileId)
      .filter((id): id is string => typeof id === "string"),
  );
  // 不重新压缩（带 C2PA 的 JPEG 用 sharp 解要 10–15 秒），只剥掉不需要的字段。
  const files = Object.fromEntries(
    Object.entries(content.files ?? {})
      .filter(([id]) => used.has(id))
      .map(([id, file]) => [
        id,
        {
          id,
          mimeType: file.mimeType ?? "image/png",
          created: file.created ?? 0,
          // 已经外置到 Storage 的直接给公共 URL（浏览器直连、走 CDN 和浏览器缓存）；
          // 还内联着 base64 的老数据走本站单文件接口，一次请求解一次 base64。
          url: storagePublicUrl(file) ?? `/api/share/${shareToken}/file/${id}`,
        },
      ]),
  );
  return { ...content, elements, files };
}

export function createShareService(options: {
  createUserClient: (accessToken: string) => UserSupabaseClient;
  adminClient: AdminClient;
}) {
  // 公开分享的结果缓存 60 秒。
  // 冷态实测：这机器到 Supabase 单次往返 1–4 秒，1.76MB 的图片 base64 要拉 10–19 秒
  // （孤立文件已经在 publicCanvasContent 里裁掉了，剩下的都是真被引用的）。
  // 分享页打开、刷新、被转发后再点开都是同一个 token，10 秒太短 —— 客户刷新一次就再等 20 秒。
  // 代价：设计师改完画布，分享链接最多 60 秒后才看到新内容；发评论会立即失效缓存。
  const READ_CACHE_MS = 60_000;
  type RawFile = { dataURL?: string; mimeType?: string; storageUrl?: string };
  type CachedShare = {
    expiresAt: number;
    payload: PublicShareRead;
    rawFiles: Record<string, RawFile>;
  };
  // 同一 token 并发请求（分享页 + 若干个单文件请求）只打一次库。
  const readCache = new Map<string, CachedShare>();
  const inflight = new Map<string, Promise<CachedShare>>();

  /**
   * 读一次库，同时喂饱两个出口：网页要 payload（图换成 URL），
   * 单文件接口要 rawFiles（原始 base64）。同 token 的并发请求合并成一次查询 ——
   * 分享页一打开就是「1 个 JSON + 8 个图片」同时到，不合并要打 9 次库。
   */
  const loadShare = async (shareToken: string): Promise<CachedShare> => {
    const hit = readCache.get(shareToken);
    if (hit && hit.expiresAt > Date.now()) return hit;
    const running = inflight.get(shareToken);
    if (running) return running;

    const task = (async (): Promise<CachedShare> => {
      // 一次查询把 token、画布、评论全带回来。
      // 这台机器到 Supabase 一次往返 1.3–1.7 秒，串两次就是 3.3 秒 —— 分享页白等 2 秒。
      // PostgREST 的嵌套嵌入（canvas_shares → canvases → canvas_comments）实测 1.3 秒拿到全部。
      const { data: share, error: shareError } = await options.adminClient
        .from("canvas_shares")
        .select(
          "id, canvas_id, allow_comments, revoked, " +
            "canvas:canvases(id, name, content, brief, " +
            "comments:canvas_comments(id, element_id, x, y, author_name, body, resolved, created_at))",
        )
        .eq("token", shareToken)
        .maybeSingle();
      if (shareError) {
        throw new ShareError("share_query_failed", "读取分享链接失败。", 500);
      }
      if (!share || share.revoked) {
        throw new ShareError("share_not_found", "链接已失效或已被撤回。", 404);
      }

      const embedded = (share as { canvas?: unknown }).canvas;
      const canvas = (Array.isArray(embedded) ? embedded[0] : embedded) as
        | {
            id: string;
            name: string | null;
            content: unknown;
            comments?: unknown[];
          }
        | null
        | undefined;
      if (!canvas) {
        throw new ShareError("canvas_not_found", "画布不存在。", 404);
      }
      const comments = canvas.comments ?? [];

      const rawContent = (canvas.content ?? {}) as {
        files?: Record<string, RawFile>;
      };
      const payload: PublicShareRead = {
        canvasId: canvas.id,
        name: canvas.name ?? "未命名",
        content: await publicCanvasContent(canvas.content, shareToken),
        allowComments: share.allow_comments as boolean,
        comments: (
          comments as {
            id: string;
            element_id: string | null;
            x: number | null;
            y: number | null;
            author_name: string;
            body: string;
            resolved: boolean;
            created_at: string;
          }[]
        )
          .slice()
          .sort((a, b) =>
            String(a.created_at).localeCompare(String(b.created_at)),
          )
          .map((row) => ({
            id: row.id,
            elementId: row.element_id,
            x: row.x,
            y: row.y,
            authorName: row.author_name,
            body: row.body,
            resolved: row.resolved,
            createdAt: row.created_at,
          })),
      };

      const cachedShare: CachedShare = {
        expiresAt: Date.now() + READ_CACHE_MS,
        payload,
        rawFiles: rawContent.files ?? {},
      };
      readCache.set(shareToken, cachedShare);
      return cachedShare;
    })().finally(() => {
      inflight.delete(shareToken);
    });

    inflight.set(shareToken, task);
    return task;
  };

  return {
    /** Creates (or returns the existing live) share link for a canvas. */
    async create(
      user: AuthenticatedUser,
      canvasId: string,
    ): Promise<SharePayload> {
      const client = options.createUserClient(
        user.accessToken,
      ) as unknown as AdminClient;
      const { data: canvas } = await client
        .from("canvases")
        .select("id")
        .eq("id", canvasId)
        .maybeSingle();
      if (!canvas)
        throw new ShareError("canvas_not_found", "画布不存在或无权访问。", 404);

      const { data: existing } = await client
        .from("canvas_shares")
        .select("token, canvas_id, allow_comments")
        .eq("canvas_id", canvasId)
        .eq("revoked", false)
        .order("created_at", { ascending: false })
        .limit(1)
        .maybeSingle();
      if (existing) {
        return {
          token: existing.token as string,
          canvasId: existing.canvas_id as string,
          allowComments: existing.allow_comments as boolean,
        };
      }

      const newToken = token();
      const { data, error } = await client
        .from("canvas_shares")
        .insert({
          canvas_id: canvasId,
          token: newToken,
          created_by: user.id,
          allow_comments: true,
        })
        .select("token, canvas_id, allow_comments")
        .single();
      // 并发双击/双标签页时 insert 会撞唯一索引（每画布只允许一条未撤回），
      // 撞了就回读已存在的那条 —— 以前这里只能报 500，分享按钮直接坏掉。
      if (error || !data) {
        const { data: raced } = await client
          .from("canvas_shares")
          .select("token, canvas_id, allow_comments")
          .eq("canvas_id", canvasId)
          .eq("revoked", false)
          .maybeSingle();
        if (raced) {
          return {
            token: raced.token as string,
            canvasId: raced.canvas_id as string,
            allowComments: raced.allow_comments as boolean,
          };
        }
        throw new ShareError("share_create_failed", "创建分享链接失败。", 500);
      }
      return {
        token: data.token as string,
        canvasId: data.canvas_id as string,
        allowComments: data.allow_comments as boolean,
      };
    },

    async revoke(user: AuthenticatedUser, canvasId: string): Promise<void> {
      const client = options.createUserClient(
        user.accessToken,
      ) as unknown as AdminClient;
      const { error } = await client
        .from("canvas_shares")
        .update({ revoked: true })
        .eq("canvas_id", canvasId);
      if (error)
        throw new ShareError("share_revoke_failed", "撤回分享链接失败。", 500);
    },

    /** Public read: token is the credential. */
    async readByToken(shareToken: string): Promise<PublicShareRead> {
      return (await loadShare(shareToken)).payload;
    },

    /**
     * 分享页取单张图。
     *
     * 从缓存的画布内容里解 base64 直接发字节，不做二次编码（C2PA 的 JPEG 重编码要十几秒）。
     * 文件 id 是画布内部随机 id，同一 id 内容不会变，所以可以 immutable 缓存。
     */
    async readFileByToken(
      shareToken: string,
      fileId: string,
    ): Promise<{ mimeType: string; bytes: Buffer } | { redirect: string }> {
      const cached = await loadShare(shareToken);
      const file = cached.rawFiles[fileId];
      if (!file) {
        throw new ShareError("file_not_found", "这张图不在分享内容里。", 404);
      }
      const publicUrl = storagePublicUrl(file);
      if (publicUrl) return { redirect: publicUrl };
      if (!file.dataURL) {
        throw new ShareError("file_not_found", "这张图不在分享内容里。", 404);
      }
      const comma = file.dataURL.indexOf(",");
      const header = comma > 0 ? file.dataURL.slice(0, comma) : "";
      const declared = header.slice(
        header.indexOf(":") + 1,
        header.indexOf(";"),
      );
      const mimeType = file.mimeType ?? (declared || "image/png");
      return {
        mimeType,
        bytes: Buffer.from(
          comma > 0 ? file.dataURL.slice(comma + 1) : file.dataURL,
          "base64",
        ),
      };
    },

    /** Public write, gated by the token and the share's comment flag. */
    async commentByToken(
      shareToken: string,
      input: {
        body: string;
        authorName?: string;
        elementId?: string | null;
        x?: number;
        y?: number;
      },
    ): Promise<PublicComment> {
      const { data: share } = await options.adminClient
        .from("canvas_shares")
        .select("id, canvas_id, allow_comments, revoked")
        .eq("token", shareToken)
        .maybeSingle();
      if (!share || share.revoked) {
        throw new ShareError("share_not_found", "链接已失效或已被撤回。", 404);
      }
      if (!share.allow_comments) {
        throw new ShareError("comments_disabled", "这个链接不接收评论。", 403);
      }
      // 评论写进去之后，缓存的快照里就没有这条 —— 立刻失效，免得作者自己看不到
      readCache.delete(shareToken);

      const body = input.body.trim();
      if (body.length < 1)
        throw new ShareError("empty_comment", "评论不能为空。");
      if (body.length > 1000)
        throw new ShareError("comment_too_long", "评论不要超过 1000 字。");

      const { data, error } = await options.adminClient
        .from("canvas_comments")
        .insert({
          canvas_id: share.canvas_id,
          share_id: share.id,
          element_id: input.elementId ?? null,
          x: input.x ?? null,
          y: input.y ?? null,
          author_name: (input.authorName ?? "访客").slice(0, 40),
          body,
        })
        .select("id, element_id, x, y, author_name, body, resolved, created_at")
        .single();
      if (error || !data)
        throw new ShareError("comment_create_failed", "评论发送失败。", 500);
      return {
        id: data.id as string,
        elementId: data.element_id as string | null,
        x: data.x as number | null,
        y: data.y as number | null,
        authorName: data.author_name as string,
        body: data.body as string,
        resolved: data.resolved as boolean,
        createdAt: data.created_at as string,
      };
    },

    /** Owner-side list (same rows, but without needing the token). */
    /**
     * 所有者自己往画布上留批注。
     *
     * 原来只有访客通过分享链接才能写 canvas_comments，所有者自己想说
     * 「这块配色要再压一压」反而没地方写 —— 只能记在别的笔记软件里，
     * 下次打开画布早忘了指的是哪块。这张表因此一直是 0 行。
     *
     * 定位是可选的：想到什么随手记一条也合法，绑到画布坐标上就是定点批注。
     */
    async createOwnerComment(
      user: AuthenticatedUser,
      canvasId: string,
      input: {
        body: string;
        x?: number | null | undefined;
        y?: number | null | undefined;
        elementId?: string | null | undefined;
      },
    ): Promise<PublicComment> {
      const body = input.body.trim();
      if (body.length === 0) {
        throw new ShareError("comment_empty", "批注内容不能为空。", 400);
      }
      if (body.length > 2000) {
        throw new ShareError("comment_too_long", "批注最多 2000 字。", 400);
      }
      const client = options.createUserClient(
        user.accessToken,
      ) as unknown as AdminClient;
      const { data, error } = await client
        .from("canvas_comments")
        .insert({
          canvas_id: canvasId,
          element_id: input.elementId ?? null,
          x: input.x ?? null,
          y: input.y ?? null,
          // 自用批注不需要访客那套"填个名字"，直接标成本人
          author_name: "我",
          body,
          share_id: null,
        })
        .select("id, element_id, x, y, author_name, body, resolved, created_at")
        .single();
      if (error) {
        throw new ShareError("comment_create_failed", "写入批注失败。", 500);
      }
      const row = data as {
        id: string;
        element_id: string | null;
        x: number | null;
        y: number | null;
        author_name: string;
        body: string;
        resolved: boolean;
        created_at: string;
      };
      return {
        id: row.id,
        elementId: row.element_id,
        x: row.x,
        y: row.y,
        authorName: row.author_name,
        body: row.body,
        resolved: row.resolved,
        createdAt: row.created_at,
      };
    },

    async listComments(
      user: AuthenticatedUser,
      canvasId: string,
    ): Promise<PublicComment[]> {
      const client = options.createUserClient(
        user.accessToken,
      ) as unknown as AdminClient;
      const { data, error } = await client
        .from("canvas_comments")
        .select("id, element_id, x, y, author_name, body, resolved, created_at")
        .eq("canvas_id", canvasId)
        .order("created_at", { ascending: true });
      if (error)
        throw new ShareError("comments_query_failed", "读取评论失败。", 500);
      return (
        (data ?? []) as {
          id: string;
          element_id: string | null;
          x: number | null;
          y: number | null;
          author_name: string;
          body: string;
          resolved: boolean;
          created_at: string;
        }[]
      ).map((row) => ({
        id: row.id,
        elementId: row.element_id,
        x: row.x,
        y: row.y,
        authorName: row.author_name,
        body: row.body,
        resolved: row.resolved,
        createdAt: row.created_at,
      }));
    },

    async resolveComment(
      user: AuthenticatedUser,
      canvasId: string,
      commentId: string,
    ): Promise<void> {
      const client = options.createUserClient(
        user.accessToken,
      ) as unknown as AdminClient;
      const { error } = await client
        .from("canvas_comments")
        .update({ resolved: true })
        .eq("id", commentId)
        .eq("canvas_id", canvasId);
      if (error)
        throw new ShareError("comment_resolve_failed", "标记失败。", 500);
    },

    async updateBrief(
      user: AuthenticatedUser,
      canvasId: string,
      brief: CanvasBriefInput,
    ): Promise<CanvasBrief> {
      const client = options.createUserClient(
        user.accessToken,
      ) as unknown as AdminClient;
      const clean: CanvasBrief = {};
      if (Array.isArray(brief.requiredText)) {
        clean.requiredText = brief.requiredText
          .map((s) => s.trim())
          .filter(Boolean)
          .slice(0, 12);
      }
      if (Array.isArray(brief.brandColors)) {
        clean.brandColors = brief.brandColors
          .map((s) => s.trim().toUpperCase())
          .filter((s) => /^#[0-9A-F]{6}$/.test(s))
          .slice(0, 8);
      }
      if (Array.isArray(brief.forbiddenText)) {
        clean.forbiddenText = brief.forbiddenText
          .map((s) => s.trim())
          .filter(Boolean)
          .slice(0, 12);
      }
      if (typeof brief.targetSize === "string")
        clean.targetSize = brief.targetSize.trim().slice(0, 40);

      const { error } = await client
        .from("canvases")
        .update({ brief: clean })
        .eq("id", canvasId);
      if (error)
        throw new ShareError("brief_update_failed", "保存项目要求失败。", 500);
      return clean;
    },

    /**
     * 把画布当前内容存成一个版本快照。
     *
     * 只存显式发布的内容：画布一行可能 8MB，每次自动保存都快照会把库和分享页一起拖垮；
     * 语义上也更对 —— 甲方看到的是「你发布的版本」，画布上的半成品不该外泄。
     */
    async publishVersion(
      user: AuthenticatedUser,
      canvasId: string,
      label: string,
    ): Promise<CanvasVersionSummary> {
      const client = options.createUserClient(
        user.accessToken,
      ) as unknown as AdminClient;
      const { data: canvas, error: canvasError } = await client
        .from("canvases")
        .select("id, project_id, content")
        .eq("id", canvasId)
        .maybeSingle();
      if (canvasError || !canvas)
        throw new ShareError("canvas_not_found", "画布不存在或无权访问。", 404);

      const { data, error } = await client
        .from("canvas_versions")
        .insert({
          canvas_id: canvasId,
          project_id: canvas.project_id,
          label: label.trim().slice(0, 120),
          content: canvas.content ?? {},
          created_by: user.id,
        })
        .select("id, label, created_at")
        .single();
      if (error || !data) {
        // 表还没建时给一句能照做的提示，不要抛一个 PGRST205 给用户看。
        const code = (error as { code?: string } | null)?.code ?? "";
        if (code === "42P01" || code === "PGRST205")
          throw new ShareError(
            "versions_table_missing",
            "版本表还没建：先执行 supabase/migrations 里的 canvas_versions 迁移。",
            503,
          );
        throw new ShareError("version_publish_failed", "发布版本失败。", 500);
      }
      return {
        id: data.id as string,
        label: data.label as string,
        createdAt: data.created_at as string,
      };
    },

    async listVersions(
      user: AuthenticatedUser,
      canvasId: string,
    ): Promise<CanvasVersionSummary[]> {
      const client = options.createUserClient(
        user.accessToken,
      ) as unknown as AdminClient;
      const { data, error } = await client
        .from("canvas_versions")
        .select("id, label, created_at")
        .eq("canvas_id", canvasId)
        .order("created_at", { ascending: false })
        .limit(30);
      if (error) {
        const code = (error as { code?: string }).code ?? "";
        // 表没建 / 迁移未跑时，列表当成空，而不是让整个分享面板报错。
        if (code === "42P01" || code === "PGRST205") return [];
        throw new ShareError("version_list_failed", "读取版本列表失败。", 500);
      }
      return (
        (data ?? []) as { id: string; label: string; created_at: string }[]
      ).map((row) => ({
        id: row.id,
        label: row.label,
        createdAt: row.created_at,
      }));
    },

    /** 甲方视角：这条链接有哪些历史版本（不需要登录，走管理员客户端） */
    async listVersionsByToken(
      shareToken: string,
    ): Promise<CanvasVersionSummary[]> {
      const { data: share } = await options.adminClient
        .from("canvas_shares")
        .select("canvas_id, revoked")
        .eq("token", shareToken)
        .maybeSingle();
      if (!share || share.revoked)
        throw new ShareError("share_not_found", "链接已失效或已被撤回。", 404);
      const { data, error } = await options.adminClient
        .from("canvas_versions")
        .select("id, label, created_at")
        .eq("canvas_id", share.canvas_id as string)
        .order("created_at", { ascending: false })
        .limit(30);
      if (error) {
        const code = (error as { code?: string }).code ?? "";
        if (code === "42P01" || code === "PGRST205") return [];
        throw new ShareError("version_list_failed", "读取版本列表失败。", 500);
      }
      return (
        (data ?? []) as { id: string; label: string; created_at: string }[]
      ).map((row) => ({
        id: row.id,
        label: row.label,
        createdAt: row.created_at,
      }));
    },

    /**
     * 读某个历史版本的内容给甲方看。
     *
     * 快照里的图片保持原样内嵌（不做 URL 化）：快照引用的文件可能已经从当前画布删掉了，
     * 走 /api/share/:token/file/:id 会 404，历史版本就成了破图。版本页访问频率低，
     * 多传几百 KB 换取「回看就是当年那一眼」是值得的。
     */
    async readVersionByToken(
      shareToken: string,
      versionId: string,
    ): Promise<PublicShareRead & { viewedVersion: CanvasVersionSummary }> {
      const { data: share } = await options.adminClient
        .from("canvas_shares")
        .select("canvas_id, allow_comments, revoked, canvas:canvases(id, name)")
        .eq("token", shareToken)
        .maybeSingle();
      if (!share || share.revoked)
        throw new ShareError("share_not_found", "链接已失效或已被撤回。", 404);

      const embedded = (share as { canvas?: unknown }).canvas;
      const canvas = (Array.isArray(embedded) ? embedded[0] : embedded) as
        | { id: string; name: string | null }
        | null
        | undefined;
      if (!canvas)
        throw new ShareError("canvas_not_found", "画布不存在。", 404);

      const { data: version } = await options.adminClient
        .from("canvas_versions")
        .select("id, label, content, created_at")
        .eq("id", versionId)
        .eq("canvas_id", canvas.id)
        .maybeSingle();
      if (!version)
        throw new ShareError(
          "version_not_found",
          "这个版本不存在，或已被删除。",
          404,
        );

      const { data: commentRows } = await options.adminClient
        .from("canvas_comments")
        .select("id, element_id, x, y, author_name, body, resolved, created_at")
        .eq("canvas_id", canvas.id)
        .order("created_at", { ascending: true });

      return {
        canvasId: canvas.id,
        name: canvas.name ?? "未命名",
        content: version.content,
        allowComments: share.allow_comments as boolean,
        comments: (
          (commentRows ?? []) as {
            id: string;
            element_id: string | null;
            x: number | null;
            y: number | null;
            author_name: string;
            body: string;
            resolved: boolean;
            created_at: string;
          }[]
        ).map((row) => ({
          id: row.id,
          elementId: row.element_id,
          x: row.x,
          y: row.y,
          authorName: row.author_name,
          body: row.body,
          resolved: row.resolved,
          createdAt: row.created_at,
        })),
        viewedVersion: {
          id: version.id as string,
          label: version.label as string,
          createdAt: version.created_at as string,
        },
      };
    },
  };
}

export type ShareService = ReturnType<typeof createShareService>;
