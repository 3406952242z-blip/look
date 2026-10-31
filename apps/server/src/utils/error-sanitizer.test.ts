import { describe, expect, it } from "vitest";

import { classifyErrorOnly } from "./error-sanitizer.js";

describe("classifyErrorOnly", () => {
  it("把供应商错误、数据库错误、网络错误分开", () => {
    expect(
      classifyErrorOnly(new Error("401 unauthorized from provider openai"))
        .code,
    ).toBe("provider_error");
    expect(
      classifyErrorOnly(new Error("postgres error: statement timeout")).code,
    ).toBe("db_error");
    expect(classifyErrorOnly(new Error("read ECONNRESET")).code).toBe(
      "network_error",
    );
  });

  it("超时和取消单独成码，不再混进 unknown", () => {
    expect(
      classifyErrorOnly(
        new Error("Agent run timed out after 900s and was aborted."),
      ).code,
    ).toBe("timeout_error");
    expect(classifyErrorOnly(new Error("request cancelled by user")).code).toBe(
      "run_aborted",
    );
  });

  it("认不出来的错误仍有可读文案，不把堆栈丢给用户", () => {
    const result = classifyErrorOnly(new Error("something odd happened"));
    expect(result.code).toBe("unknown_error");
    expect(result.message).toBe("请求处理失败，请重试。");
    expect(result.message).not.toContain("something odd");
  });
});
