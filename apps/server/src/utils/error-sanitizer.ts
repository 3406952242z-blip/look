/**
 * 把内部错误映射成「用户能看懂的一句话」+「能用来排查的分类码」。
 *
 * 为什么要有分类码：过去所有失败都写成 run_failed，数据库里失败记录全是同一个码，
 * 看不出是模型服务挂了、数据库超时还是网络抖动——每次都得翻日志，而日志会轮转。
 * 分类码给统计和告警用，用户看到的仍然是中文短句。
 */
export type ErrorClass =
  | "provider_error"
  | "db_error"
  | "auth_error"
  | "network_error"
  | "run_aborted"
  | "timeout_error"
  | "unknown_error";

const PROVIDER_PATTERN =
  /google|vertex|openai|replicate|langchain|gaxios|undici|fetch failed|insufficient_quota|rate limit/i;
const DB_PATTERN =
  /supabase|postgres|pgmq|database|relation|column|constraint|statement timeout|deadlock|permission denied for (table|relation|schema)/i;
const AUTH_PATTERN =
  /jwt|token|unauthorized|forbidden|credential|service.account|permission denied/i;
const INFRA_PATTERN =
  /econnrefused|econnreset|etimedout|dns|socket|tls|certificate|connection terminated/i;
// 只认「整轮任务超时」这类特征，裸的 timeout 太泛：
// "postgres statement timeout" 是数据库问题，"etimedout" 是网络问题，都不该进这一类。
const TIMEOUT_PATTERN = /timed out after|aborted after|exceeded \d+ ?s|run timeout|request timeout/i;

const MESSAGES: Record<ErrorClass, string> = {
  provider_error: "AI 服务暂时不可用，请稍后重试。",
  db_error: "数据服务异常，请稍后重试。",
  auth_error: "认证失败，请刷新页面重新登录。",
  network_error: "网络连接异常，请检查网络后重试。",
  run_aborted: "请求已取消。",
  timeout_error: "这次处理超时了，可以重试，或者把任务拆小一点。",
  unknown_error: "请求处理失败，请重试。",
};

export type ClassifiedError = { code: ErrorClass; message: string; raw: string };

/** 只判定不打印，供需要自行决定日志级别的调用点使用 */
export function classifyErrorOnly(error: unknown): { code: ErrorClass; message: string } {
  const raw = error instanceof Error ? error.message : String(error);

  // 顺序有讲究：供应商/数据库这类「有具体特征」的先判定，
  // 否则一句 "401 unauthorized from provider openai" 会被当成用户登录失效。
  let code: ErrorClass;
  if (TIMEOUT_PATTERN.test(raw)) code = "timeout_error";
  else if (raw.includes("abort") || raw.includes("cancel")) code = "run_aborted";
  else if (PROVIDER_PATTERN.test(raw)) code = "provider_error";
  else if (DB_PATTERN.test(raw)) code = "db_error";
  else if (INFRA_PATTERN.test(raw)) code = "network_error";
  else if (AUTH_PATTERN.test(raw)) code = "auth_error";
  else code = "unknown_error";

  return { code, message: MESSAGES[code] };
}

export function classifyError(error: unknown): ClassifiedError {
  const raw = error instanceof Error ? error.message : String(error);
  const { code, message } = classifyErrorOnly(error);

  // 完整信息只留在服务端
  console.error(`[error-classifier] code=${code} raw=${raw}`);
  if (error instanceof Error) {
    let cause = (error as { cause?: unknown }).cause as Error | undefined;
    let depth = 0;
    while (cause && depth < 5) {
      console.error(`[error-classifier]   caused by: ${cause.message ?? String(cause)}`);
      cause = (cause as { cause?: unknown }).cause as Error | undefined;
      depth += 1;
    }
    const withResponse = error as { response?: { status?: number; data?: unknown } };
    if (withResponse.response) {
      console.error(
        `[error-classifier]   response status=${withResponse.response.status} body=${JSON.stringify(
          withResponse.response.data ?? "",
        ).slice(0, 800)}`,
      );
    }
    if (error.stack) {
      console.error(`[error-classifier]   stack: ${error.stack.split("\n").slice(0, 4).join(" | ")}`);
    }
  }

  return { code, message, raw };
}

/** 兼容旧调用点：只要用户可读文案 */
export function sanitizeErrorForClient(error: unknown): string {
  return classifyError(error).message;
}
