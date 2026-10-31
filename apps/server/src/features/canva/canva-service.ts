import type { SupabaseClient } from "@supabase/supabase-js";

import {
  type CanvaDesign,
  CanvaError,
  type CanvaToken,
  exportDesign,
  importDesign,
  listDesigns,
  refreshToken,
} from "./canva-client.js";
import { canvaPptxToPsd } from "./pptx-psd.js";

/**
 * 连接器服务层：令牌读出来、必要时刷新、然后调 API。
 *
 * 令牌表只允许服务端读（列级权限在迁移里 revoke 过），所以这里必须用 admin client，
 * 不能用用户自己的 client —— 用用户的 client 读出来是空行，会表现为"明明连了却说没连"。
 */

export type CanvaConnection = {
  accessToken: string;
  refreshToken?: string | null;
  expiresAt?: string | null;
  scope?: string | null;
};

export function createCanvaService(options: {
  getAdminClient: () => SupabaseClient;
  fetcher?: typeof fetch;
}) {
  const fetcher = options.fetcher ?? fetch;

  async function readRow(userId: string): Promise<CanvaConnection | null> {
    const { data, error } = await options
      .getAdminClient()
      .from("canva_connections")
      .select("access_token, refresh_token, expires_at, scope")
      .eq("user_id", userId)
      .maybeSingle();
    if (error || !data) return null;
    return {
      accessToken: data.access_token as string,
      refreshToken: (data.refresh_token as string) ?? null,
      expiresAt: (data.expires_at as string) ?? null,
      scope: (data.scope as string) ?? null,
    };
  }

  async function saveRow(
    userId: string,
    token: CanvaToken,
    scope?: string | null,
  ): Promise<void> {
    const { error } = await options
      .getAdminClient()
      .from("canva_connections")
      .upsert(
        {
          user_id: userId,
          access_token: token.accessToken,
          refresh_token: token.refreshToken ?? null,
          expires_at: token.expiresAt ?? null,
          ...(scope ? { scope } : {}),
          updated_at: new Date().toISOString(),
        },
        { onConflict: "user_id" },
      );
    if (error)
      throw new CanvaError(
        `save connection failed: ${error.message}`,
        "api_error",
      );
  }

  /** 拿一个可用令牌：过期前 2 分钟就刷新，避免踩在边界上 */
  async function usableToken(userId: string): Promise<string> {
    const row = await readRow(userId);
    if (!row) throw new CanvaError("canva not connected", "not_connected");
    const expiredSoon =
      row.expiresAt !== null && row.expiresAt !== undefined
        ? new Date(row.expiresAt).getTime() - Date.now() < 120_000
        : false;
    if (!expiredSoon) return row.accessToken;
    if (!row.refreshToken)
      throw new CanvaError("canva token expired", "token_expired");
    const refreshed = await refreshToken(row.refreshToken, fetcher);
    await saveRow(userId, refreshed, row.scope);
    return refreshed.accessToken;
  }

  return {
    status: async (userId: string) => {
      const row = await readRow(userId);
      return {
        connected: Boolean(row),
        expiresAt: row?.expiresAt ?? null,
        scope: row?.scope ?? null,
      };
    },
    connect: async (
      userId: string,
      token: CanvaToken,
      scope?: string | null,
    ) => {
      await saveRow(userId, token, scope);
      return { connected: true };
    },
    disconnect: async (userId: string) => {
      await options
        .getAdminClient()
        .from("canva_connections")
        .delete()
        .eq("user_id", userId);
      return { connected: false };
    },
    designs: async (userId: string, query?: string): Promise<CanvaDesign[]> => {
      const token = await usableToken(userId);
      return listDesigns(token, { ...(query ? { query } : {}) }, fetcher);
    },
    /** 可画设计 → 分层 PSD（走 PPTX 导出，文字仍是文字） */
    layerDesign: async (userId: string, designId: string) => {
      const token = await usableToken(userId);
      const { bytes } = await exportDesign(
        token,
        designId,
        { format: "pptx" },
        fetcher,
      );
      const psd = await canvaPptxToPsd(bytes, { compress: true });
      return psd;
    },
    /** 分层 PSD → 可画可编辑设计（客户不装 PS 也能改） */
    pushPsd: async (
      userId: string,
      input: { bytes: Buffer; title: string },
    ) => {
      const token = await usableToken(userId);
      return importDesign(
        token,
        {
          bytes: input.bytes,
          mimeType: "image/vnd.adobe.photoshop",
          title: input.title,
        },
        {},
        fetcher,
      );
    },
  };
}

export type CanvaService = ReturnType<typeof createCanvaService>;
