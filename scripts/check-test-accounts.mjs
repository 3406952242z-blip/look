/** Verify which test accounts actually accept the current password. */
import { readFileSync } from "node:fs";

const env = Object.fromEntries(
  readFileSync(new URL("../.env.local", import.meta.url), "utf8")
    .split(/\r?\n/)
    .map((l) => l.match(/^([A-Z0-9_]+)\s*=\s*(.*)$/))
    .filter(Boolean)
    .map((m) => [m[1], m[2].replace(/^["']|["']$/g, "")]),
);

const password = env.TEST_ACCOUNT_PASSWORD;
const accounts = ["test@loomic.dev", "demo@loomic.dev", "demo2@loomic.dev"];

for (const email of accounts) {
  const res = await fetch(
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
  const body = await res.json();
  if (res.ok) {
    // how much content this account sees, so the user knows which one to open
    const H = {
      Authorization: `Bearer ${body.access_token}`,
      accept: "application/json",
    };
    const projects = await (
      await fetch("http://127.0.0.1:8080/api/projects", { headers: H })
    )
      .json()
      .catch(() => null);
    const skills = await (
      await fetch("http://127.0.0.1:8080/api/workspaces/skills", { headers: H })
    )
      .json()
      .catch(() => null);
    const kits = await (
      await fetch("http://127.0.0.1:8080/api/brand-kits", { headers: H })
    )
      .json()
      .catch(() => null);
    const n = (x, k) =>
      Array.isArray(x) ? x.length : Array.isArray(x?.[k]) ? x[k].length : "?";
    console.log(
      `OK    ${email}  projects=${n(projects, "projects")} skills=${n(skills, "skills")} kits=${n(kits, "brandKits")}`,
    );
  } else {
    console.log(
      `FAIL  ${email}  ${body.error_code ?? ""} ${body.msg ?? body.error_description ?? ""}`.trim(),
    );
  }
}
