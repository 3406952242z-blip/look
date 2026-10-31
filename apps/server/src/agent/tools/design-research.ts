import { tool } from "langchain";
import { z } from "zod";

import {
  assertPublicDestination,
  normalizePublicUrl,
} from "../../features/research/research-service.js";
import type { UserSupabaseClient } from "../../supabase/user.js";

const researchInputSchema = z.object({
  query: z.string().trim().min(1).max(500),
  sources: z.array(z.string().trim().min(1)).max(20).default([]),
  maxResults: z.number().int().min(1).max(10).default(5),
});

type ResearchInput = z.infer<typeof researchInputSchema>;

export type DesignResearchResult = {
  query: string;
  results: Array<{
    title: string;
    summary: string;
    sourceUrl: string;
    moodboardLinks: string[];
    keywords: string[];
  }>;
  errors: Array<{ url: string; error: string }>;
  fetchedAt: string;
  savedReportId?: string;
};

export async function runDesignResearch(
  input: ResearchInput,
  options: {
    accessToken?: string;
    userId?: string;
    createUserClient?: (accessToken: string) => UserSupabaseClient;
    projectId?: string | null;
  } = {},
): Promise<DesignResearchResult> {
  let urls = uniqueUrls(input.sources);
  if (urls.length === 0 && options.accessToken && options.createUserClient) {
    const { data } = await (
      options.createUserClient(options.accessToken) as any
    )
      .from("project_connectors")
      .select("url")
      .order("updated_at", { ascending: false })
      .limit(20);
    urls = uniqueUrls((data ?? []).map((row: { url: string }) => row.url));
  }
  if (urls.length === 0) {
    return {
      query: input.query,
      results: [],
      errors: [
        {
          url: "",
          error:
            "No public HTTPS sources were provided and no saved connectors are available.",
        },
      ],
      fetchedAt: new Date().toISOString(),
    };
  }

  const settled = await Promise.all(
    urls.map((url) => fetchResearchPage(url, input.query)),
  );
  const errors = settled.filter(
    (item): item is { ok: false; url: string; error: string } => !item.ok,
  );
  const results = settled
    .filter(
      (
        item,
      ): item is {
        ok: true;
        result: DesignResearchResult["results"][number];
      } => item.ok,
    )
    .slice(0, input.maxResults)
    .map((item) => item.result);
  const report: DesignResearchResult = {
    query: input.query,
    results,
    errors: errors.map(({ url, error }) => ({ url, error })),
    fetchedAt: new Date().toISOString(),
  };

  if (
    options.projectId &&
    options.userId &&
    options.accessToken &&
    options.createUserClient &&
    (results.length > 0 || errors.length > 0)
  ) {
    const { data, error } = await (
      options.createUserClient(options.accessToken) as any
    )
      .from("design_research_reports")
      .insert({
        project_id: options.projectId,
        created_by: options.userId,
        query: input.query,
        sources: urls,
        results: report,
      })
      .select("id")
      .maybeSingle();
    if (!error && data?.id) report.savedReportId = data.id;
  }
  return report;
}

export function createDesignResearchTool(options: {
  accessToken?: string;
  userId?: string;
  createUserClient?: (accessToken: string) => UserSupabaseClient;
  projectId?: string | null;
}) {
  return tool(
    async (input): Promise<DesignResearchResult> =>
      runDesignResearch(input, options),
    {
      name: "design_research",
      description:
        "先做真实的公开网页设计调研。接收 query、sources（公开 HTTPS 网页/Notion/飞书链接）和 maxResults；只抓取实际可访问页面，返回带来源 URL 的结构化摘要、关键词和 moodboardLinks。抓取失败必须列出错误，绝不编造结果。",
      schema: researchInputSchema,
    },
  );
}

async function fetchResearchPage(
  url: string,
  query: string,
): Promise<
  | { ok: true; result: DesignResearchResult["results"][number] }
  | { ok: false; url: string; error: string }
> {
  let normalized: string;
  try {
    normalized = normalizePublicUrl(url);
    await assertPublicDestination(normalized);
  } catch (error) {
    return {
      ok: false,
      url,
      error: error instanceof Error ? error.message : "Invalid URL",
    };
  }
  try {
    const response = await fetch(normalized, {
      headers: {
        accept: "text/html,application/xhtml+xml,text/plain;q=0.9,*/*;q=0.1",
        "user-agent": "Look-DesignResearch/1.0",
      },
      redirect: "follow",
      signal: AbortSignal.timeout(12_000),
    });
    if (!response.ok)
      return { ok: false, url: normalized, error: `HTTP ${response.status}` };
    const contentType = response.headers.get("content-type") ?? "";
    const body = (await response.text()).slice(0, 500_000);
    const text = toReadableText(body, contentType);
    const title = extractTag(body, "title") ?? normalized;
    const description = extractMeta(body, "description") ?? "";
    const headings = [...body.matchAll(/<h[1-3][^>]*>([\s\S]*?)<\/h[1-3]>/gi)]
      .map((match) => cleanText(match[1] ?? ""))
      .filter(Boolean)
      .slice(0, 8);
    const summary = buildSummary(text, description, headings, query);
    const moodboardLinks = extractImageLinks(body, normalized).slice(0, 8);
    return {
      ok: true,
      result: {
        title: cleanText(title).slice(0, 240) || normalized,
        summary,
        sourceUrl: normalized,
        moodboardLinks,
        keywords: extractKeywords(
          `${headings.join(" ")} ${description} ${text}`,
          query,
        ),
      },
    };
  } catch (error) {
    return {
      ok: false,
      url: normalized,
      error: error instanceof Error ? error.message : "Fetch failed",
    };
  }
}

function uniqueUrls(values: string[]): string[] {
  return [...new Set(values.map((value) => value.trim()).filter(Boolean))];
}

function toReadableText(body: string, contentType: string): string {
  if (!contentType.includes("html") && !contentType.includes("xml"))
    return body.replace(/\s+/g, " ").trim();
  return cleanText(
    body
      .replace(/<script[\s\S]*?<\/script>/gi, " ")
      .replace(/<style[\s\S]*?<\/style>/gi, " ")
      .replace(/<[^>]+>/g, " "),
  );
}

function cleanText(value: string): string {
  return value
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/\s+/g, " ")
    .trim();
}

function extractTag(body: string, tag: string): string | undefined {
  const match = body.match(
    new RegExp(`<${tag}[^>]*>([\\s\\S]*?)</${tag}>`, "i"),
  );
  return match?.[1] ? cleanText(match[1]) : undefined;
}

function extractMeta(body: string, name: string): string | undefined {
  const match = body.match(
    new RegExp(
      `<meta[^>]+(?:name|property)=["'](?:og:)?${name}["'][^>]+content=["']([^"']+)["']`,
      "i",
    ),
  );
  return match?.[1] ? cleanText(match[1]) : undefined;
}

function buildSummary(
  text: string,
  description: string,
  headings: string[],
  query: string,
): string {
  const terms = query
    .toLowerCase()
    .split(/\s+/)
    .filter((term) => term.length > 2);
  const sentences = text
    .split(/(?<=[.!?。！？])\s+/)
    .filter((sentence) => sentence.length > 35);
  const relevant = sentences.filter((sentence) =>
    terms.some((term) => sentence.toLowerCase().includes(term)),
  );
  const selected = [...relevant, ...sentences]
    .filter((sentence, index, all) => all.indexOf(sentence) === index)
    .slice(0, 3);
  const parts = [
    description,
    headings.length ? `页面结构：${headings.join("、")}` : "",
    ...selected,
  ].filter(Boolean);
  return (
    cleanText(parts.join(" ")).slice(0, 900) ||
    "页面可访问，但未提供可提取的文本摘要。"
  );
}

function extractKeywords(text: string, query: string): string[] {
  const queryTerms = query
    .toLowerCase()
    .split(/\s+/)
    .filter((term) => term.length > 2);
  const words =
    text.toLowerCase().match(/[\p{L}\p{N}][\p{L}\p{N}-]{2,}/gu) ?? [];
  return [
    ...new Set([...queryTerms, ...words.filter((word) => word.length > 4)]),
  ].slice(0, 12);
}

function extractImageLinks(body: string, pageUrl: string): string[] {
  const links: string[] = [];
  for (const match of body.matchAll(
    /<(?:img|source)[^>]+(?:src|srcset)=["']([^"']+)["']/gi,
  )) {
    const raw = (match[1] ?? "").split(",")[0]?.trim().split(" ")[0];
    if (!raw || raw.startsWith("data:")) continue;
    try {
      const absolute = new URL(raw, pageUrl).toString();
      if (absolute.startsWith("https://")) links.push(absolute);
    } catch {
      // Ignore malformed page markup; the source page itself remains a result.
    }
  }
  return [...new Set(links)];
}
