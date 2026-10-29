import type { UserSupabaseClient } from "../../supabase/user.js";

/**
 * Per-user personal-workspace resolver with a short TTL cache.
 *
 * Every list endpoint needs to know which workspace to read from, and it was
 * fetching that with its own Supabase round trip (~500-900ms from here to
 * ap-southeast-1). A page load fans out into several such endpoints, so the same
 * lookup was paid four or five times for one screen. The workspace a user owns
 * changes only on signup, so 60s is safe; a rename shows up within a minute.
 *
 * Key on the authenticated user id (never the token, which rotates on refresh).
 */
export type PersonalWorkspace = {
  id: string;
  name: string;
  ownerUserId: string;
  type: "personal" | "team";
};

const TTL_MS = 60_000;
const MAX_ENTRIES = 500;
const cache = new Map<
  string,
  { workspace: PersonalWorkspace; expiresAt: number }
>();

export function primePersonalWorkspace(
  userId: string,
  workspace: PersonalWorkspace,
) {
  cache.set(userId, { workspace, expiresAt: Date.now() + TTL_MS });
}

export function forgetPersonalWorkspace(userId: string) {
  cache.delete(userId);
}

export async function resolvePersonalWorkspaceCached(
  client: UserSupabaseClient,
  userId: string,
): Promise<PersonalWorkspace | null> {
  const hit = cache.get(userId);
  if (hit && Date.now() < hit.expiresAt) return hit.workspace;

  const { data, error } = await client
    .from("workspaces")
    .select("id, name, type, owner_user_id")
    .eq("owner_user_id", userId)
    .eq("type", "personal")
    .order("created_at", { ascending: true })
    .limit(1)
    .maybeSingle();

  if (error || !data) return null;

  const workspace: PersonalWorkspace = {
    id: data.id,
    name: data.name,
    ownerUserId: data.owner_user_id,
    type: data.type === "team" ? "team" : "personal",
  };

  if (cache.size >= MAX_ENTRIES) {
    const now = Date.now();
    for (const [key, entry] of cache)
      if (now >= entry.expiresAt) cache.delete(key);
    if (cache.size >= MAX_ENTRIES) {
      const oldest = cache.keys().next().value;
      if (oldest !== undefined) cache.delete(oldest);
    }
  }
  cache.set(userId, { workspace, expiresAt: Date.now() + TTL_MS });
  return workspace;
}
