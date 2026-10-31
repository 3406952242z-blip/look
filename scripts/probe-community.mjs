import { readFileSync } from "node:fs";
import { createClient } from "@supabase/supabase-js";
import { buildApp } from "../apps/server/src/app.ts";

const env = Object.fromEntries(
  readFileSync(new URL("../.env.local", import.meta.url), "utf8")
    .split(/\r?\n/)
    .map((line) => line.match(/^([A-Z0-9_]+)\s*=\s*(.*)$/))
    .filter(Boolean)
    .map((m) => [m[1], m[2].replace(/^["']|["']$/g, "")]),
);
Object.assign(process.env, env);
const supabaseUrl = env.SUPABASE_URL ?? env.NEXT_PUBLIC_SUPABASE_URL;
const anonKey = env.SUPABASE_ANON_KEY ?? env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
const admin = createClient(supabaseUrl, env.SUPABASE_SERVICE_ROLE_KEY, {
  auth: { persistSession: false },
});
const api = process.env.COMMUNITY_API ?? "http://127.0.0.1:3014";
const app = process.env.COMMUNITY_API
  ? null
  : buildApp({ env: { port: 3014 } });
if (app) await app.listen({ host: "127.0.0.1", port: 3014 });
const stamp = Date.now();
const email = `community-probe-${stamp}@example.test`;
const password = `Probe-${stamp}-A9!`;
const slug = `community-probe-${String(stamp).slice(-10)}`;
let userId;
let token;

async function call(path, init = {}, authenticated = true) {
  const response = await fetch(`${api}${path}`, {
    ...init,
    headers: {
      ...(init.body ? { "content-type": "application/json" } : {}),
      ...(authenticated && token ? { authorization: `Bearer ${token}` } : {}),
      ...(init.headers ?? {}),
    },
  });
  const text = await response.text();
  const body = text ? JSON.parse(text) : null;
  if (!response.ok)
    throw new Error(
      `${init.method ?? "GET"} ${path} -> ${response.status}: ${body?.error?.message ?? text}`,
    );
  return { status: response.status, body };
}

try {
  const created = await admin.auth.admin.createUser({
    email,
    password,
    email_confirm: true,
    user_metadata: { display_name: "Community Probe" },
  });
  if (created.error || !created.data.user)
    throw created.error ?? new Error("probe user missing");
  userId = created.data.user.id;
  const userClient = createClient(supabaseUrl, anonKey, {
    auth: { persistSession: false },
  });
  const signed = await userClient.auth.signInWithPassword({ email, password });
  if (signed.error || !signed.data.session)
    throw signed.error ?? new Error("probe session missing");
  token = signed.data.session.access_token;

  await call("/api/viewer");
  const before = await call("/api/community/profile");
  const updated = await call("/api/community/profile", {
    method: "PATCH",
    body: JSON.stringify({
      displayName: "Community Probe Updated",
      bio: "Verified community profile CRUD.",
      avatarUrl: "https://httpbin.org/image/png",
      publicSlug: slug,
      isPublic: true,
    }),
  });
  if (before.body.profile.displayName === updated.body.profile.displayName)
    throw new Error("profile update was not persisted");

  const work = await call("/api/community/works", {
    method: "POST",
    body: JSON.stringify({
      title: "Probe public work",
      imageUrl: "https://httpbin.org/image/png",
      description: "created by probe",
      isPublic: true,
    }),
  });
  const publicRead = await call(`/api/community/profile/${slug}`, {}, false);
  if (publicRead.body.works.length < 1)
    throw new Error("public profile did not return public work");

  const captured = await call("/api/community/inspirations", {
    method: "POST",
    body: JSON.stringify({ url: "https://httpbin.org/image/png" }),
  });
  if (!captured.body.item.title || captured.body.item.title === "")
    throw new Error("capture returned no verified title");
  const blocked = await fetch(`${api}/api/community/inspirations`, {
    method: "POST",
    headers: {
      authorization: `Bearer ${token}`,
      "content-type": "application/json",
    },
    body: JSON.stringify({ url: "http://127.0.0.1:3012/api/health" }),
  });
  if (blocked.status !== 400)
    throw new Error(`SSRF private URL expected 400, got ${blocked.status}`);

  const explore = await call("/api/community/explore", {}, false);
  if (explore.body.counts.skills < 5 || explore.body.counts.works < 1)
    throw new Error(
      `explore counts too small: ${JSON.stringify(explore.body.counts)}`,
    );
  const taskSkill = explore.body.skills.find(
    (skill) => skill.metadata?.taskLevel === true,
  );
  if (
    !taskSkill ||
    !Array.isArray(taskSkill.metadata.inputs) ||
    !Array.isArray(taskSkill.metadata.outputs) ||
    !Array.isArray(taskSkill.metadata.examples)
  )
    throw new Error("task skill metadata is incomplete");
  const brief = await call(`/api/community/skills/${taskSkill.id}/start`, {
    method: "POST",
    body: JSON.stringify({ action: "brief", values: { topic: "probe topic" } }),
  });
  if (!brief.body.brief?.prompt)
    throw new Error("skill start did not return a structured brief");

  const deleted = await call(`/api/community/works/${work.body.work.id}`, {
    method: "DELETE",
  });
  const profileDeleted = await call("/api/community/profile", {
    method: "DELETE",
  });
  const afterDelete = await call("/api/community/profile");
  if (afterDelete.body.profile.isPublic || afterDelete.body.profile.bio)
    throw new Error("profile delete did not clear community fields");
  console.log(
    JSON.stringify(
      {
        profileCrud: {
          before: before.body.profile.displayName,
          after: updated.body.profile.displayName,
          workDeleteStatus: deleted.status,
          profileDeleteStatus: profileDeleted.status,
        },
        publicRead: {
          status: publicRead.status,
          works: publicRead.body.works.length,
        },
        inspirationCapture: {
          status: captured.status,
          kind: captured.body.item.sourceKind,
          title: captured.body.item.title,
          privateUrlStatus: blocked.status,
        },
        explore: explore.body.counts,
        taskSkill: {
          slug: taskSkill.slug,
          inputs: taskSkill.metadata.inputs.length,
          outputs: taskSkill.metadata.outputs.length,
          examples: taskSkill.metadata.examples.length,
          briefStatus: brief.status,
        },
      },
      null,
      2,
    ),
  );
} finally {
  if (userId) await admin.auth.admin.deleteUser(userId);
  if (app) await app.close();
}
if (app) process.exit(0);
