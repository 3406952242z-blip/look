// Cross-tenant probe: can account B read / write account A's rows?
// Uses the anon key + each user's JWT, so RLS is enforced exactly as in the app.
const SUPA = process.env.NEXT_PUBLIC_SUPABASE_URL.replace(/\/$/, "").replace(
  "/rest/v1",
  "",
);
const ANON =
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || process.env.SUPABASE_ANON_KEY;

const A = {
  email: process.env.TENANT_A_EMAIL,
  password: process.env.TENANT_A_PASSWORD,
};
const B = {
  email: process.env.TENANT_B_EMAIL,
  password: process.env.TENANT_B_PASSWORD,
};

async function login({ email, password }) {
  const r = await fetch(`${SUPA}/auth/v1/token?grant_type=password`, {
    method: "POST",
    headers: { apikey: ANON, "Content-Type": "application/json" },
    body: JSON.stringify({ email, password }),
  });
  const j = await r.json();
  if (!j.access_token)
    throw new Error(
      `login failed for ${email}: ${JSON.stringify(j).slice(0, 120)}`,
    );
  return j.access_token;
}

const rest =
  (token) =>
  async (path, init = {}) => {
    const r = await fetch(`${SUPA}/rest/v1/${path}`, {
      ...init,
      headers: {
        apikey: ANON,
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
        Prefer: "return=representation",
        ...(init.headers || {}),
      },
    });
    const text = await r.text();
    let body = null;
    try {
      body = text ? JSON.parse(text) : null;
    } catch {
      body = text;
    }
    return { status: r.status, body };
  };

const tokenA = await login(A);
const tokenB = await login(B);
const asA = rest(tokenA);
const asB = rest(tokenB);

// A's own footprint
const aProjects =
  (await asA("projects?select=id,workspace_id,name")).body ?? [];
const bProjects =
  (await asB("projects?select=id,workspace_id,name")).body ?? [];
console.log(
  `A 项目: ${aProjects.length}（workspace ${[...new Set(aProjects.map((p) => p.workspace_id))].map((w) => w.slice(0, 8)).join(",")}）`,
);
console.log(
  `B 项目: ${bProjects.length}（workspace ${[...new Set(bProjects.map((p) => p.workspace_id))].map((w) => w.slice(0, 8)).join(",")}）`,
);

const aProject = aProjects[0];
const aWorkspace = aProject?.workspace_id;
const aCanvas = aProject
  ? ((await asA(`canvases?select=id&project_id=eq.${aProject.id}`)).body ??
      [])[0]
  : null;
const aSession = aCanvas
  ? ((await asA(`chat_sessions?select=id&canvas_id=eq.${aCanvas.id}`)).body ??
      [])[0]
  : null;

function line(label, r, expect, extra = "") {
  const blocked =
    r.status >= 400 || (Array.isArray(r.body) && r.body.length === 0);
  const ok = expect === "blocked" ? blocked : !blocked;
  console.log(
    `${ok ? "PASS" : "FAIL"}  ${label.padEnd(46)} ${r.status} ${Array.isArray(r.body) ? `rows=${r.body.length}` : ""} ${extra}`,
  );
  return ok;
}

let failures = 0;
const check = (...args) => {
  if (!line(...args)) failures++;
};

if (!aProject) {
  console.log("A 没有项目，无法构造跨租户样本（先用 A 建一个项目再跑）");
  process.exit(2);
}

check(
  "B 读取 A 的项目（按 id）",
  await asB(`projects?select=id&id=eq.${aProject.id}`),
  "blocked",
);
check(
  "B 按 workspace 读 A 的项目列表",
  await asB(`projects?select=id&workspace_id=eq.${aWorkspace}`),
  "blocked",
);
check(
  "B 更新 A 的项目名",
  await asB(`projects?id=eq.${aProject.id}`, {
    method: "PATCH",
    body: JSON.stringify({ name: "hijacked" }),
  }),
  "blocked",
);
check(
  "B 删除 A 的项目",
  await asB(`projects?id=eq.${aProject.id}`, { method: "DELETE" }),
  "blocked",
);
check(
  "B 把项目写入 A 的 workspace",
  await asB("projects", {
    method: "POST",
    body: JSON.stringify({
      workspace_id: aWorkspace,
      name: "intruder",
      created_by: "00000000-0000-0000-0000-000000000000",
    }),
  }),
  "blocked",
);

if (aCanvas) {
  check(
    "B 读取 A 的画布",
    await asB(`canvases?select=id&id=eq.${aCanvas.id}`),
    "blocked",
  );
  check(
    "B 读取 A 画布内容字段",
    await asB(`canvases?select=content&id=eq.${aCanvas.id}`),
    "blocked",
  );
}
if (aSession) {
  check(
    "B 读取 A 的会话消息",
    await asB(`chat_messages?select=id&session_id=eq.${aSession.id}`),
    "blocked",
  );
  check(
    "B 向 A 的会话写消息",
    await asB("chat_messages", {
      method: "POST",
      body: JSON.stringify({
        session_id: aSession.id,
        role: "user",
        content: "intruder",
      }),
    }),
    "blocked",
  );
}
check(
  "B 读 A 的 workspace_settings",
  await asB(`workspace_settings?select=*&workspace_id=eq.${aWorkspace}`),
  "blocked",
);
check(
  "B 读 A 的成员列表",
  await asB(`workspace_members?select=*&workspace_id=eq.${aWorkspace}`),
  "blocked",
);
check(
  "B 把自己加进 A 的 workspace",
  await asB("workspace_members", {
    method: "POST",
    body: JSON.stringify({
      workspace_id: aWorkspace,
      user_id: (await asB("profiles?select=id")).body?.[0]?.id,
      role: "owner",
    }),
  }),
  "blocked",
);
check(
  "B 读 A 的积分余额",
  await asB(`credit_balances?select=*&workspace_id=eq.${aWorkspace}`),
  "blocked",
);
check(
  "B 读 A 的 BYO 模型配置",
  await asB("user_api_configs?select=*&limit=1"),
  "blocked",
);

// Positive control: B must still see its own rows.
const own = await asB(
  `projects?select=id&workspace_id=eq.${bProjects[0]?.workspace_id ?? aWorkspace}`,
);
if (bProjects.length && !line("B 读取自己的项目（正向对照）", own, "open"))
  failures++;

console.log(
  `\n${failures === 0 ? "全部通过：跨租户读写被数据库拒绝" : `${failures} 项失败：存在数据越权`}`,
);
process.exit(failures === 0 ? 0 : 1);
