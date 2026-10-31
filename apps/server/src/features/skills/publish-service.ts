import type { UserSupabaseClient } from "../../supabase/user.js";

/**
 * 本站技能市场：把工作区里自己写的技能发布出去，让别的工作区能装。
 *
 * 与既有 marketplace（skills.sh / npm）的区别：那边装的是外部开源包，这边是"我们自己人做的"。
 * 两者都走 workspace_skills 落地，所以装完之后 agent 看到的是同一套东西 —— 用户不需要知道区别。
 */

export type PublishedSkill = {
  id: string;
  name: string;
  slug: string;
  description: string;
  category: string;
  author: string;
  version: string;
  installCount: number;
  publishedAt: string | null;
  installed: boolean;
  ownedByMe: boolean;
};

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const table = (client: UserSupabaseClient, name: string) =>
  (client as any).from(name);

export class PublishError extends Error {
  constructor(
    readonly code:
      | "skill_not_found"
      | "not_owner"
      | "cannot_install_own"
      | "publish_failed",
    message: string,
    readonly status = 400,
  ) {
    super(message);
  }
}

export async function listPublished(
  client: UserSupabaseClient,
  workspaceId: string,
  userId: string,
  options: { q?: string; limit?: number } = {},
): Promise<PublishedSkill[]> {
  const limit = Math.min(60, Math.max(1, options.limit ?? 30));
  let query = table(client, "skills")
    .select(
      "id,name,slug,description,category,author,version,install_count,published_at,created_by",
    )
    .eq("is_public", true)
    .order("install_count", { ascending: false })
    .order("published_at", { ascending: false })
    .limit(limit);

  const q = (options.q ?? "").trim();
  if (q.length > 0) {
    // 名字或描述命中即可 —— 技能市场里大家通常记得"能干什么"，不记得 slug
    query = query.or(`name.ilike.%${q}%,description.ilike.%${q}%`);
  }

  const { data, error } = await query;
  if (error) throw new PublishError("publish_failed", error.message, 502);

  const rows = (data ?? []) as Record<string, unknown>[];

  // 一次查完当前工作区的安装状态，避免 N+1
  const { data: installedRows } = await table(client, "workspace_skills")
    .select("skill_id")
    .eq("workspace_id", workspaceId)
    .in(
      "skill_id",
      rows
        .map((row) => row.id as string)
        .concat(["00000000-0000-0000-0000-000000000000"]),
    );
  const installed = new Set(
    ((installedRows ?? []) as { skill_id: string }[]).map(
      (row) => row.skill_id,
    ),
  );

  return rows.map((row) => ({
    id: row.id as string,
    name: row.name as string,
    slug: row.slug as string,
    description: (row.description as string) ?? "",
    category: (row.category as string) ?? "custom",
    author: (row.author as string) ?? "system",
    version: (row.version as string) ?? "1.0",
    installCount: Number(row.install_count ?? 0),
    publishedAt: (row.published_at as string) ?? null,
    installed: installed.has(row.id as string),
    ownedByMe: row.created_by === userId,
  }));
}

export async function publishSkill(
  client: UserSupabaseClient,
  skillId: string,
  userId: string,
): Promise<void> {
  const { data, error } = await table(client, "skills")
    .select("id,created_by,is_public")
    .eq("id", skillId)
    .maybeSingle();
  if (error) throw new PublishError("publish_failed", error.message, 502);
  if (!data) throw new PublishError("skill_not_found", "技能不存在。", 404);
  if ((data as { created_by: string | null }).created_by !== userId) {
    throw new PublishError("not_owner", "只有技能的创建者可以发布。", 403);
  }

  const { error: updateError } = await table(client, "skills")
    // 不改 source：现有 RLS 对写入后的 source 有约束，发布只是可见性变化，
    // 不该顺带把"谁的技能"改写掉。
    .update({ is_public: true, published_at: new Date().toISOString() })
    .eq("id", skillId);
  if (updateError)
    throw new PublishError("publish_failed", updateError.message, 502);
}

export async function unpublishSkill(
  client: UserSupabaseClient,
  skillId: string,
  userId: string,
): Promise<void> {
  const { data, error } = await table(client, "skills")
    .select("id,created_by")
    .eq("id", skillId)
    .maybeSingle();
  if (error) throw new PublishError("publish_failed", error.message, 502);
  if (!data) throw new PublishError("skill_not_found", "技能不存在。", 404);
  if ((data as { created_by: string | null }).created_by !== userId) {
    throw new PublishError("not_owner", "只有技能的创建者可以下架。", 403);
  }
  const { error: updateError } = await table(client, "skills")
    .update({ is_public: false, published_at: null })
    .eq("id", skillId);
  if (updateError)
    throw new PublishError("publish_failed", updateError.message, 502);
}

/**
 * 安装已发布的技能。
 *
 * 故意不允许装自己发布的：那会让 install_count 变成一个可以自己刷的数字，
 * 而它是市场排序的唯一依据。
 */
export async function installPublished(
  client: UserSupabaseClient,
  workspaceId: string,
  userId: string,
  skillId: string,
): Promise<{ installed: boolean; installCount: number }> {
  const { data, error } = await table(client, "skills")
    .select("id,created_by,is_public,install_count")
    .eq("id", skillId)
    .maybeSingle();
  if (error) throw new PublishError("publish_failed", error.message, 502);
  if (!data) throw new PublishError("skill_not_found", "技能不存在。", 404);
  const skill = data as {
    created_by: string | null;
    is_public: boolean;
    install_count: number;
  };
  if (!skill.is_public)
    throw new PublishError("skill_not_found", "这个技能没有公开发布。", 404);
  if (skill.created_by === userId) {
    throw new PublishError(
      "cannot_install_own",
      "这是你自己发布的技能，已经在你的技能列表里了。",
      400,
    );
  }

  const { error: upsertError } = await table(client, "workspace_skills").upsert(
    {
      workspace_id: workspaceId,
      skill_id: skillId,
      enabled: true,
      installed_by: userId,
    },
    { onConflict: "workspace_id,skill_id" },
  );
  if (upsertError)
    throw new PublishError("publish_failed", upsertError.message, 502);

  // 类型化的 rpc 清单没有包含这个新函数（生成代码在别处维护），这里显式放宽
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const { error: countError } = await (client as any).rpc(
    "increment_skill_install_count",
    {
      p_skill_id: skillId,
    },
  );
  if (countError) {
    // 计数失败不影响安装本身，但不能当作成功记账
    console.warn("[skills] install_count 自增失败:", countError.message);
  }
  return {
    installed: true,
    installCount: Number(skill.install_count ?? 0) + 1,
  };
}
