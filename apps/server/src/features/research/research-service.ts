import { lookup } from "node:dns/promises";

import type { Json } from "@loomic/shared";
import type {
  AuthenticatedUser,
  UserSupabaseClient,
} from "../../supabase/user.js";

export type ConnectorKind = "web" | "notion" | "feishu";
export type ProjectConnector = {
  id: string;
  workspace_id: string;
  name: string;
  url: string;
  kind: ConnectorKind;
  created_at: string;
  updated_at: string;
};

export type DesignResearchReport = {
  id: string;
  project_id: string;
  created_by: string;
  query: string;
  sources: string[];
  results: Record<string, unknown>;
  created_at: string;
};

export class ResearchServiceError extends Error {
  readonly statusCode: number;
  readonly code:
    | "research_invalid_url"
    | "research_query_failed"
    | "research_save_failed";

  constructor(
    code: ResearchServiceError["code"],
    message: string,
    statusCode: number,
  ) {
    super(message);
    this.name = "ResearchServiceError";
    this.code = code;
    this.statusCode = statusCode;
  }
}

export function createResearchService(options: {
  createUserClient: (accessToken: string) => UserSupabaseClient;
}) {
  return {
    async listConnectors(user: AuthenticatedUser): Promise<ProjectConnector[]> {
      const client = options.createUserClient(user.accessToken);
      const { data, error } = await client
        .from("project_connectors")
        .select("id, workspace_id, name, url, kind, created_at, updated_at")
        .order("updated_at", { ascending: false });
      if (error)
        throw new ResearchServiceError(
          "research_query_failed",
          error.message,
          500,
        );
      return (data ?? []) as ProjectConnector[];
    },

    async createConnector(
      user: AuthenticatedUser,
      input: {
        workspaceId: string;
        name: string;
        url: string;
        kind: ConnectorKind;
      },
    ): Promise<ProjectConnector> {
      const url = normalizePublicUrl(input.url);
      const client = options.createUserClient(user.accessToken);
      const { data, error } = await client
        .from("project_connectors")
        .insert({
          workspace_id: input.workspaceId,
          name: input.name.trim(),
          url,
          kind: input.kind,
        })
        .select("id, workspace_id, name, url, kind, created_at, updated_at")
        .single();
      if (error) {
        const status = error.code === "23505" ? 409 : 400;
        throw new ResearchServiceError(
          "research_query_failed",
          error.message,
          status,
        );
      }
      return data as ProjectConnector;
    },

    async deleteConnector(user: AuthenticatedUser, id: string): Promise<void> {
      const client = options.createUserClient(user.accessToken);
      const { error } = await client
        .from("project_connectors")
        .delete()
        .eq("id", id);
      if (error)
        throw new ResearchServiceError(
          "research_query_failed",
          error.message,
          500,
        );
    },

    async deleteReport(user: AuthenticatedUser, id: string): Promise<void> {
      const client = options.createUserClient(user.accessToken);
      const { error } = await client
        .from("design_research_reports")
        .delete()
        .eq("id", id);
      if (error)
        throw new ResearchServiceError(
          "research_query_failed",
          error.message,
          500,
        );
    },

    async testConnector(
      user: AuthenticatedUser,
      id: string,
    ): Promise<{
      ok: boolean;
      status: number;
      title?: string;
      error?: string;
    }> {
      const client = options.createUserClient(user.accessToken);
      const { data, error } = await client
        .from("project_connectors")
        .select("url")
        .eq("id", id)
        .single();
      if (error || !data)
        throw new ResearchServiceError(
          "research_query_failed",
          "Connector not found.",
          404,
        );
      return fetchPublicUrl(data.url);
    },

    async listReports(
      user: AuthenticatedUser,
      projectId: string,
    ): Promise<DesignResearchReport[]> {
      const client = options.createUserClient(user.accessToken);
      const { data, error } = await client
        .from("design_research_reports")
        .select(
          "id, project_id, created_by, query, sources, results, created_at",
        )
        .eq("project_id", projectId)
        .order("created_at", { ascending: false })
        .limit(20);
      if (error)
        throw new ResearchServiceError(
          "research_query_failed",
          error.message,
          500,
        );
      return (data ?? []) as unknown as DesignResearchReport[];
    },

    async saveReport(
      user: AuthenticatedUser,
      input: {
        projectId: string;
        query: string;
        sources: string[];
        results: Record<string, unknown>;
      },
    ): Promise<DesignResearchReport> {
      const client = options.createUserClient(user.accessToken);
      const { data, error } = await client
        .from("design_research_reports")
        .insert({
          project_id: input.projectId,
          created_by: user.id,
          query: input.query,
          sources: input.sources as Json,
          results: input.results as Json,
        })
        .select(
          "id, project_id, created_by, query, sources, results, created_at",
        )
        .single();
      if (error)
        throw new ResearchServiceError(
          "research_save_failed",
          error.message,
          500,
        );
      return data as unknown as DesignResearchReport;
    },
  };
}

export type ResearchService = ReturnType<typeof createResearchService>;

export function normalizePublicUrl(value: string): string {
  let parsed: URL;
  try {
    parsed = new URL(value.trim());
  } catch {
    throw new ResearchServiceError(
      "research_invalid_url",
      "A valid HTTPS URL is required.",
      400,
    );
  }
  if (
    parsed.protocol !== "https:" ||
    !parsed.hostname ||
    parsed.username ||
    parsed.password ||
    !isPublicHostname(parsed.hostname)
  ) {
    throw new ResearchServiceError(
      "research_invalid_url",
      "Only public HTTPS URLs are supported.",
      400,
    );
  }
  return parsed.toString();
}

function isPublicHostname(hostname: string): boolean {
  const host = hostname.toLowerCase().replace(/^\[|\]$/g, "");
  if (
    host === "localhost" ||
    host.endsWith(".localhost") ||
    host.endsWith(".local")
  )
    return false;
  if (
    /^(10|127)\./u.test(host) ||
    /^192\.168\./u.test(host) ||
    /^169\.254\./u.test(host)
  )
    return false;
  if (/^172\.(1[6-9]|2\d|3[01])\./u.test(host)) return false;
  if (
    host === "::1" ||
    host.startsWith("fc") ||
    host.startsWith("fd") ||
    host.startsWith("fe80:")
  )
    return false;
  return true;
}

export async function assertPublicDestination(value: string): Promise<void> {
  const parsed = new URL(value);
  const addresses = await lookup(parsed.hostname, { all: true });
  if (
    addresses.length === 0 ||
    addresses.some(({ address }) => !isPublicHostname(address))
  ) {
    throw new ResearchServiceError(
      "research_invalid_url",
      "The URL resolves to a private network address.",
      400,
    );
  }
}

export async function fetchPublicUrl(
  url: string,
): Promise<{ ok: boolean; status: number; title?: string; error?: string }> {
  try {
    let current = normalizePublicUrl(url);
    await assertPublicDestination(current);
    let response: Response;
    for (let hop = 0; hop < 4; hop += 1) {
      response = await fetch(current, {
        headers: {
          accept: "text/html,application/xhtml+xml,text/plain;q=0.9,*/*;q=0.1",
          "user-agent": "Look-DesignResearch/1.0",
        },
        redirect: "manual",
        signal: AbortSignal.timeout(12_000),
      });
      if (![301, 302, 303, 307, 308].includes(response.status)) break;
      const location = response.headers.get("location");
      if (!location)
        return {
          ok: false,
          status: response.status,
          error: "Redirect without location",
        };
      current = normalizePublicUrl(new URL(location, current).toString());
      await assertPublicDestination(current);
    }
    const contentType = response!.headers.get("content-type") ?? "";
    if (!response!.ok)
      return {
        ok: false,
        status: response!.status,
        error: `HTTP ${response!.status}`,
      };
    const body = await response!.text();
    const title = contentType.includes("html") ? extractTitle(body) : undefined;
    return { ok: true, status: response!.status, ...(title ? { title } : {}) };
  } catch (error) {
    return {
      ok: false,
      status: 0,
      error: error instanceof Error ? error.message : "Fetch failed",
    };
  }
}

function extractTitle(html: string): string | undefined {
  const match = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  return (
    match?.[1]
      ?.replace(/<[^>]+>/g, " ")
      .replace(/\s+/g, " ")
      .trim()
      .slice(0, 240) || undefined
  );
}
