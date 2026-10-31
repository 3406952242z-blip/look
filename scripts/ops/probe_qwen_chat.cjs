const fs = require("fs");
const env = fs.readFileSync("D:/aaaaaa/Loomic/.env.local", "utf8");
const pick = (k) =>
  (env.match(new RegExp("^" + k + "=(.*)$", "m")) || [])[1]?.trim();
const KEY = pick(["QWEN", "IMAGE", "API", "KEY"].join("_"));
const H = {
  Authorization: ["Bearer", KEY].join(" "),
  "Content-Type": "application/json",
};
const URL_ =
  "https://dashscope.aliyuncs.com/compatible-mode/v1/chat/completions";

(async () => {
  for (const model of [
    "qwen3.8-max",
    "qwen3.8-flash",
    "deepseek-v4-pro-0813",
    "kimi/kimi-k3",
    "glm-5.3",
  ]) {
    const t0 = Date.now();
    try {
      const r = await fetch(URL_, {
        method: "POST",
        headers: H,
        body: JSON.stringify({
          model,
          messages: [{ role: "user", content: "reply with one word: ok" }],
          max_tokens: 16,
        }),
      });
      const t = await r.text();
      let content = "";
      try {
        content = JSON.parse(t).choices?.[0]?.message?.content ?? "";
      } catch (e) {}
      console.log(
        model,
        "->",
        r.status,
        Date.now() - t0 + "ms",
        content.slice(0, 30) || t.slice(0, 100),
      );
    } catch (e) {
      console.log(model, "ERR", e.message);
    }
  }
})();
