// SMTP account pool with rotation, daily quota and failover.
//
// Configuration (either shape works):
//   1) Pool — SMTP_ACCOUNTS as a JSON array (one object per sending account):
//      [{"host":"smtp.qq.com","port":465,"user":"a@qq.com","pass":"<auth code>","from":"look <a@qq.com>"}]
//   2) Legacy single account — SMTP_HOST / SMTP_PORT / SMTP_USER / SMTP_PASS / SMTP_FROM.
//
// Optional tuning: SMTP_DAILY_LIMIT (per account, default 40),
// SMTP_COOLDOWN_MS (after a failed send, default 10 min).
//
// Rotation picks the least-used account that is not cooling down and still
// under its daily cap, then fails over to the next candidate when a send
// throws — a broken mailbox never blocks registration while another works.
import nodemailer from "nodemailer";

export interface SmtpAccount {
  host: string;
  port: number;
  user: string;
  pass: string;
  from?: string | undefined;
}

interface AccountState {
  day: string;
  sent: number;
  failures: number;
  cooldownUntil: number;
}

const DEFAULT_DAILY_LIMIT = 40;
const DEFAULT_COOLDOWN_MS = 10 * 60_000;

const state = new Map<string, AccountState>();
let cursor = 0;

function today(): string {
  return new Date().toISOString().slice(0, 10);
}

function dailyLimit(): number {
  const raw = Number(process.env.SMTP_DAILY_LIMIT);
  return Number.isFinite(raw) && raw > 0 ? raw : DEFAULT_DAILY_LIMIT;
}

function cooldownMs(): number {
  const raw = Number(process.env.SMTP_COOLDOWN_MS);
  return Number.isFinite(raw) && raw >= 0 ? raw : DEFAULT_COOLDOWN_MS;
}

function stateFor(user: string): AccountState {
  const day = today();
  const existing = state.get(user);
  if (existing && existing.day === day) return existing;
  const fresh: AccountState = { day, sent: 0, failures: 0, cooldownUntil: 0 };
  state.set(user, fresh);
  return fresh;
}

function normalise(raw: Record<string, unknown>): SmtpAccount | null {
  const host = typeof raw.host === "string" ? raw.host.trim() : "";
  const user = typeof raw.user === "string" ? raw.user.trim() : "";
  const pass = typeof raw.pass === "string" ? raw.pass : "";
  if (!host || !user || !pass) return null;
  const port = Number(raw.port ?? 587);
  return {
    host,
    port: Number.isFinite(port) && port > 0 ? port : 587,
    user,
    pass,
    from:
      typeof raw.from === "string" && raw.from.trim()
        ? raw.from.trim()
        : undefined,
  };
}

let cached: { signature: string; accounts: SmtpAccount[] } | null = null;

/** Accounts from SMTP_ACCOUNTS, else the legacy single-account env vars. */
export function loadAccounts(): SmtpAccount[] {
  const rawPool = process.env.SMTP_ACCOUNTS?.trim() ?? "";
  const signature = [
    rawPool,
    process.env.SMTP_HOST ?? "",
    process.env.SMTP_PORT ?? "",
    process.env.SMTP_USER ?? "",
    process.env.SMTP_FROM ?? "",
  ].join("|");
  if (cached && cached.signature === signature) return cached.accounts;

  const accounts: SmtpAccount[] = [];
  if (rawPool) {
    try {
      const parsed: unknown = JSON.parse(rawPool);
      if (Array.isArray(parsed)) {
        for (const entry of parsed) {
          if (entry && typeof entry === "object") {
            const account = normalise(entry as Record<string, unknown>);
            if (account && !accounts.some((a) => a.user === account.user))
              accounts.push(account);
          }
        }
      }
    } catch (err) {
      console.error(
        "[smtp] SMTP_ACCOUNTS is not valid JSON, ignoring pool:",
        (err as Error).message,
      );
    }
  }
  if (accounts.length === 0) {
    const single = normalise({
      host: process.env.SMTP_HOST,
      port: process.env.SMTP_PORT,
      user: process.env.SMTP_USER,
      pass: process.env.SMTP_PASS,
      from: process.env.SMTP_FROM,
    });
    if (single) accounts.push(single);
  }

  cached = { signature, accounts };
  return accounts;
}

export function smtpConfigured(): boolean {
  return loadAccounts().length > 0;
}

/** Accounts that may send right now, least-used first (stable order). */
export function candidateAccounts(): SmtpAccount[] {
  const limit = dailyLimit();
  const now = Date.now();
  const usable = loadAccounts().filter((account) => {
    const s = stateFor(account.user);
    return s.cooldownUntil <= now && s.sent < limit;
  });
  if (usable.length === 0) return [];
  const offset = cursor % usable.length;
  cursor = (cursor + 1) % Math.max(usable.length, 1);
  const rotated = [...usable.slice(offset), ...usable.slice(0, offset)];
  return rotated.sort((a, b) => stateFor(a.user).sent - stateFor(b.user).sent);
}

/** Per-account sending snapshot (no credentials) for diagnostics. */
export function poolStatus(): Array<{
  user: string;
  sent: number;
  coolingDown: boolean;
}> {
  return loadAccounts().map((account) => {
    const s = stateFor(account.user);
    return {
      user: account.user,
      sent: s.sent,
      coolingDown: s.cooldownUntil > Date.now(),
    };
  });
}

function transporterFor(account: SmtpAccount) {
  return nodemailer.createTransport({
    host: account.host,
    port: account.port,
    secure: account.port === 465,
    auth: { user: account.user, pass: account.pass },
  });
}

export interface OutgoingMail {
  to: string;
  subject: string;
  html: string;
  text: string;
}

/**
 * Send through the pool: rotate to the least-used healthy account and fail
 * over on error. Throws only when every candidate failed.
 */
export async function sendViaPool(
  mail: OutgoingMail,
): Promise<{ user: string }> {
  const candidates = candidateAccounts();
  if (candidates.length === 0) {
    throw new Error(
      "no SMTP account available (all at daily limit or cooling down)",
    );
  }
  const errors: string[] = [];
  for (const account of candidates) {
    const s = stateFor(account.user);
    try {
      await transporterFor(account).sendMail({
        from: account.from || `look <${account.user}>`,
        to: mail.to,
        subject: mail.subject,
        html: mail.html,
        text: mail.text,
      });
      s.sent += 1;
      s.failures = 0;
      return { user: account.user };
    } catch (err) {
      s.failures += 1;
      s.cooldownUntil = Date.now() + cooldownMs();
      errors.push(`${account.user}: ${(err as Error).message}`);
      console.error(
        "[smtp] send failed, rotating:",
        account.user,
        (err as Error).message,
      );
    }
  }
  throw new Error(`all SMTP accounts failed — ${errors.join(" | ")}`);
}
