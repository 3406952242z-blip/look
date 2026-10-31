import type {
  AuthenticatedUser,
  UserSupabaseClient,
} from "../../supabase/user.js";

/**
 * Memory: four kinds of things worth not re-explaining every session.
 *
 * background — who they are and what they do
 * aesthetic  — what they like and reject, in their own terms
 * collab     — how they want to be worked with (ask first, show options, no preamble)
 * asset      — things they reuse (logo files, fonts, recurring products)
 *
 * Every row is a sentence the user can read and edit. Nothing is inferred and hidden.
 */

export type MemoryKind = "background" | "aesthetic" | "collab" | "asset";
export type MemoryScope = "global" | "project";

export const MEMORY_KINDS: MemoryKind[] = [
  "background",
  "aesthetic",
  "collab",
  "asset",
];

export const MEMORY_KIND_LABEL: Record<MemoryKind, string> = {
  background: "背景",
  aesthetic: "审美偏好",
  collab: "协作方式",
  asset: "常用素材",
};

export type Memory = {
  id: string;
  userId: string;
  workspaceId: string | null;
  kind: MemoryKind;
  content: string;
  source: "manual" | "conversation" | "project";
  scope: MemoryScope;
  projectId: string | null;
  enabled: boolean;
  createdAt: string;
  updatedAt: string;
};

type Row = {
  id: string;
  user_id: string;
  workspace_id: string | null;
  kind: MemoryKind;
  content: string;
  source: "manual" | "conversation" | "project";
  scope: MemoryScope;
  project_id: string | null;
  enabled: boolean;
  created_at: string;
  updated_at: string;
};

const LIMIT = 200;

export function mapMemoryRow(row: Record<string, unknown>): Memory {
  return mapRow(row as unknown as Row);
}

function mapRow(row: Row): Memory {
  return {
    id: row.id,
    userId: row.user_id,
    workspaceId: row.workspace_id,
    kind: row.kind,
    content: row.content,
    source: row.source,
    scope: row.scope,
    projectId: row.project_id,
    enabled: row.enabled,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export class MemoryError extends Error {
  constructor(
    readonly code: string,
    message: string,
    readonly statusCode = 400,
  ) {
    super(message);
  }
}

const VALID_KINDS = new Set<string>(MEMORY_KINDS);

export function createMemoryService(options: {
  createUserClient: (accessToken: string) => UserSupabaseClient;
}) {
  return {
    async list(user: AuthenticatedUser): Promise<Memory[]> {
      const client = options.createUserClient(user.accessToken) as unknown as {
        from: (table: string) => any;
      };
      const { data, error } = await client
        .from("agent_memories")
        .select("*")
        .order("updated_at", { ascending: false })
        .limit(LIMIT);
      if (error)
        throw new MemoryError("memory_query_failed", "读取记忆失败。", 500);
      return (data as Row[]).map(mapRow);
    },

    async create(
      user: AuthenticatedUser,
      input: {
        kind: string;
        content: string;
        scope?: MemoryScope;
        projectId?: string | null;
        source?: "manual" | "conversation" | "project";
      },
    ): Promise<Memory> {
      if (!VALID_KINDS.has(input.kind)) {
        throw new MemoryError("invalid_kind", "记忆类型无效。");
      }
      const content = input.content.trim();
      if (content.length < 2)
        throw new MemoryError("content_too_short", "记忆内容太短。");
      if (content.length > 600)
        throw new MemoryError("content_too_long", "一条记忆不要超过 600 字。");

      const client = options.createUserClient(user.accessToken) as unknown as {
        from: (table: string) => any;
      };
      const { data, error } = await client
        .from("agent_memories")
        .insert({
          user_id: user.id,
          kind: input.kind,
          content,
          scope: input.scope ?? "global",
          project_id: input.projectId ?? null,
          source: input.source ?? "manual",
        })
        .select("*")
        .single();
      if (error || !data)
        throw new MemoryError("memory_create_failed", "保存记忆失败。", 500);
      return mapRow(data as Row);
    },

    async update(
      user: AuthenticatedUser,
      id: string,
      patch: {
        content?: string | undefined;
        kind?: string | undefined;
        enabled?: boolean | undefined;
      },
    ): Promise<Memory> {
      const client = options.createUserClient(user.accessToken) as unknown as {
        from: (table: string) => any;
      };
      const update: Record<string, unknown> = {
        updated_at: new Date().toISOString(),
      };
      if (patch.content !== undefined) {
        const content = patch.content.trim();
        if (content.length < 2)
          throw new MemoryError("content_too_short", "记忆内容太短。");
        update.content = content;
      }
      if (patch.kind !== undefined) {
        if (!VALID_KINDS.has(patch.kind))
          throw new MemoryError("invalid_kind", "记忆类型无效。");
        update.kind = patch.kind;
      }
      if (patch.enabled !== undefined) update.enabled = patch.enabled;

      const { data, error } = await client
        .from("agent_memories")
        .update(update)
        .eq("id", id)
        .select("*")
        .single();
      if (error || !data)
        throw new MemoryError("memory_update_failed", "更新记忆失败。", 500);
      return mapRow(data as Row);
    },

    async remove(user: AuthenticatedUser, id: string): Promise<void> {
      const client = options.createUserClient(user.accessToken) as unknown as {
        from: (table: string) => any;
      };
      const { error } = await client
        .from("agent_memories")
        .delete()
        .eq("id", id);
      if (error)
        throw new MemoryError("memory_delete_failed", "删除记忆失败。", 500);
    },
  };
}

export type MemoryService = ReturnType<typeof createMemoryService>;

/**
 * The block injected into the system prompt. Only enabled rows, project memories only
 * when they belong to the project in hand.
 */
export function renderMemories(
  entries: Memory[],
  projectId?: string | null,
): string {
  const relevant = entries.filter(
    (entry) =>
      entry.enabled &&
      (entry.scope === "global" ||
        (projectId != null && entry.projectId === projectId)),
  );
  if (relevant.length === 0) return "";

  const grouped = MEMORY_KINDS.map((kind) => ({
    kind,
    items: relevant.filter((entry) => entry.kind === kind),
  })).filter((group) => group.items.length > 0);

  const lines = grouped.map(
    (group) =>
      `### ${MEMORY_KIND_LABEL[group.kind]}\n${group.items.map((item) => `- ${item.content}`).join("\n")}`,
  );

  return `## 你记得关于这位用户的事

这些是用户确认过的信息，直接用，不要再问一遍。如果与实际不符，指出来并请用户更正。

${lines.join("\n\n")}`;
}
