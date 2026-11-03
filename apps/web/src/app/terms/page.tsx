import type { Metadata } from "next";
import Link from "next/link";

// 服务条款：只写能兑现的（许可、所有权、按现状提供、禁止用途）。
// 退款政策、SLA、责任上限需要法务确认，这里不编。

export const metadata: Metadata = {
  title: "服务条款 · Look",
  description: "Look 的使用条款：许可、内容所有权、额度与禁止用途。",
};

export default function TermsPage() {
  return (
    <main className="mx-auto max-w-3xl px-6 py-20">
      <p className="text-xs uppercase tracking-[0.22em] text-muted-foreground">
        Terms
      </p>
      <h1 className="mt-4 text-4xl font-semibold tracking-tight text-foreground">
        服务条款
      </h1>

      <section className="mt-12 border-t border-border pt-8">
        <h2 className="text-sm font-semibold text-foreground">1. 代码许可</h2>
        <p className="mt-4 text-sm leading-7 text-muted-foreground">
          本项目的源代码以 <strong className="text-foreground">MIT 协议</strong>{" "}
          发布， 全文见仓库根目录的{" "}
          <code className="rounded bg-muted px-1.5 py-0.5">LICENSE</code>。
          本项目基于 Loomic（MIT 协议，原作者 fancyboi999）二次开发。
        </p>
      </section>

      <section className="mt-12 border-t border-border pt-8">
        <h2 className="text-sm font-semibold text-foreground">
          2. 你的内容归你
        </h2>
        <p className="mt-4 text-sm leading-7 text-muted-foreground">
          你上传的素材、在画布上做的编辑与生成结果，所有权归你。我们不会拿它们做训练，
          也不会在未经你分享的情况下对外展示。请注意：AI
          生成物的可版权性在不同司法辖区 规定不一，商用前请自行确认。
        </p>
      </section>

      <section className="mt-12 border-t border-border pt-8">
        <h2 className="text-sm font-semibold text-foreground">3. 额度与计费</h2>
        <p className="mt-4 text-sm leading-7 text-muted-foreground">
          每次生成会按模型与分辨率扣减积分。积分余额与流水在应用内「额度」面板可查，
          以账本记录为准。具体的付费档位、退款与发票安排以购买时页面上的说明为准。
        </p>
      </section>

      <section className="mt-12 border-t border-border pt-8">
        <h2 className="text-sm font-semibold text-foreground">4. 按现状提供</h2>
        <p className="mt-4 text-sm leading-7 text-muted-foreground">
          本服务按「现状」提供，不承诺可用性指标（SLA）。模型供应商的可用性、输出质量与
          政策变化不由本项目控制。
        </p>
      </section>

      <section className="mt-12 border-t border-border pt-8">
        <h2 className="text-sm font-semibold text-foreground">5. 不要这么用</h2>
        <ul className="mt-4 space-y-2 text-sm leading-7 text-muted-foreground">
          <li>· 生成或传播违法、侵权、欺诈内容</li>
          <li>· 攻击、扫描或绕过本服务与其依赖的限额</li>
          <li>· 转售接口额度或把本服务当作 API 中间商</li>
        </ul>
      </section>

      <div className="mt-14 flex gap-6 text-sm">
        <Link href="/" className="text-foreground underline underline-offset-4">
          返回首页
        </Link>
        <Link
          href="/privacy"
          className="text-muted-foreground underline underline-offset-4 hover:text-foreground"
        >
          隐私说明
        </Link>
      </div>
    </main>
  );
}
