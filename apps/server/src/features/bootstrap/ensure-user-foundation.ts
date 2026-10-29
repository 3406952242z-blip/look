import {
  type Json,
  type ViewerResponse,
  viewerResponseSchema,
} from "@loomic/shared";

import type { AdminSupabaseClient } from "../../supabase/admin.js";
import type { AuthenticatedUser } from "../../supabase/user.js";

const BOOTSTRAP_FAILED_MESSAGE = "Unable to prepare viewer workspace.";

export type ViewerService = {
  ensureViewer(user: AuthenticatedUser): Promise<ViewerResponse>;
};

export class BootstrapError extends Error {
  readonly code = "bootstrap_failed";
  readonly statusCode = 500;

  constructor() {
    super(BOOTSTRAP_FAILED_MESSAGE);
  }
}

export function createViewerService(options: {
  getAdminClient: () => AdminSupabaseClient;
}): ViewerService {
  // ensureViewer costs three sequential Supabase round trips (bootstrap RPC →
  // personal workspace → profile/membership). Every authenticated endpoint
  // calls it, and a round trip to the hosted project is ~450ms from here, so
  // without a cache the same 1.3s is paid on every single request. The viewer
  // row changes only on signup / profile edits, so a short TTL is safe and
  // keeps a rename visible within a minute.
  const CACHE_TTL_MS = 60_000;
  const CACHE_MAX = 500;
  const cache = new Map<
    string,
    { viewer: ViewerResponse; expiresAt: number }
  >();

  async function loadViewer(user: AuthenticatedUser): Promise<ViewerResponse> {
    const admin = options.getAdminClient();

    // Single round trip: bootstrap + workspace + profile + membership
    // (public.bootstrap_and_load_viewer). Cold ensureViewer used to cost four
    // cross-border trips (~3s) before any product data was read.
    const { data: snapshot, error: snapshotError } = await admin.rpc(
      "bootstrap_and_load_viewer",
      {
        p_user_id: user.id,
        p_email: user.email,
        p_user_meta: user.userMetadata as Json,
      },
    );

    if (!snapshotError && snapshot) {
      const parsed = snapshot as {
        workspace?: ViewerResponse["workspace"] | null;
        profile?: ViewerResponse["profile"] | null;
        membership?: ViewerResponse["membership"] | null;
      };

      if (parsed.workspace && parsed.profile && parsed.membership) {
        return viewerResponseSchema.parse({
          membership: parsed.membership,
          profile: parsed.profile,
          workspace: parsed.workspace,
        });
      }
    }

    // Fallback: the individual queries, for a database that predates the RPC.
    const [workspace, profile] = await Promise.all([
      loadPersonalWorkspace(admin, user.id),
      loadProfile(admin, user.id),
    ]);

    if (!workspace) {
      throw new BootstrapError();
    }

    const membership = await loadMembership(admin, workspace.id, user.id);

    if (!profile || !membership) {
      throw new BootstrapError();
    }

    return viewerResponseSchema.parse({
      membership,
      profile,
      workspace,
    });
  }

  return {
    async ensureViewer(user) {
      const cached = cache.get(user.id);
      if (cached && Date.now() < cached.expiresAt) {
        return cached.viewer;
      }

      const viewer = await loadViewer(user);

      if (cache.size >= CACHE_MAX) {
        const now = Date.now();
        for (const [key, entry] of cache) {
          if (now >= entry.expiresAt) cache.delete(key);
        }
        // Still full: drop the oldest insertion (Map keeps insertion order).
        if (cache.size >= CACHE_MAX) {
          const oldest = cache.keys().next().value;
          if (oldest !== undefined) cache.delete(oldest);
        }
      }

      cache.set(user.id, { viewer, expiresAt: Date.now() + CACHE_TTL_MS });
      return viewer;
    },
  };
}

async function loadPersonalWorkspace(
  admin: AdminSupabaseClient,
  userId: string,
) {
  const { data, error } = await admin
    .from("workspaces")
    .select("id, name, type, owner_user_id")
    .eq("owner_user_id", userId)
    .eq("type", "personal")
    .order("created_at", { ascending: true })
    .limit(1)
    .maybeSingle();

  if (error || !data) {
    return null;
  }

  return {
    id: data.id,
    name: data.name,
    ownerUserId: data.owner_user_id,
    type: data.type,
  } as const;
}

async function loadProfile(admin: AdminSupabaseClient, userId: string) {
  const { data, error } = await admin
    .from("profiles")
    .select("id, email, display_name, avatar_url")
    .eq("id", userId)
    .single();

  if (error || !data) {
    return null;
  }

  return {
    avatarUrl: data.avatar_url ?? null,
    displayName: data.display_name ?? "Personal",
    email: data.email ?? "",
    id: data.id,
  } as const;
}

async function loadMembership(
  admin: AdminSupabaseClient,
  workspaceId: string,
  userId: string,
) {
  const { data, error } = await admin
    .from("workspace_members")
    .select("workspace_id, user_id, role")
    .eq("workspace_id", workspaceId)
    .eq("user_id", userId)
    .single();

  if (error || !data) {
    return null;
  }

  return {
    role: data.role,
    userId: data.user_id,
    workspaceId: data.workspace_id,
  } as const;
}
