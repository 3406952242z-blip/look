import type { Json } from "@loomic/shared";

import type {
  AuthenticatedUser,
  UserSupabaseClient,
} from "../../supabase/user.js";

export type AssetSource = "upload" | "generated" | "tool" | "brand";
export type AssetLibraryRecord = {
  id: string;
  name: string;
  source: AssetSource;
  bucket: string;
  objectPath: string;
  mimeType: string | null;
  byteSize: number | null;
  width: number | null;
  height: number | null;
  tags: string[];
  metadata: Json;
  projectId: string | null;
  createdAt: string;
  updatedAt: string;
  url?: string;
};

export type AssetListFilters = {
  query?: string;
  tag?: string;
  source?: AssetSource;
};

export type AssetLibraryService = {
  list(
    user: AuthenticatedUser,
    filters?: AssetListFilters,
  ): Promise<AssetLibraryRecord[]>;
  get(user: AuthenticatedUser, assetId: string): Promise<AssetLibraryRecord>;
  updateTags(
    user: AuthenticatedUser,
    assetId: string,
    tags: string[],
  ): Promise<AssetLibraryRecord>;
  delete(user: AuthenticatedUser, assetId: string): Promise<void>;
  createFromBuffer(
    user: AuthenticatedUser,
    input: {
      workspaceId: string;
      projectId?: string;
      name: string;
      source: AssetSource;
      mimeType: string;
      buffer: Buffer;
      tags?: string[];
      width?: number;
      height?: number;
      metadata?: Json;
    },
  ): Promise<AssetLibraryRecord>;
};

export class AssetLibraryServiceError extends Error {
  constructor(
    readonly code: "asset_not_found" | "asset_operation_failed",
    message: string,
    readonly statusCode: number,
  ) {
    super(message);
  }
}

const BUCKET = "project-assets";
const SIGNED_URL_SECONDS = 60 * 60;

export function createAssetLibraryService(options: {
  createUserClient: (accessToken: string) => UserSupabaseClient;
}): AssetLibraryService {
  const select =
    "id, name, source, bucket, object_path, mime_type, byte_size, width, height, tags, metadata, project_id, created_at, updated_at";

  async function withUrl(
    client: UserSupabaseClient,
    row: any,
  ): Promise<AssetLibraryRecord> {
    const { data, error } = await client.storage
      .from(row.bucket)
      .createSignedUrl(row.object_path, SIGNED_URL_SECONDS);
    if (error || !data?.signedUrl) {
      throw new AssetLibraryServiceError(
        "asset_operation_failed",
        "Unable to sign asset URL.",
        500,
      );
    }
    return mapRow(row, data.signedUrl);
  }

  return {
    async list(user, filters = {}) {
      const client = options.createUserClient(user.accessToken);
      let query = client
        .from("asset_objects")
        .select(select)
        .order("created_at", { ascending: false });
      if (filters.source && filters.source !== "brand")
        query = query.eq("source", filters.source);
      if (filters.tag) query = query.contains("tags", [filters.tag]);
      if (filters.query) {
        const escaped = filters.query.replace(/[,()]/g, " ");
        query = query.or(
          `name.ilike.%${escaped}%,mime_type.ilike.%${escaped}%`,
        );
      }
      const { data, error } =
        filters.source === "brand" ? { data: [], error: null } : await query;
      if (error)
        throw new AssetLibraryServiceError(
          "asset_operation_failed",
          error.message,
          500,
        );
      const regularAssets = await Promise.all(
        (data ?? []).map((row) => withUrl(client, row)),
      );

      // Brand images live in their dedicated private bucket/table. They are
      // projected into the global library without copying bytes or data URLs.
      if (filters.source && filters.source !== "brand") return regularAssets;
      const { data: kits, error: kitError } = await client
        .from("brand_kits")
        .select("id")
        .eq("user_id", user.id);
      if (kitError || !kits?.length) return regularAssets;
      const { data: brandRows, error: brandError } = await client
        .from("brand_kit_assets")
        .select(
          "id, kit_id, display_name, asset_type, file_url, metadata, created_at, updated_at",
        )
        .in(
          "kit_id",
          kits.map((kit) => kit.id),
        )
        .in("asset_type", ["logo", "image"])
        .not("file_url", "is", null);
      if (brandError)
        throw new AssetLibraryServiceError(
          "asset_operation_failed",
          brandError.message,
          500,
        );
      const visibleBrandRows = (brandRows ?? []).filter(
        (row) =>
          !filters.query ||
          row.display_name.toLowerCase().includes(filters.query.toLowerCase()),
      );
      const signed = await Promise.all(
        visibleBrandRows.map(async (row) => {
          const path = row.file_url as string;
          const { data: signedData } = await client.storage
            .from("brand-kit-assets")
            .createSignedUrl(path, SIGNED_URL_SECONDS);
          return {
            id: `brand:${row.id}`,
            name: row.display_name,
            source: "brand" as const,
            bucket: "brand-kit-assets",
            objectPath: path,
            mimeType: null,
            byteSize: null,
            width: null,
            height: null,
            tags: ["brand", row.asset_type],
            metadata: row.metadata ?? {},
            projectId: null,
            createdAt: row.created_at,
            updatedAt: row.updated_at,
            ...(signedData?.signedUrl ? { url: signedData.signedUrl } : {}),
          } satisfies AssetLibraryRecord;
        }),
      );
      return [...regularAssets, ...signed];
    },

    async get(user, assetId) {
      const client = options.createUserClient(user.accessToken);
      if (assetId.startsWith("brand:")) {
        const brandId = assetId.slice("brand:".length);
        const { data: row, error } = await client
          .from("brand_kit_assets")
          .select(
            "id, display_name, asset_type, file_url, metadata, created_at, updated_at, brand_kits!inner(user_id)",
          )
          .eq("id", brandId)
          .eq("brand_kits.user_id", user.id)
          .maybeSingle();
        if (error || !row?.file_url)
          throw new AssetLibraryServiceError(
            "asset_not_found",
            "Brand asset not found.",
            404,
          );
        const { data: signedData, error: signError } = await client.storage
          .from("brand-kit-assets")
          .createSignedUrl(row.file_url, SIGNED_URL_SECONDS);
        if (signError || !signedData?.signedUrl)
          throw new AssetLibraryServiceError(
            "asset_operation_failed",
            "Unable to sign brand asset URL.",
            500,
          );
        return {
          id: assetId,
          name: row.display_name,
          source: "brand",
          bucket: "brand-kit-assets",
          objectPath: row.file_url,
          mimeType: null,
          byteSize: null,
          width: null,
          height: null,
          tags: ["brand", row.asset_type],
          metadata: row.metadata ?? {},
          projectId: null,
          createdAt: row.created_at,
          updatedAt: row.updated_at,
          url: signedData.signedUrl,
        };
      }
      const { data, error } = await client
        .from("asset_objects")
        .select(select)
        .eq("id", assetId)
        .maybeSingle();
      if (error || !data)
        throw new AssetLibraryServiceError(
          "asset_not_found",
          "Asset not found.",
          404,
        );
      return withUrl(client, data);
    },

    async updateTags(user, assetId, tags) {
      const client = options.createUserClient(user.accessToken);
      const normalized = [
        ...new Set(tags.map((tag) => tag.trim().toLowerCase()).filter(Boolean)),
      ].slice(0, 30);
      const { data, error } = await client
        .from("asset_objects")
        .update({ tags: normalized })
        .eq("id", assetId)
        .select(select)
        .single();
      if (error || !data)
        throw new AssetLibraryServiceError(
          "asset_not_found",
          "Asset not found.",
          404,
        );
      return withUrl(client, data);
    },

    async delete(user, assetId) {
      const client = options.createUserClient(user.accessToken);
      const { data, error } = await client
        .from("asset_objects")
        .select("bucket, object_path")
        .eq("id", assetId)
        .maybeSingle();
      if (error || !data)
        throw new AssetLibraryServiceError(
          "asset_not_found",
          "Asset not found.",
          404,
        );
      const { error: storageError } = await client.storage
        .from(data.bucket)
        .remove([data.object_path]);
      if (storageError)
        throw new AssetLibraryServiceError(
          "asset_operation_failed",
          storageError.message,
          500,
        );
      const { error: deleteError } = await client
        .from("asset_objects")
        .delete()
        .eq("id", assetId);
      if (deleteError)
        throw new AssetLibraryServiceError(
          "asset_operation_failed",
          deleteError.message,
          500,
        );
    },

    async createFromBuffer(user, input) {
      const client = options.createUserClient(user.accessToken);
      const objectPath = `${input.workspaceId}/library/${Date.now()}-${safeName(input.name)}`;
      const { error: uploadError } = await client.storage
        .from(BUCKET)
        .upload(objectPath, input.buffer, {
          contentType: input.mimeType,
          upsert: false,
        });
      if (uploadError)
        throw new AssetLibraryServiceError(
          "asset_operation_failed",
          uploadError.message,
          500,
        );
      const { data, error } = await client
        .from("asset_objects")
        .insert({
          workspace_id: input.workspaceId,
          bucket: BUCKET,
          object_path: objectPath,
          mime_type: input.mimeType,
          byte_size: input.buffer.byteLength,
          created_by: user.id,
          name: input.name,
          source: input.source,
          tags: input.tags ?? [],
          ...(input.projectId ? { project_id: input.projectId } : {}),
          ...(input.width !== undefined ? { width: input.width } : {}),
          ...(input.height !== undefined ? { height: input.height } : {}),
          metadata: input.metadata ?? {},
        })
        .select(select)
        .single();
      if (error || !data) {
        await client.storage.from(BUCKET).remove([objectPath]);
        throw new AssetLibraryServiceError(
          "asset_operation_failed",
          error?.message ?? "Failed to save asset.",
          500,
        );
      }
      return withUrl(client, data);
    },
  };
}

function mapRow(row: any, url?: string): AssetLibraryRecord {
  return {
    id: row.id,
    name: row.name,
    source: row.source as AssetSource,
    bucket: row.bucket,
    objectPath: row.object_path,
    mimeType: row.mime_type,
    byteSize: row.byte_size,
    width: row.width,
    height: row.height,
    tags: row.tags ?? [],
    metadata: row.metadata ?? {},
    projectId: row.project_id,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    ...(url ? { url } : {}),
  };
}

function safeName(name: string): string {
  return name.replace(/[^a-zA-Z0-9._-]/g, "_").slice(0, 120) || "asset.png";
}
