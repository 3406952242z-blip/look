import type {
  CommunityProfile,
  ExploreResponse,
  InspirationItem,
  PublicWork,
} from "@loomic/shared";
import { getServerBaseUrl } from "./env";

async function request(path: string, init?: RequestInit) {
  const response = await fetch(`${getServerBaseUrl()}${path}`, init);
  const body = await response.json().catch(() => null);
  if (!response.ok)
    throw new Error(
      body?.error?.message ?? `Request failed (${response.status})`,
    );
  return body;
}
function auth(token: string, json = false): HeadersInit {
  return {
    Authorization: `Bearer ${token}`,
    ...(json ? { "content-type": "application/json" } : {}),
  };
}
export const fetchExplore = () =>
  request("/api/community/explore") as Promise<ExploreResponse>;
export const fetchPublicProfile = (slug: string) =>
  request(`/api/community/profile/${encodeURIComponent(slug)}`) as Promise<{
    profile: CommunityProfile;
    works: PublicWork[];
  }>;
export const fetchCommunityProfile = (token: string) =>
  request("/api/community/profile", { headers: auth(token) }) as Promise<{
    profile: CommunityProfile;
  }>;
export const updateCommunityProfile = (
  token: string,
  data: Partial<CommunityProfile>,
) =>
  request("/api/community/profile", {
    method: "PATCH",
    headers: auth(token, true),
    body: JSON.stringify({
      displayName: data.displayName,
      bio: data.bio,
      avatarUrl: data.avatarUrl,
      publicSlug: data.publicSlug,
      isPublic: data.isPublic,
    }),
  }) as Promise<{ profile: CommunityProfile }>;
export const fetchWorks = (token: string) =>
  request("/api/community/works", { headers: auth(token) }) as Promise<{
    works: PublicWork[];
  }>;
export const createWork = (
  token: string,
  data: {
    title: string;
    imageUrl: string;
    description?: string;
    isPublic?: boolean;
  },
) =>
  request("/api/community/works", {
    method: "POST",
    headers: auth(token, true),
    body: JSON.stringify(data),
  }) as Promise<{ work: PublicWork }>;
/** 封面上传：前端把画布导出的 PNG 变成 data URL 递进来，服务端落公开桶后回 URL。 */
export const uploadWorkCover = (token: string, dataUrl: string) =>
  request("/api/community/works/upload", {
    method: "POST",
    headers: auth(token, true),
    body: JSON.stringify({ dataUrl }),
  }) as Promise<{ url: string }>;
export const deleteWork = (token: string, id: string) =>
  request(`/api/community/works/${id}`, {
    method: "DELETE",
    headers: auth(token),
  });
export const fetchInspirations = (token: string) =>
  request("/api/community/inspirations", { headers: auth(token) }) as Promise<{
    items: InspirationItem[];
  }>;
export const captureInspiration = (token: string, url: string) =>
  request("/api/community/inspirations", {
    method: "POST",
    headers: auth(token, true),
    body: JSON.stringify({ url }),
  }) as Promise<{ item: InspirationItem }>;
export const startSkill = (
  token: string,
  id: string,
  action: "canvas" | "brief",
  values: Record<string, string>,
) =>
  request(`/api/community/skills/${id}/start`, {
    method: "POST",
    headers: auth(token, true),
    body: JSON.stringify({ action, values }),
  }) as Promise<{ brief: { prompt: string }; canvasUrl?: string }>;
