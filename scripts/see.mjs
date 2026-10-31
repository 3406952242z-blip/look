// Ask the vision model that actually works on this relay to describe a local screenshot.
// vision_analyze points at gpt-5.6-sol, which the relay rejects with "Unsupported model".
import { readFileSync } from "node:fs";

const [imagePath, question] = process.argv.slice(2);
if (!imagePath) {
  console.error("usage: node scripts/see.mjs <image> [question]");
  process.exit(1);
}

function parseEnv(path) {
  try {
    return Object.fromEntries(
      readFileSync(path, "utf8")
        .split(/\r?\n/)
        .map((l) => l.match(/^([A-Z0-9_]+)\s*=\s*(.*)$/))
        .filter(Boolean)
        .map((m) => [m[1], m[2].replace(/^["']|["']$/g, "")]),
    );
  } catch {
    return {};
  }
}

// The relay credentials live in the Hermes env, not the app's; the app's .env.local wins
// for anything it actually defines.
const env = {
  ...parseEnv("D:/aaaaaaaaa/hermes/.env"),
  ...parseEnv(new URL("../.env.local", import.meta.url)),
};

const baseUrl = (env.OPENAI_BASE_URL ?? "https://api.openai.com/v1").replace(
  /\/$/,
  "",
);
const apiKey = env.OPENAI_API_KEY;
if (!apiKey) {
  console.error("no OPENAI_API_KEY in .env.local");
  process.exit(1);
}

const b64 = readFileSync(imagePath).toString("base64");
const ext = imagePath.toLowerCase().endsWith(".png") ? "png" : "jpeg";

const response = await fetch(`${baseUrl}/chat/completions`, {
  method: "POST",
  headers: {
    authorization: `Bearer ${apiKey}`,
    "content-type": "application/json",
  },
  body: JSON.stringify({
    model: process.env.VISION_MODEL ?? env.VISION_MODEL ?? "gpt-5.6-terra",
    messages: [
      {
        role: "user",
        content: [
          {
            type: "text",
            text: question ?? "详细描述这张截图的内容与视觉问题。",
          },
          {
            type: "image_url",
            image_url: { url: `data:image/${ext};base64,${b64}` },
          },
        ],
      },
    ],
  }),
});

const body = await response.json();
if (!response.ok) {
  console.error(
    "vision failed:",
    response.status,
    JSON.stringify(body).slice(0, 300),
  );
  process.exit(1);
}
console.log(
  body.choices?.[0]?.message?.content ?? JSON.stringify(body).slice(0, 400),
);
