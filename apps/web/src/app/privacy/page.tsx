import type { Metadata } from "next";
import Link from "next/link";

// 这一页只写「代码里确实是这么做的」，不写没落地的承诺。
// 涉及法务定稿的条款（保留期、跨境、代理主体）留白，等确认后再补。

export const metadata: Metadata = {
  title: "隐私说明 · Look",
  description: "Look 会保存哪些数据、数据流向哪里。",
};

export default function PrivacyPage() {
  return (
    <main className="mx-auto max-w-3xl px-6 py-20">
      <p className="text-xs uppercase tracking-[0.22em] text-muted-foreground">
        Privacy
      </p>
      <h1 className="mt-4 text-4xl font-semibold tracking-tight text-foreground">
        隐私说明
      </h1>
      <p className="mt-6 text-sm leading-7 text-muted-foreground">
        下面写的是这套代码实际做的事，不是法务模板。如果你是自建部署，数据全部落在
        <strong className="text-foreground">你自己配置的 Supabase 项目</strong>
        里，运维方就是你本人。
      </p>

      <section className="mt-12 border-t border-border pt-8">
        <h2 className="text-sm font-semibold text-foreground">1. 保存了什么</h2>
        <ul className="mt-4 space-y-3 text-sm leading-7 text-muted-foreground">
          <li>
            · <span className="text-foreground">账号</span>
            ：邮箱地址与密码。密码由 Supabase Auth
            保管并加盐哈希，服务端不接触明文。
          </li>
          <li>
            · <span className="text-foreground">你产出的内容</span>
            ：项目、画布、上传的素材、 AI 生成的图片与视频，存放在本部署连接的
            Supabase（PostgreSQL 与 Storage）。
          </li>
          <li>
            · <span className="text-foreground">账务</span>
            ：积分余额与每一笔扣减/充值流水， 用于对账。
          </li>
          <li>
            · <span className="text-foreground">浏览器本地</span>
            ：登录令牌与语言偏好保存在 localStorage（键名{" "}
            <code className="rounded bg-muted px-1.5 py-0.5">
              sb-*-auth-token
            </code>
            、
            <code className="rounded bg-muted px-1.5 py-0.5">look_locale</code>
            ），清除浏览器数据即可删除。
          </li>
        </ul>
      </section>

      <section className="mt-12 border-t border-border pt-8">
        <h2 className="text-sm font-semibold text-foreground">
          2. 数据流向哪里
        </h2>
        <ul className="mt-4 space-y-3 text-sm leading-7 text-muted-foreground">
          <li>
            · <span className="text-foreground">模型供应商</span>
            ：当你发起生成，提示词、
            参考图与对话上下文会发送到你为这个部署配置的供应商（例如
            OpenAI、Google、
            通义千问等）。这些数据同时受该供应商自己的条款约束。
          </li>
          <li>
            · <span className="text-foreground">分享</span>
            ：只有你主动创建的分享链接会被匿名访问；
            未分享的内容需要登录才能看到。
          </li>
          <li>
            · <span className="text-foreground">没有第三方统计</span>
            ：代码里没有接入 Google Analytics、PostHog、Sentry、Umami
            之类的埋点或错误上报脚本。
          </li>
        </ul>
      </section>

      <section className="mt-12 border-t border-border pt-8">
        <h2 className="text-sm font-semibold text-foreground">3. 你的选择</h2>
        <p className="mt-4 text-sm leading-7 text-muted-foreground">
          删除项目会删除数据库中的对应记录；如需连同存储中的文件一起清除，请联系部署方。
          如果你不是部署方（例如在使用别人搭好的实例），请向该实例的运营者提出删除请求。
        </p>
      </section>

      <section className="mt-12 border-t border-border pt-8">
        <h2 className="text-sm font-semibold text-foreground">4. 待补充</h2>
        <p className="mt-4 text-sm leading-7 text-muted-foreground">
          数据保留期限、跨境传输安排、运营主体与联系方式尚未确定，确定后会更新到本页。
        </p>
      </section>

      <div className="mt-14 flex gap-6 text-sm">
        <Link href="/" className="text-foreground underline underline-offset-4">
          返回首页
        </Link>
        <Link
          href="/terms"
          className="text-muted-foreground underline underline-offset-4 hover:text-foreground"
        >
          服务条款
        </Link>
      </div>
    </main>
  );
}
