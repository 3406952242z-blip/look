// Storage isolation probe for the private workspace-assets bucket.
// 1. anon cannot read an object URL; 2. a signed URL works;
// 3. another tenant's JWT cannot download it through the storage API.
const SUPA = process.env.NEXT_PUBLIC_SUPABASE_URL.replace(/\/$/, "");
const ANON =
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || process.env.SUPABASE_ANON_KEY;
const KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;

const login = async (email, password) => {
  const r = await fetch(`${SUPA}/auth/v1/token?grant_type=password`, {
    method: "POST",
    headers: { apikey: ANON, "Content-Type": "application/json" },
    body: JSON.stringify({ email, password }),
  });
  return (await r.json()).access_token;
};

const tokenB = await login(
  process.env.TENANT_B_EMAIL,
  process.env.TENANT_B_PASSWORD,
);

// A's workspace id via service role. NB: the probe must live in the *other*
// tenant's workspace, otherwise the "attacker" is the legitimate owner.
const ws = await (
  await fetch(
    `${SUPA}/rest/v1/workspaces?select=id,name&name=like.*test*&limit=1`,
    {
      headers: { apikey: KEY, Authorization: `Bearer ${KEY}` },
    },
  )
).json();
const workspaceId = ws[0]?.id;
if (!workspaceId) throw new Error("no workspace found");

const objectPath = `${workspaceId}/probe-isolation.txt`;
const body = "tenant isolation probe";

const up = await fetch(
  `${SUPA}/storage/v1/object/workspace-assets/${objectPath}`,
  {
    method: "POST",
    headers: {
      apikey: KEY,
      Authorization: `Bearer ${KEY}`,
      "Content-Type": "text/plain",
      "x-upsert": "true",
    },
    body,
  },
);
console.log(`service-role upload            -> ${up.status}`);

const publicUrl = `${SUPA}/storage/v1/object/public/workspace-assets/${objectPath}`;
const anonRead = await fetch(publicUrl);
console.log(
  `匿名 public URL 读取            -> ${anonRead.status} ${anonRead.status >= 400 ? "(被拒，正确)" : "(仍然可读！)"}`,
);

const unsignedApi = await fetch(
  `${SUPA}/storage/v1/object/workspace-assets/${objectPath}`,
  { headers: { apikey: ANON } },
);
console.log(`无 token 走 storage API         -> ${unsignedApi.status}`);

const signedRes = await fetch(
  `${SUPA}/storage/v1/object/sign/workspace-assets/${objectPath}`,
  {
    method: "POST",
    headers: {
      apikey: KEY,
      Authorization: `Bearer ${KEY}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ expiresIn: 3600 }),
  },
);
const signedJson = await signedRes.json();
console.log(`service-role 签发 URL           -> ${signedRes.status}`);
if (signedJson.signedURL || signedJson.signedUrl) {
  const rel = signedJson.signedURL ?? signedJson.signedUrl;
  const url = rel.startsWith("http") ? rel : `${SUPA}/storage/v1${rel}`;
  const r = await fetch(url);
  console.log(
    `签名 URL 读取                   -> ${r.status} ${r.status === 200 ? "(可读，正确)" : ""}`,
  );
}

// Cross tenant: B's token against A's object (RLS on storage.objects)
const asB = await fetch(
  `${SUPA}/storage/v1/object/authenticated/workspace-assets/${objectPath}`,
  {
    headers: { apikey: ANON, Authorization: `Bearer ${tokenB}` },
  },
);
console.log(
  `B 租户直接下载 A 的对象          -> ${asB.status} ${asB.status >= 400 ? "(被拒，正确)" : "(越权！)"}`,
);

const listB = await fetch(`${SUPA}/storage/v1/object/list/workspace-assets`, {
  method: "POST",
  headers: {
    apikey: ANON,
    Authorization: `Bearer ${tokenB}`,
    "Content-Type": "application/json",
  },
  body: JSON.stringify({ prefix: workspaceId, limit: 10 }),
});
const listed = await listB.json();
console.log(
  `B 租户列举 A 的目录             -> ${listB.status} rows=${Array.isArray(listed) ? listed.length : "?"}`,
);

await fetch(`${SUPA}/storage/v1/object/workspace-assets/${objectPath}`, {
  method: "DELETE",
  headers: { apikey: KEY, Authorization: `Bearer ${KEY}` },
});
console.log("清理: 删除探针对象");
