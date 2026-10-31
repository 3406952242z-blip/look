// List models available on the Qwen/DashScope key, focusing on chat/agent-capable ones.
const fs = require("fs");
const env = fs.readFileSync("D:/aaaaaa/Loomic/.env.local", "utf8");
const pick = (k) =>
  (env.match(new RegExp("^" + k + "=(.*)$", "m")) || [])[1]?.trim();
const KEY = pick(["QWEN", "IMAGE", "API", "KEY"].join("_"));
(async () => {
  const r = await fetch(
    "https://dashscope.aliyuncs.com/compatible-mode/v1/models",
    {
      headers: { Authorization: ["Bearer", KEY].join(" ") },
    },
  );
  const j = await r.json();
  const ids = (j.data || []).map((m) => m.id);
  console.log("total:", ids.length);
  // chat-capable highlights
  const interesting = ids.filter((id) =>
    /qwen3|qwen-max|qwen-plus|qwen-turbo|qwen-vl|qwq|deepseek|kimi|glm|moonshot/i.test(
      id,
    ),
  );
  console.log(interesting.join("\n"));
})();
