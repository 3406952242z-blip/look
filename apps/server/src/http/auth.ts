// POST /api/auth/signup — self-serve registration for new users.
// Uses the service-role client with email_confirm=true so users are NOT
// blocked on Supabase's shared SMTP (which often never delivers).
import type { FastifyInstance } from "fastify";
import { createAdminSupabaseClient } from "../supabase/admin.js";

interface SignupBody {
  email?: string;
  password?: string;
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export async function registerAuthRoutes(
  app: FastifyInstance,
  env: { supabaseUrl?: string; supabaseServiceRoleKey?: string },
) {
  app.post<{ Body: SignupBody }>("/api/auth/signup", async (request, reply) => {
    const email = (request.body?.email ?? "").trim().toLowerCase();
    const password = request.body?.password ?? "";

    if (!EMAIL_RE.test(email)) {
      return reply.code(400).send({ error: "请输入有效的邮箱地址" });
    }
    if (password.length < 8) {
      return reply.code(400).send({ error: "密码至少 8 位" });
    }
    if (!env.supabaseUrl || !env.supabaseServiceRoleKey) {
      return reply.code(500).send({ error: "服务端配置缺失" });
    }

    try {
      const admin = createAdminSupabaseClient({
        supabaseUrl: env.supabaseUrl,
        supabaseServiceRoleKey: env.supabaseServiceRoleKey,
      });
      const { data, error } = await admin.auth.admin.createUser({
        email,
        password,
        email_confirm: true, // skip the email-verification dead end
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
  });
}
