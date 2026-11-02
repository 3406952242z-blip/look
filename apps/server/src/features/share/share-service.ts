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

async function publicCanvasContent(raw: unknown): Promise<unknown> {
  if (!raw || typeof raw !== "object") return raw;
  const content = raw as {
    elements?: { fileId?: string | null }[];
    files?: Record<string, Record<string, unknown>>;
    [key: string]: unknown;
  };
  const elements = content.elements ?? [];
  const used = new Set(
    elements
      .map((element) => element.fileId)
      .filter((id): id is string => typeof id === "string"),
  );
  const files = Object.fromEntries(
    Object.entries(content.files ?? {}).filter(([id]) => used.has(id)),
  );
  // Do not recompress here. Some generated JPEGs carry C2PA metadata and sharp takes
  // 10–15s each to decode them. Removing orphan files cuts this canvas from 4.9 MB to
  // ~1.8 MB with no CPU spike, which is faster end-to-end than making a tiny preview.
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
  const readCache = new Map<string, { expiresAt: number; value: PublicShareRead }>();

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
    async readByToken(shareToken: string): Promise<{
      canvasId: string;
      name: string;
      content: unknown;
      allowComments: boolean;
      comments: PublicComment[];
    }> {
      const hit = readCache.get(shareToken);
      if (hit && hit.expiresAt > Date.now()) return hit.value;

      const { data: share } = await options.adminClient
        .from("canvas_shares")
        .select("id, canvas_id, allow_comments, revoked")
        .eq("token", shareToken)
        .maybeSingle();
      if (!share || share.revoked) {
        throw new ShareError("share_not_found", "链接已失效或已被撤回。", 404);
      }

      // Canvas and comments are independent after the token is resolved. Supabase is a
      // remote hop (~6s here); serial queries made the public page take ~20s and miss the
      // Next rewrite timeout. Parallelizing the second stage removes one whole hop.
      const [{ data: canvas }, { data: comments }] = await Promise.all([
        options.adminClient
          .from("canvases")
          .select("id, name, content, brief")
          .eq("id", share.canvas_id)
          .maybeSingle(),
        options.adminClient
          .from("canvas_comments")
          .select(
            "id, element_id, x, y, author_name, body, resolved, created_at",
          )
          .eq("canvas_id", share.canvas_id)
          .order("created_at", { ascending: true }),
      ]);
      if (!canvas)
        throw new ShareError("canvas_not_found", "画布不存在。", 404);

      const value: PublicShareRead = {
        canvasId: canvas.id as string,
        name: (canvas.name as string) ?? "未命名",
        content: await publicCanvasContent(canvas.content),
        allowComments: share.allow_comments as boolean,
        comments: (
          (comments ?? []) as {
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
      };
      readCache.set(shareToken, {
        expiresAt: Date.now() + READ_CACHE_MS,
        value,
      });
      return value;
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
  };
}

export type ShareService = ReturnType<typeof createShareService>;
