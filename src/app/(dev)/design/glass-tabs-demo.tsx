"use client";

/** Barre iPhone sur /design : mêmes onglets, mais les liens restent sur la page (?onglet=…). */
import { useSearchParams } from "next/navigation";
import { APP_NAV } from "@/components/kpoda/app-nav";
import { GlassTabs } from "@/components/kpoda/glass-tabs";

const TABS = APP_NAV.filter((item) => !item.primary).map((item, index) => ({ ...item, href: `/design?onglet=${index}#barre-iphone` }));

export function GlassTabsDemo() {
  const value = Number(useSearchParams().get("onglet") ?? 0);
  const current = Number.isInteger(value) && value >= 0 && value < TABS.length ? value : 0;
  return (
    <div className="rounded-card bg-linear-to-br from-primary/70 via-amber-300 to-emerald-400 p-4">
      <div className="flex">
        <GlassTabs tabs={TABS} current={current} focusClass="outline-none focus-visible:ring-3 focus-visible:ring-ring/50" />
      </div>
    </div>
  );
}
