/**
 * Private per-workspace storage.
 *
 * `project-assets`, `canvases` and `deliverables` are public buckets: whoever
 * holds an object URL can read it. User-generated work therefore lives in
 * `workspace-assets` (private, path = "<workspace_id>/<file>", membership
 * enforced by storage RLS) and is handed out as a signed URL.
 *
 * Phased rollout: only new generated images/videos plus the agent's persisted
 * images go here. Rows that already hold a public URL keep working untouched.
 */
export const WORKSPACE_ASSETS_BUCKET = "workspace-assets";

/**
 * One year. Signed URLs are persisted in message/canvas content, so a short TTL
 * would silently break old conversations. The long expiry trades revocation
 * granularity for stability; rotate by re-signing from `object_path`.
 */
export const WORKSPACE_ASSET_URL_TTL_SECONDS = 60 * 60 * 24 * 365;

type SigningClient = {
  storage: {
    from(bucket: string): {
      createSignedUrl(
        path: string,
        expiresIn: number,
      ): Promise<{
        data: { signedUrl: string } | null;
        error: { message: string } | null;
      }>;
    };
  };
};

export async function signedWorkspaceAssetUrl(
  client: SigningClient,
  objectPath: string,
  ttlSeconds: number = WORKSPACE_ASSET_URL_TTL_SECONDS,
): Promise<string> {
  const { data, error } = await client.storage
    .from(WORKSPACE_ASSETS_BUCKET)
    .createSignedUrl(objectPath, ttlSeconds);

  if (error || !data?.signedUrl) {
    throw new Error(
      `Failed to sign workspace asset ${objectPath}: ${error?.message ?? "no signed url"}`,
    );
  }

  return data.signedUrl;
}
