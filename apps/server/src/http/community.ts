import dns from "node:dns/promises";
import net from "node:net";
import {
  communityProfileUpdateRequestSchema,
  inspirationCaptureRequestSchema,
  publicWorkRequestSchema,
  skillStartRequestSchema,
} from "@loomic/shared";
import type { FastifyInstance, FastifyReply } from "fastify";
import type { ProjectService } from "../features/projects/project-service.js";
import type { AdminSupabaseClient } from "../supabase/admin.js";
import type {
  RequestAuthenticator,
  UserSupabaseClient,
} from "../supabase/user.js";

const MAX_FETCH_BYTES = 2 * 1024 * 1024;
const untypedFrom = (client: unknown, table: string) =>
  (client as { from: (name: string) => any }).from(table);

export async function registerCommunityRoutes(
  app: FastifyInstance,
  options: {
    auth: RequestAuthenticator;
    createUserClient: (accessToken: string) => UserSupabaseClient;
    getAdminClient: () => AdminSupabaseClient;
    projectService: ProjectService;
  },
) {
  app.get("/api/community/explore", async (_request, reply) => {
    const admin = options.getAdminClient();
    const [skillsResult, worksResult] = await Promise.all([
      untypedFrom(admin, "skills")
        .select("id,name,slug,description,category,author,metadata,is_featured")
        .in("source", ["system", "community"])
        .order("is_featured", { ascending: false })
        .order("created_at", { ascending: false }),
      untypedFrom(admin, "public_works")
        .select(
          "id,user_id,title,image_url,description,project_id,is_public,created_at,updated_at,profiles!inner(display_name,public_slug,is_public)",
        )
        .eq("is_public", true)
        .eq("profiles.is_public", true)
        .order("created_at", { ascending: false })
        .limit(60),
    ]);
    if (skillsResult.error || worksResult.error)
      return reply.code(500).send({
        error: {
          code: "explore_query_failed",
          message: "Unable to load Explore.",
        },
      });
    const skills = (skillsResult.data ?? []).map(mapSkill);
    const works = (worksResult.data ?? []).map(mapWork);
    return reply.send({
      skills,
      works,
      counts: { skills: skills.length, works: works.length },
    });
  });

  app.get("/api/community/profile", async (request, reply) => {
    const user = await options.auth.authenticate(request);
    if (!user) return unauthorized(reply);
    const { data, error } = await untypedFrom(
      options.createUserClient(user.accessToken),
      "profiles",
    )
      .select("id,display_name,avatar_url,bio,public_slug,is_public")
      .eq("id", user.id)
      .single();
    if (error || !data)
      return reply.code(404).send({
        error: { code: "profile_not_found", message: "Profile not found." },
      });
    return reply.send({ profile: mapProfile(data) });
  });

  app.patch("/api/community/profile", async (request, reply) => {
    const user = await options.auth.authenticate(request);
    if (!user) return unauthorized(reply);
    try {
      const payload = communityProfileUpdateRequestSchema.parse(request.body);
      const updates: Record<string, unknown> = {};
      if (payload.displayName !== undefined)
        updates.display_name = payload.displayName;
      if (payload.bio !== undefined) updates.bio = payload.bio;
      if (payload.avatarUrl !== undefined)
        updates.avatar_url = payload.avatarUrl;
      if (payload.publicSlug !== undefined)
        updates.public_slug = payload.publicSlug;
      if (payload.isPublic !== undefined) updates.is_public = payload.isPublic;
      const { data, error } = await untypedFrom(
        options.createUserClient(user.accessToken),
        "profiles",
      )
        .update(updates)
        .eq("id", user.id)
        .select("id,display_name,avatar_url,bio,public_slug,is_public")
        .single();
      if (error || !data)
        return reply.code(error?.code === "23505" ? 409 : 500).send({
          error: {
            code: "profile_update_failed",
            message:
              error?.code === "23505"
                ? "That public slug is already in use."
                : "Unable to update profile.",
          },
        });
      return reply.send({ profile: mapProfile(data) });
    } catch (error) {
      return invalid(reply, error);
    }
  });

  app.delete("/api/community/profile", async (request, reply) => {
    const user = await options.auth.authenticate(request);
    if (!user) return unauthorized(reply);
    const client = options.createUserClient(user.accessToken);
    const [works, inspirations] = await Promise.all([
      untypedFrom(client, "public_works").delete().eq("user_id", user.id),
      untypedFrom(client, "inspiration_items").delete().eq("user_id", user.id),
    ]);
    if (works.error || inspirations.error)
      return reply.code(500).send({
        error: {
          code: "profile_delete_failed",
          message: "Unable to clear community profile.",
        },
      });
    const { error } = await untypedFrom(client, "profiles")
      .update({
        bio: "",
        avatar_url: null,
        public_slug: null,
        is_public: false,
      })
      .eq("id", user.id);
    if (error)
      return reply.code(500).send({
        error: {
          code: "profile_delete_failed",
          message: "Unable to clear community profile.",
        },
      });
    return reply.code(204).send();
  });

  app.get("/api/community/profile/:slug", async (request, reply) => {
    const { slug } = request.params as { slug: string };
    const admin = options.getAdminClient();
    const { data: profile, error } = await untypedFrom(admin, "profiles")
      .select("id,display_name,avatar_url,bio,public_slug,is_public")
      .eq("public_slug", slug)
      .eq("is_public", true)
      .maybeSingle();
    if (error || !profile)
      return reply.code(404).send({
        error: {
          code: "profile_not_found",
          message: "Public profile not found.",
        },
      });
    const { data: works } = await untypedFrom(admin, "public_works")
      .select(
        "id,user_id,title,image_url,description,project_id,is_public,created_at,updated_at",
      )
      .eq("user_id", profile.id)
      .eq("is_public", true)
      .order("created_at", { ascending: false });
    return reply.send({
      profile: mapProfile(profile),
      works: (works ?? []).map(mapWork),
    });
  });

  app.get("/api/community/works", async (request, reply) => {
    const user = await options.auth.authenticate(request);
    if (!user) return unauthorized(reply);
    const { data, error } = await untypedFrom(
      options.createUserClient(user.accessToken),
      "public_works",
    )
      .select(
        "id,user_id,title,image_url,description,project_id,is_public,created_at,updated_at",
      )
      .eq("user_id", user.id)
      .order("created_at", { ascending: false });
    if (error)
      return reply.code(500).send({
        error: {
          code: "works_query_failed",
          message: "Unable to load works.",
        },
      });
    return reply.send({ works: (data ?? []).map(mapWork) });
  });

  // 作品封面：前端从画布导出 PNG，走这里落到公开桶 `canvases`。
  // 放公开桶是因为 public_works.image_url 要能直出（私有桶的签名 URL 会过期，
  // 一年后别人的作品集全变裂图）。bodyLimit 放宽到 12MB：2× 导出的 PNG 能到
  // 3.7MB，base64 之后 5MB 上下，默认 1MB 一定接不住。
  app.post(
    "/api/community/works/upload",
    { bodyLimit: 12 * 1024 * 1024 },
    async (request, reply) => {
      const user = await options.auth.authenticate(request);
      if (!user) return unauthorized(reply);

      const { dataUrl } = (request.body ?? {}) as { dataUrl?: unknown };
      if (typeof dataUrl !== "string")
        return reply.code(400).send({
          error: { code: "invalid_body", message: "dataUrl is required." },
        });

      const match = /^data:image\/(png|jpeg|webp);base64,([A-Za-z0-9+/=]+)$/.exec(
        dataUrl,
      );
      if (!match)
        return reply.code(400).send({
          error: {
            code: "unsupported_image",
            message: "Only PNG, JPEG or WebP data URLs are accepted.",
          },
        });

      const [, rawFormat, b64] = match as unknown as [string, string, string];
      const bytes = Buffer.from(b64, "base64");
      if (bytes.byteLength > 10 * 1024 * 1024)
        return reply.code(400).send({
          error: { code: "image_too_large", message: "Image exceeds 10MB." },
        });

      const ext = rawFormat === "jpeg" ? "jpg" : rawFormat;
      const objectPath = `${user.id}/works/${crypto.randomUUID()}.${ext}`;
      const storage = (
        options.createUserClient(user.accessToken) as unknown as {
          storage: {
            from: (bucket: string) => {
              upload: (
                path: string,
                body: Buffer,
                opts: { contentType: string; upsert: boolean },
              ) => Promise<{ error: { message: string } | null }>;
              getPublicUrl: (path: string) => {
                data: { publicUrl: string };
              };
            };
          };
        }
      ).storage.from("canvases");

      const { error: uploadError } = await storage.upload(
        objectPath,
        bytes,
        { contentType: `image/${rawFormat}`, upsert: false },
      );
      if (uploadError)
        return reply.code(500).send({
          error: {
            code: "upload_failed",
            message: "Unable to store the cover image.",
          },
        });

      return reply
        .code(201)
        .send({ url: storage.getPublicUrl(objectPath).data.publicUrl });
    },
  );

  app.post("/api/community/works", async (request, reply) => {
    const user = await options.auth.authenticate(request);
    if (!user) return unauthorized(reply);
    try {
      const payload = publicWorkRequestSchema.parse(request.body);
      const { data, error } = await untypedFrom(
        options.createUserClient(user.accessToken),
        "public_works",
      )
        .insert({
          user_id: user.id,
          title: payload.title,
          image_url: payload.imageUrl,
          description: payload.description ?? "",
          project_id: payload.projectId ?? null,
          is_public: payload.isPublic ?? true,
        })
        .select(
          "id,user_id,title,image_url,description,project_id,is_public,created_at,updated_at",
        )
        .single();
      if (error || !data)
        return reply.code(500).send({
          error: {
            code: "work_create_failed",
            message: "Unable to save work.",
          },
        });
      return reply.code(201).send({ work: mapWork(data) });
    } catch (error) {
      return invalid(reply, error);
    }
  });

  app.patch("/api/community/works/:id", async (request, reply) => {
    const user = await options.auth.authenticate(request);
    if (!user) return unauthorized(reply);
    try {
      const payload = publicWorkRequestSchema.partial().parse(request.body);
      const updates: Record<string, unknown> = {};
      if (payload.title !== undefined) updates.title = payload.title;
      if (payload.imageUrl !== undefined) updates.image_url = payload.imageUrl;
      if (payload.description !== undefined)
        updates.description = payload.description;
      if (payload.projectId !== undefined)
        updates.project_id = payload.projectId;
      if (payload.isPublic !== undefined) updates.is_public = payload.isPublic;
      const { id } = request.params as { id: string };
      const { data, error } = await untypedFrom(
        options.createUserClient(user.accessToken),
        "public_works",
      )
        .update(updates)
        .eq("id", id)
        .eq("user_id", user.id)
        .select(
          "id,user_id,title,image_url,description,project_id,is_public,created_at,updated_at",
        )
        .single();
      if (error || !data)
        return reply.code(404).send({
          error: { code: "work_not_found", message: "Work not found." },
        });
      return reply.send({ work: mapWork(data) });
    } catch (error) {
      return invalid(reply, error);
    }
  });

  app.delete("/api/community/works/:id", async (request, reply) => {
    const user = await options.auth.authenticate(request);
    if (!user) return unauthorized(reply);
    const { id } = request.params as { id: string };
    const { error } = await untypedFrom(
      options.createUserClient(user.accessToken),
      "public_works",
    )
      .delete()
      .eq("id", id)
      .eq("user_id", user.id);
    if (error)
      return reply.code(500).send({
        error: {
          code: "work_delete_failed",
          message: "Unable to delete work.",
        },
      });
    return reply.code(204).send();
  });

  app.get("/api/community/inspirations", async (request, reply) => {
    const user = await options.auth.authenticate(request);
    if (!user) return unauthorized(reply);
    const { data, error } = await untypedFrom(
      options.createUserClient(user.accessToken),
      "inspiration_items",
    )
      .select(
        "id,source_url,source_kind,title,image_url,description,metadata,created_at",
      )
      .eq("user_id", user.id)
      .order("created_at", { ascending: false });
    if (error)
      return reply.code(500).send({
        error: {
          code: "inspiration_query_failed",
          message: "Unable to load inspirations.",
        },
      });
    return reply.send({ items: (data ?? []).map(mapInspiration) });
  });

  app.post("/api/community/inspirations", async (request, reply) => {
    const user = await options.auth.authenticate(request);
    if (!user) return unauthorized(reply);
    try {
      const { url } = inspirationCaptureRequestSchema.parse(request.body);
      const captured = await captureUrl(url);
      const { data, error } = await untypedFrom(
        options.createUserClient(user.accessToken),
        "inspiration_items",
      )
        .insert({
          user_id: user.id,
          source_url: url,
          source_kind: captured.sourceKind,
          title: captured.title,
          image_url: captured.imageUrl,
          description: captured.description,
          metadata: captured.metadata,
        })
        .select(
          "id,source_url,source_kind,title,image_url,description,metadata,created_at",
        )
        .single();
      if (error || !data)
        return reply.code(500).send({
          error: {
            code: "inspiration_save_failed",
            message: "The URL was fetched but could not be saved.",
          },
        });
      return reply.code(201).send({ item: mapInspiration(data) });
    } catch (error) {
      return invalid(
        reply,
        error,
        "Unable to access that public URL. Nothing was saved.",
      );
    }
  });

  app.delete("/api/community/inspirations/:id", async (request, reply) => {
    const user = await options.auth.authenticate(request);
    if (!user) return unauthorized(reply);
    const { id } = request.params as { id: string };
    const { error } = await untypedFrom(
      options.createUserClient(user.accessToken),
      "inspiration_items",
    )
      .delete()
      .eq("id", id)
      .eq("user_id", user.id);
    if (error)
      return reply.code(500).send({
        error: {
          code: "inspiration_delete_failed",
          message: "Unable to delete inspiration.",
        },
      });
    return reply.code(204).send();
  });

  app.post("/api/community/skills/:id/start", async (request, reply) => {
    const user = await options.auth.authenticate(request);
    if (!user) return unauthorized(reply);
    try {
      const payload = skillStartRequestSchema.parse(request.body ?? {});
      const client = options.createUserClient(user.accessToken);
      const { data: skill, error } = await untypedFrom(client, "skills")
        .select("id,name,slug,metadata")
        .eq("id", (request.params as { id: string }).id)
        .maybeSingle();
      if (error || !skill)
        return reply.code(404).send({
          error: { code: "skill_not_found", message: "Skill not found." },
        });
      const metadata = (skill.metadata ?? {}) as Record<string, unknown>;
      const inputs = Array.isArray(metadata.inputs)
        ? (metadata.inputs as Array<{ key?: string; label?: string }>)
        : [];
      const outputs = Array.isArray(metadata.outputs)
        ? metadata.outputs.filter(
            (item): item is string => typeof item === "string",
          )
        : [];
      const examples = Array.isArray(metadata.examples)
        ? metadata.examples.filter(
            (item): item is string => typeof item === "string",
          )
        : [];
      const values = payload.values;
      /**
       * 这段 prompt 会原样落到首页输入框里，是「试用」唯一看得见的东西。
       * 旧版是 Use the X skill / Inputs / Outputs 三行硬模板，字段空着就写
       * (not provided) —— 模型收到的是一张表格，用户收到的是不知道该填什么。
       * 现在按「已给的 / 还缺的 / 做完要交的 / 人家通常怎么说」分开写：
       * 缺的字段不是噪音，是让模型先开口问，而不是自己编一个品牌名。
       */
      const filled = (key?: string) => (values[key ?? ""] ?? "").trim();
      const given = inputs.filter((item) => filled(item.key));
      const missing = inputs.filter((item) => !filled(item.key));
      const lines: string[] = [`用「${skill.name}」这个技能。`];
      if (given.length > 0) {
        lines.push("", "用户已经给了：");
        for (const item of given) {
          lines.push(`- ${item.label ?? item.key}: ${filled(item.key)}`);
        }
      }
      if (missing.length > 0) {
        lines.push("", "还缺这些，先问用户，不要自己编：");
        for (const item of missing) lines.push(`- ${item.label ?? item.key}`);
      } else if (inputs.length > 0) {
        lines.push("", "需要的都齐了，直接开工。");
      }
      if (outputs.length > 0) {
        lines.push("", "做完给我：");
        for (const out of outputs) lines.push(`- ${out}`);
      }
      if (examples.length > 0) {
        lines.push("", "用户平时会这么说（参考语气，不必照抄）：");
        for (const example of examples.slice(0, 2)) lines.push(`“${example}”`);
      }
      const prompt = lines.join("\n");
      const brief = {
        skill: { slug: skill.slug, name: skill.name },
        inputs: values,
        outputs,
        examples,
        prompt,
      };
      // 使用量：这里是「技能被拿来用」的唯一入口，brief 和 canvas 都算一次。
      // 走 admin —— user client 受 RLS 限制，更新不是自己创建的 skills 行会被静默吞掉。
      // 计数是运营数据，失败不该让试用链断掉，所以绝不往外抛。
      try {
        const admin = options.getAdminClient();
        const { data: current } = await untypedFrom(admin, "skills")
          .select("usage_count")
          .eq("id", skill.id)
          .maybeSingle();
        await untypedFrom(admin, "skills")
          .update({ usage_count: (current?.usage_count ?? 0) + 1 })
          .eq("id", skill.id);
      } catch {
        /* 计数失败不影响试用 */
      }
      if (payload.action === "brief") return reply.send({ brief });
      const project = await options.projectService.createProject(user, {
        name: `${skill.name} brief`,
        description: prompt,
      });
      return reply.send({
        brief,
        canvasUrl: `/canvas?id=${project.primaryCanvas.id}&prompt=${encodeURIComponent(prompt)}`,
      });
    } catch (error) {
      return invalid(reply, error);
    }
  });
}

async function captureUrl(input: string) {
  let url = new URL(input);
  if (url.protocol !== "http:" && url.protocol !== "https:")
    throw new Error("Only public HTTP(S) URLs are supported.");
  let response: Response | null = null;
  for (let redirects = 0; redirects <= 3; redirects += 1) {
    await assertPublicUrl(url);
    response = await fetch(url, {
      redirect: "manual",
      signal: AbortSignal.timeout(15_000),
      headers: { "user-agent": "Look-Inspiration-Capture/1.0" },
    });
    if (response.status < 300 || response.status >= 400) break;
    const location = response.headers.get("location");
    if (!location) throw new Error("The URL redirected without a destination.");
    url = new URL(location, url);
  }
  if (!response || (response.status >= 300 && response.status < 400))
    throw new Error("Too many redirects.");
  if (!response.ok)
    throw new Error(`Remote server returned HTTP ${response.status}.`);
  const contentType = (
    response.headers.get("content-type") ?? ""
  ).toLowerCase();
  const length = Number(response.headers.get("content-length") ?? 0);
  if (length > MAX_FETCH_BYTES)
    throw new Error("The remote response is too large.");
  if (contentType.startsWith("image/")) {
    await readLimited(response);
    return {
      sourceKind: "image" as const,
      title: decodeURIComponent(url.pathname.split("/").pop() || "Image"),
      imageUrl: url.toString(),
      description: "",
      metadata: { contentType, fetchedUrl: url.toString() },
    };
  }
  if (!contentType.includes("text/html") && !contentType.includes("text/plain"))
    throw new Error("The URL is not a public image or HTML page.");
  const html = await readLimited(response);
  const title = matchMeta(html, "title") ?? url.hostname;
  const image = matchMeta(html, "og:image") ?? matchMeta(html, "twitter:image");
  let imageUrl: string | null = null;
  if (image) {
    try {
      const candidate = new URL(image, url);
      await assertPublicUrl(candidate);
      imageUrl = candidate.toString();
    } catch {
      imageUrl = null;
    }
  }
  return {
    sourceKind: "webpage" as const,
    title: stripTags(title).slice(0, 300),
    imageUrl,
    description: stripTags(matchMeta(html, "description") ?? "").slice(0, 1000),
    metadata: {
      contentType,
      fetchedUrl: url.toString(),
      hasOgImage: Boolean(imageUrl),
    },
  };
}

function matchMeta(html: string, name: string) {
  const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const meta =
    new RegExp(
      `<meta[^>]+(?:property|name)=["']${escaped}["'][^>]+content=["']([^"']+)["'][^>]*>`,
      "i",
    ).exec(html) ??
    new RegExp(
      `<meta[^>]+content=["']([^"']+)["'][^>]+(?:property|name)=["']${escaped}["'][^>]*>`,
      "i",
    ).exec(html);
  if (meta?.[1]) return meta[1];
  if (name === "title")
    return /<title[^>]*>([\s\S]*?)<\/title>/i.exec(html)?.[1]?.trim() ?? null;
  return null;
}

async function readLimited(response: Response) {
  const reader = response.body?.getReader();
  if (!reader) return "";
  const chunks: Uint8Array[] = [];
  let total = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > MAX_FETCH_BYTES) {
      await reader.cancel();
      throw new Error("The remote response is too large.");
    }
    chunks.push(value);
  }
  return new TextDecoder().decode(Buffer.concat(chunks));
}

async function assertPublicUrl(url: URL) {
  if (url.protocol !== "http:" && url.protocol !== "https:")
    throw new Error("Only HTTP(S) URLs are supported.");
  const host = url.hostname.toLowerCase();
  if (
    host === "localhost" ||
    host.endsWith(".localhost") ||
    host === "metadata.google.internal" ||
    host.endsWith(".local")
  )
    throw new Error("Private and local hosts are not allowed.");
  const addresses = net.isIP(host)
    ? [host]
    : (await dns.lookup(host, { all: true })).map((entry) => entry.address);
  if (addresses.length === 0 || addresses.some(isPrivateAddress))
    throw new Error("Private and local hosts are not allowed.");
}
function isPrivateAddress(address: string) {
  if (net.isIPv4(address)) {
    const [a = -1, b = -1] = address.split(".").map(Number);
    return (
      a === 0 ||
      a === 10 ||
      a === 127 ||
      (a === 100 && b >= 64 && b <= 127) ||
      (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 168) ||
      (a === 198 && (b === 18 || b === 19)) ||
      a >= 224
    );
  }
  const normalized =
    address.toLowerCase().split("%")[0] ?? address.toLowerCase();
  if (normalized.startsWith("::ffff:"))
    return isPrivateAddress(normalized.slice(7));
  return (
    normalized === "::1" ||
    normalized === "::" ||
    normalized.startsWith("fc") ||
    normalized.startsWith("fd") ||
    /^fe[89ab]/.test(normalized) ||
    normalized.startsWith("2001:db8:")
  );
}
function stripTags(value: string) {
  return value
    .replace(/<[^>]*>/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}
// email 不在 authenticated 的可读列里（迁移 20261030131000 有意收回），这里只映射能读的字段
function mapProfile(row: any) {
  return {
    id: row.id,
    ...(row.email ? { email: row.email } : {}),
    displayName: row.display_name ?? "Creator",
    bio: row.bio ?? "",
    avatarUrl: row.avatar_url ?? null,
    publicSlug: row.public_slug ?? null,
    isPublic: Boolean(row.is_public),
  };
}
function mapWork(row: any) {
  return {
    id: row.id,
    userId: row.user_id,
    title: row.title,
    imageUrl: row.image_url,
    description: row.description ?? "",
    projectId: row.project_id ?? null,
    isPublic: Boolean(row.is_public),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}
function mapSkill(row: any) {
  return {
    id: row.id,
    name: row.name,
    slug: row.slug,
    description: row.description ?? "",
    category: row.category,
    author: row.author ?? "",
    metadata: row.metadata ?? {},
    isFeatured: Boolean(row.is_featured),
  };
}
function mapInspiration(row: any) {
  return {
    id: row.id,
    sourceUrl: row.source_url,
    sourceKind: row.source_kind,
    title: row.title,
    imageUrl: row.image_url ?? null,
    description: row.description ?? "",
    metadata: row.metadata ?? {},
    createdAt: row.created_at,
  };
}
function unauthorized(reply: FastifyReply) {
  return reply.code(401).send({
    error: {
      code: "unauthorized",
      message: "Missing or invalid bearer token.",
    },
  });
}
function invalid(
  reply: FastifyReply,
  error: unknown,
  fallback = "Invalid request.",
) {
  const message = error instanceof Error ? error.message : fallback;
  return reply.code(400).send({ error: { code: "invalid_request", message } });
}
