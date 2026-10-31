import { getServerBaseUrl } from "./env";

export type AssetLibraryItem = {
  id: string;
  name: string;
  source: "upload" | "generated" | "tool" | "brand";
  bucket: string;
  objectPath: string;
  mimeType: string | null;
  byteSize: number | null;
  width: number | null;
  height: number | null;
  tags: string[];
  metadata: Record<string, unknown>;
  projectId: string | null;
  createdAt: string;
  updatedAt: string;
  url?: string;
};

function auth(token: string, json = false): Record<string, string> {
  return {
    Authorization: `Bearer ${token}`,
    ...(json ? { "Content-Type": "application/json" } : {}),
  };
}

async function read<T>(response: Response): Promise<T> {
  if (!response.ok) {
    const body = await response.json().catch(() => null);
    throw new Error(
      body?.error?.message ?? `Asset request failed (${response.status})`,
    );
  }
  return response.status === 204
    ? (undefined as T)
    : ((await response.json()) as T);
}

export async function listAssets(
  token: string,
  query = "",
): Promise<AssetLibraryItem[]> {
  const params = query ? `?q=${encodeURIComponent(query)}` : "";
  const response = await fetch(`${getServerBaseUrl()}/api/assets${params}`, {
    headers: auth(token),
  });
  return (await read<{ assets: AssetLibraryItem[] }>(response)).assets;
}

export async function uploadAsset(
  token: string,
  file: File,
  tags: string[],
): Promise<AssetLibraryItem> {
  const body = new FormData();
  body.append("file", file);
  if (tags.length) body.append("tags", tags.join(","));
  const response = await fetch(`${getServerBaseUrl()}/api/assets/upload`, {
    method: "POST",
    headers: auth(token),
    body,
  });
  return (await read<{ asset: AssetLibraryItem }>(response)).asset;
}

export async function runAssetTool(
  token: string,
  payload: Record<string, unknown>,
): Promise<AssetLibraryItem> {
  const response = await fetch(`${getServerBaseUrl()}/api/assets/tools`, {
    method: "POST",
    headers: auth(token, true),
    body: JSON.stringify(payload),
  });
  return (await read<{ asset: AssetLibraryItem }>(response)).asset;
}

export async function updateAssetTags(
  token: string,
  assetId: string,
  tags: string[],
): Promise<AssetLibraryItem> {
  const response = await fetch(
    `${getServerBaseUrl()}/api/assets/${assetId}/tags`,
    {
      method: "PATCH",
      headers: auth(token, true),
      body: JSON.stringify({ tags }),
    },
  );
  return (await read<{ asset: AssetLibraryItem }>(response)).asset;
}

export async function deleteLibraryAsset(
  token: string,
  assetId: string,
): Promise<void> {
  await read<void>(
    await fetch(`${getServerBaseUrl()}/api/assets/${assetId}`, {
      method: "DELETE",
      headers: auth(token),
    }),
  );
}

export async function insertAsset(
  token: string,
  assetId: string,
  canvasId: string,
): Promise<string> {
  const response = await fetch(
    `${getServerBaseUrl()}/api/assets/${assetId}/insert`,
    {
      method: "POST",
      headers: auth(token, true),
      body: JSON.stringify({ canvasId }),
    },
  );
  return (await read<{ elementId: string }>(response)).elementId;
}
