/** Real smoke probe for connector CRUD and public-page research.
 * Usage: node scripts/probe-research.mjs [baseUrl] [email] [password]
 * Password is read from .env.local when omitted; never print it.
 */
import { readFileSync } from "node:fs";

function envFile(path) {
  const values = {};
  for (const line of readFileSync(path, "utf8").split(/\r?\n/)) {
    const match = line.match(/^([A-Z0-9_]+)\s*=\s*(.*)$/);
    if (match) values[match[1]] = match[2].replace(/^["']|["']$/g, "");
  }
  return values;
}
const env = envFile(
  new URL("../.env.local", import.meta.url).pathname.replace(
    /^\/([A-Za-z]:)/,
    "$1",
  ),
);
const base = (process.argv[2] ?? "http://127.0.0.1:8080").replace(/\/$/, "");
const email = process.argv[3] ?? env.TEST_ACCOUNT_EMAIL ?? "test@loomic.dev";
const password = process.argv[4] ?? env.TEST_ACCOUNT_PASSWORD;
if (!password)
  throw new Error("Set TEST_ACCOUNT_PASSWORD or pass the password as argv[4].");
const login = await fetch(
  `${env.NEXT_PUBLIC_SUPABASE_URL}/auth/v1/token?grant_type=password`,
  {
    method: "POST",
    headers: {
      apikey: env.NEXT_PUBLIC_SUPABASE_ANON_KEY,
      "content-type": "application/json",
    },
    body: JSON.stringify({ email, password }),
  },
);
const session = await login.json();
if (!login.ok) throw new Error(`login failed ${login.status}`);
const headers = {
  authorization: `Bearer ${session.access_token}`,
  accept: "application/json",
};
async function call(method, path, body) {
  const response = await fetch(`${base}${path}`, {
    method,
    headers: body
      ? { ...headers, "content-type": "application/json" }
      : headers,
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await response.text();
  let json = null;
  try {
    json = JSON.parse(text);
  } catch {}
  console.log(`${method} ${path} -> ${response.status}`);
  if (!response.ok) console.log(text.slice(0, 240));
  return { response, json };
}
const publicUrl =
  process.env.RESEARCH_PROBE_URL ??
  "https://www.w3.org/Provider/Style/dummy.html";
const listed = await call("GET", "/api/connectors");
const created = await call("POST", "/api/connectors", {
  name: "Probe public page",
  url: publicUrl,
  kind: "web",
});
const connectorId = created.json?.connector?.id;
if (!connectorId) throw new Error("connector create returned no id");
await call("POST", `/api/connectors/${connectorId}/test`);
const projects = await call("GET", "/api/projects");
const projectId = projects.json?.projects?.[0]?.id;
const research = await call("POST", "/api/design-research", {
  query: "public web page",
  sources: [publicUrl],
  maxResults: 1,
  ...(projectId ? { projectId } : {}),
});
if (
  research.response.status !== 200 ||
  research.json?.report?.results?.[0]?.sourceUrl !==
    new URL(publicUrl).toString()
)
  throw new Error("public research did not return the fetched source URL");
if (projectId) {
  const reports = await call(
    "GET",
    `/api/projects/${projectId}/research-reports`,
  );
  const reportId = research.json?.report?.savedReportId;
  if (!reportId || !reports.json?.reports?.some((item) => item.id === reportId))
    throw new Error("saved report was not readable from the project");
  await call("DELETE", `/api/research-reports/${reportId}`);
}
await call("DELETE", `/api/connectors/${connectorId}`);
const after = await call("GET", "/api/connectors");
if (after.json?.connectors?.some((item) => item.id === connectorId))
  throw new Error("connector still exists after delete");
console.log("PASS connector CRUD + public research");
