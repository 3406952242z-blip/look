import { beforeEach, describe, expect, it, vi } from "vitest";

// 这些用例都卡在 freshPool() 的 vi.resetModules() + 动态 import 上，业务逻辑
// 本身没有任何 sleep（冷却用时间戳比较，不阻塞）。vitest 并行 worker 高负载时
// （实测 collect 阶段能到 300s）模块重载偶发超过默认 5s，会把一件纯 CPU 的
// 事情报成「Test timed out」。放宽到 15s，不改任何断言。
vi.setConfig({ testTimeout: 15_000 });

const sendMail = vi.fn();

vi.mock("nodemailer", () => ({
  default: {
    createTransport: (options: { auth: { user: string } }) => ({
      sendMail: (mail: unknown) => sendMail(options.auth.user, mail),
    }),
  },
}));

async function freshPool() {
  vi.resetModules();
  return import("./smtp-pool.js");
}

const TWO = JSON.stringify([
  {
    host: "smtp.qq.com",
    port: 465,
    user: "a@qq.com",
    pass: "x",
    from: "look <a@qq.com>",
  },
  { host: "smtp.163.com", port: 465, user: "b@163.com", pass: "y" },
]);

const MAIL = {
  to: "user@example.com",
  subject: "hi",
  html: "<p>hi</p>",
  text: "hi",
};

beforeEach(() => {
  vi.unstubAllEnvs();
  sendMail.mockReset();
  sendMail.mockResolvedValue({});
});

describe("smtp pool configuration", () => {
  it("reads the JSON pool and ignores duplicate users", async () => {
    vi.stubEnv("SMTP_ACCOUNTS", TWO);
    const pool = await freshPool();
    const accounts = pool.loadAccounts();
    expect(accounts.map((a) => a.user)).toEqual(["a@qq.com", "b@163.com"]);
    expect(accounts[0]?.port).toBe(465);
    expect(pool.smtpConfigured()).toBe(true);
  });

  it("falls back to the legacy single-account env vars", async () => {
    vi.stubEnv("SMTP_ACCOUNTS", "");
    vi.stubEnv("SMTP_HOST", "smtp.qq.com");
    vi.stubEnv("SMTP_USER", "legacy@qq.com");
    vi.stubEnv("SMTP_PASS", "z");
    const pool = await freshPool();
    expect(pool.loadAccounts().map((a) => a.user)).toEqual(["legacy@qq.com"]);
  });

  it("reports not configured when nothing is set", async () => {
    vi.stubEnv("SMTP_ACCOUNTS", "");
    vi.stubEnv("SMTP_HOST", "");
    const pool = await freshPool();
    expect(pool.smtpConfigured()).toBe(false);
    await expect(pool.sendViaPool(MAIL)).rejects.toThrow(
      /no SMTP account available/,
    );
  });
});

describe("smtp pool rotation", () => {
  it("prefers the least-used account", async () => {
    vi.stubEnv("SMTP_ACCOUNTS", TWO);
    const pool = await freshPool();
    await pool.sendViaPool(MAIL);
    await pool.sendViaPool(MAIL);
    const status = pool.poolStatus();
    expect(status.reduce((sum, s) => sum + s.sent, 0)).toBe(2);
    expect(Math.max(...status.map((s) => s.sent))).toBe(1);
  });

  it("fails over to the next account when a send throws", async () => {
    vi.stubEnv("SMTP_ACCOUNTS", TWO);
    const pool = await freshPool();
    sendMail.mockImplementation(async (user: string) => {
      if (user === "a@qq.com") throw new Error("535 auth rejected");
      return {};
    });
    const result = await pool.sendViaPool(MAIL);
    expect(result.user).toBe("b@163.com");
    const status = pool.poolStatus();
    expect(status.find((s) => s.user === "a@qq.com")?.coolingDown).toBe(true);
  });

  it("gives up when every account fails", async () => {
    vi.stubEnv("SMTP_ACCOUNTS", TWO);
    const pool = await freshPool();
    sendMail.mockRejectedValue(new Error("network down"));
    await expect(pool.sendViaPool(MAIL)).rejects.toThrow(
      /all SMTP accounts failed/,
    );
  });

  it("honours the daily cap per account", async () => {
    vi.stubEnv("SMTP_ACCOUNTS", TWO);
    vi.stubEnv("SMTP_DAILY_LIMIT", "2");
    const pool = await freshPool();
    const users: string[] = [];
    for (let i = 0; i < 4; i++) users.push((await pool.sendViaPool(MAIL)).user);
    expect(users.filter((u) => u === "a@qq.com")).toHaveLength(2);
    expect(users.filter((u) => u === "b@163.com")).toHaveLength(2);
    await expect(pool.sendViaPool(MAIL)).rejects.toThrow(
      /no SMTP account available/,
    );
  });
});
