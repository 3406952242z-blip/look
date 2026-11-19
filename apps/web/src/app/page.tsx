"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";

import { FloatingNav } from "@/components/landing/floating-nav";
import { HeroSection } from "@/components/landing/hero-section";
import { TrustBar } from "@/components/landing/trust-bar";
import dynamic from "next/dynamic";

// ---------------------------------------------------------------------------
// Below-fold sections — lazy-loaded via next/dynamic to reduce initial bundle.
// Each section is its own chunk, loaded when React renders the component.
// Combined with IntersectionObserver inside motion.tsx (whileInView), these
// chunks are requested only as the user scrolls near them.
// ---------------------------------------------------------------------------

const FeatureShowcase = dynamic(
  () =>
    import("@/components/landing/feature-showcase").then(
      (m) => m.FeatureShowcase,
    ),
  { ssr: false },
);

const ShowcaseGallery = dynamic(
  () =>
    import("@/components/landing/showcase-gallery").then(
      (m) => m.ShowcaseGallery,
    ),
  { ssr: false },
);

const HowItWorks = dynamic(
  () => import("@/components/landing/how-it-works").then((m) => m.HowItWorks),
  { ssr: false },
);

const PricingPreview = dynamic(
  () =>
    import("@/components/landing/pricing-preview").then(
      (m) => m.PricingPreview,
    ),
  { ssr: false },
);

const FinalCTA = dynamic(
  () => import("@/components/landing/final-cta").then((m) => m.FinalCTA),
  { ssr: false },
);

const LandingFooter = dynamic(
  () =>
    import("@/components/landing/landing-footer").then((m) => m.LandingFooter),
  { ssr: false },
);

export default function LandingPage() {
  // 离线安装版没有账号、也没有「要不要买」这个问题：装完点图标就该在工作区里。
  // 落到营销页会让人以为这还是个网站、还得注册 —— 直接送去 /home。
  // 网页版不设 NEXT_PUBLIC_LOOK_LOCAL，营销页保持原样。
  const router = useRouter();
  const isLocalInstall = process.env.NEXT_PUBLIC_LOOK_LOCAL === "1";
  useEffect(() => {
    if (isLocalInstall) router.replace("/home");
  }, [isLocalInstall]);

  if (isLocalInstall) {
    return (
      <div className="flex min-h-screen items-center justify-center">
        <span className="text-sm text-muted-foreground">正在打开工作区…</span>
      </div>
    );
  }

  return (
    <div className="relative overflow-x-clip">
      <FloatingNav />
      <main>
        {/* Above-fold: eagerly loaded for fast LCP */}
        <HeroSection />
        <TrustBar />

        {/* Below-fold: code-split, loaded on demand */}
        <FeatureShowcase />
        <ShowcaseGallery />
        <HowItWorks />
        <PricingPreview />
        <FinalCTA />
      </main>
      <LandingFooter />
    </div>
  );
}
