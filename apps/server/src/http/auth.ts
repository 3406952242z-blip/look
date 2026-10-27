// POST /api/auth/send-code — email verification code for registration.
// POST /api/auth/signup — self-serve registration; requires a verified code.
//
// Codes are stored in public.email_verification_codes (RLS locked, server
// only). Delivery uses any Open-SMTP relay configured via env:
//   SMTP_HOST, SMTP_PORT (465 w/ secure, else 587), SMTP_USER, SMTP_PASS,
//   SMTP_FROM (optional, defaults to SMTP_USER).
// Without SMTP configured the send endpoint refuses with 503 — except when
// EMAIL_CODE_DEV=true, which prints the code to the server log for local
// testing only.
import type { FastifyInstance } from "fastify";
import nodemailer from "nodemailer";
import { createAdminSupabaseClient } from "../supabase/admin.js";

interface SignupBody {
  email?: string;
  password?: string;
  code?: string;
}

interface SendCodeBody {
  email?: string;
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** email_verification_codes is not in the generated Database types yet. */
type AnyAdmin = { from: (table: string) => any };
const evc = (admin: unknown) => (admin as AnyAdmin).from("email_verification_codes");

function smtpConfigured() {
  return Boolean(process.env.SMTP_HOST && process.env.SMTP_USER && process.env.SMTP_PASS);
}

async function sendVerificationEmail(to: string, code: string) {
  const port = Number(process.env.SMTP_PORT || 587);
  const transporter = nodemailer.createTransport({
    host: process.env.SMTP_HOST as string,
    port,
    secure: port === 465,
    auth: {
      user: process.env.SMTP_USER as string,
      pass: process.env.SMTP_PASS as string,
    },
  });
  await (transporter as unknown as { sendMail: (o: Record<string, unknown>) => Promise<unknown> }).sendMail({
    // display name only — the address itself must be the authorized SMTP
    // account (QQ rejects any other From address).
    from: process.env.SMTP_FROM || `look <${process.env.SMTP_USER}>`,
    to,
    subject: `【look】注册验证码 ${code}`,
    html: `
      <div style="font-family:sans-serif;max-width:360px;margin:0 auto;padding:24px;border:1px solid #eee;border-radius:12px">
        <p style="color:#666;font-size:13px">你正在注册 look 账号，验证码 10 分钟内有效：</p>
        <p style="font-size:32px;font-weight:700;letter-spacing:8px;color:#111;margin:16px 0">${code}</p>
        <p style="color:#999;font-size:12px">如非本人操作，请忽略本邮件。</p>
      </div>`,
    text: `look 注册验证码：${code}（10 分钟内有效）`,
  });
}

export async function registerAuthRoutes(
  app: FastifyInstance,
  env: { supabaseUrl?: string; supabaseServiceRoleKey?: string },
) {
  // ── 发送验证码 ────────────────────────────────────────────────────────
  app.post<{ Body: SendCodeBody }>(
    "/api/auth/send-code",
    async (request, reply) => {
      const email = (request.body?.email ?? "").trim().toLowerCase();
      if (!EMAIL_RE.test(email)) {
        return reply.code(400).send({ error: "请输入有效的邮箱地址" });
      }
      if (!env.supabaseUrl || !env.supabaseServiceRoleKey) {
        return reply.code(500).send({ error: "服务端配置缺失" });
      }
      const admin = createAdminSupabaseClient({
        supabaseUrl: env.supabaseUrl,
        supabaseServiceRoleKey: env.supabaseServiceRoleKey,
      });
      try {
        // rate limit: one code per email per 60s
        const { data: recent } = await evc(admin)
          .select("id, created_at")
          .eq("email", email)
          .order("created_at", { ascending: false })
          .limit(1);
        if (recent?.[0]) {
          const age = Date.now() - new Date(recent[0].created_at).getTime();
          if (age < 60_000) {
            return reply
              .code(429)
              .send({ error: `发送太频繁，请 ${Math.ceil((60_000 - age) / 1000)} 秒后再试` });
          }
        }
        const code = String(Math.floor(100000 + Math.random() * 900000));
        const expiresAt = new Date(Date.now() + 10 * 60_000).toISOString();
        const { error: insertError } = await evc(admin)
          .insert({ email, code, expires_at: expiresAt });
        if (insertError) {
          console.error("[auth] code insert failed:", insertError.message);
          return reply.code(500).send({ error: "生成验证码失败" });
        }
        if (smtpConfigured()) {
          await sendVerificationEmail(email, code);
        } else if (process.env.EMAIL_CODE_DEV === "true") {
          console.warn(`[auth][DEV] verification code for ${email}: ${code}`);
        } else {
          return reply
            .code(503)
            .send({ error: "邮件服务未配置，请联系管理员" });
        }
        return reply.code(200).send({ ok: true });
      } catch (err) {
        console.error("[auth] send-code error:", err);
        return reply.code(500).send({ error: "发送失败，请稍后再试" });
      }
    },
  );

  // ── 注册（需要验证码）────────────────────────────────────────────────
  app.post<{ Body: SignupBody }>(
    "/api/auth/signup",
    async (request, reply) => {
      const email = (request.body?.email ?? "").trim().toLowerCase();
      const password = request.body?.password ?? "";
      const code = (request.body?.code ?? "").trim();

      if (!EMAIL_RE.test(email)) {
        return reply.code(400).send({ error: "请输入有效的邮箱地址" });
      }
      if (password.length < 8) {
        return reply.code(400).send({ error: "密码至少 8 位" });
      }
      if (!/^\d{6}$/.test(code)) {
        return reply.code(400).send({ error: "请输入 6 位验证码" });
      }
      if (!env.supabaseUrl || !env.supabaseServiceRoleKey) {
        return reply.code(500).send({ error: "服务端配置缺失" });
      }

      const admin = createAdminSupabaseClient({
        supabaseUrl: env.supabaseUrl,
        supabaseServiceRoleKey: env.supabaseServiceRoleKey,
      });
      try {
        // ── verify the code (latest for this email) ──
        const { data: codes } = await evc(admin)
          .select("id, code, attempts, expires_at")
          .eq("email", email)
          .order("created_at", { ascending: false })
          .limit(1);
        const record = codes?.[0];
        if (!record) {
          return reply.code(400).send({ error: "验证码已失效，请重新获取" });
        }
        if (record.attempts >= 5) {
          await evc(admin).delete().eq("id", record.id);
          return reply.code(400).send({ error: "尝试次数过多，请重新获取验证码" });
        }
        if (new Date(record.expires_at).getTime() < Date.now()) {
          await evc(admin).delete().eq("id", record.id);
          return reply.code(400).send({ error: "验证码已过期，请重新获取" });
        }
        if (record.code !== code) {
          await evc(admin)
            .update({ attempts: record.attempts + 1 })
            .eq("id", record.id);
          return reply.code(400).send({ error: "验证码不正确" });
        }
        // code consumed
        await evc(admin).delete().eq("id", record.id);

        const { data, error } = await admin.auth.admin.createUser({
          email,
          password,
          email_confirm: true, // code already proved ownership
        });
        if (error) {
          const msg = error.message.toLowerCase();
          if (msg.includes("already") || msg.includes("exists")) {
            return reply.code(409).send({ error: "该邮箱已注册，请直接登录" });
          }
          console.error("[auth] signup failed:", error.message);
          return reply.code(400).send({ error: "注册失败，请稍后再试" });
        }
        if (!data.user) {
          return reply.code(500).send({ error: "注册失败" });
        }
        console.log("[auth] user registered:", data.user.id, email);
        return reply.code(201).send({ ok: true });
      } catch (err) {
        console.error("[auth] signup error:", err);
        return reply.code(500).send({ error: "注册失败，请稍后再试" });
      }
    },
  );
}
