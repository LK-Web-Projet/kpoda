import { Backpack, Droplet, Globe, Handshake, House, Lightbulb, type LucideIcon, Pin, Repeat, Tv } from "lucide-react";
import type { ProviderCategory } from "@/core/providers/contract";
import { cn } from "@/lib/utils";

/**
 * Pastille d'icône d'un service (charte, section 5).
 * La couleur de catégorie ne colore JAMAIS un montant ni un état : seulement cette pastille.
 */
export type ServiceCategory = ProviderCategory;

const CATEGORIES: Record<ServiceCategory, { icon: LucideIcon; label: string; className: string; emoji: string }> = {
  electricity: { icon: Lightbulb, label: "Électricité", className: "bg-cat-electricity-bg text-cat-electricity", emoji: "💡" },
  water: { icon: Droplet, label: "Eau", className: "bg-cat-water-bg text-cat-water", emoji: "💧" },
  tv: { icon: Tv, label: "Télévision", className: "bg-cat-tv-bg text-cat-tv", emoji: "📺" },
  internet: { icon: Globe, label: "Internet", className: "bg-cat-internet-bg text-cat-internet", emoji: "🌐" },
  subscription: { icon: Repeat, label: "Abonnement", className: "bg-cat-tv-bg text-cat-tv", emoji: "🔁" },
  housing: { icon: House, label: "Logement", className: "bg-cat-housing-bg text-cat-housing", emoji: "🏠" },
  school: { icon: Backpack, label: "École", className: "bg-cat-school-bg text-cat-school", emoji: "🎒" },
  other: { icon: Pin, label: "Autre", className: "bg-cat-housing-bg text-cat-housing", emoji: "📌" },
};

/** Icônes propres à certains fournisseurs (ex. la tontine, de catégorie « autre »). */
const PROVIDER_ICONS: Partial<Record<string, LucideIcon>> = { TONTINE: Handshake };

/** Icône seule d'un service, sans pastille (petites cases du calendrier). */
export function CategoryGlyph({ category, providerCode, className }: { category: ServiceCategory; providerCode?: string; className?: string }) {
  const { icon } = CATEGORIES[category];
  const Icon = (providerCode && PROVIDER_ICONS[providerCode]) || icon;
  return <Icon aria-hidden className={className} strokeWidth={2.25} />;
}

export function categoryLabel(category: ServiceCategory): string {
  return CATEGORIES[category].label;
}

export function categoryEmoji(category: ServiceCategory): string {
  return CATEGORIES[category].emoji;
}

const SIZES = {
  sm: { box: "size-9 rounded-[10px]", icon: "size-[18px]" },
  md: { box: "size-12 rounded-control", icon: "size-6" },
  lg: { box: "size-14 rounded-card", icon: "size-7" },
} as const;

export function CategoryIcon({
  category,
  providerCode,
  size = "md",
  className,
}: {
  category: ServiceCategory;
  providerCode?: string;
  size?: keyof typeof SIZES;
  className?: string;
}) {
  const { icon, className: colors } = CATEGORIES[category];
  const Icon = (providerCode && PROVIDER_ICONS[providerCode]) || icon;
  return (
    <span
      aria-hidden
      className={cn("inline-flex shrink-0 items-center justify-center", SIZES[size].box, colors, className)}
    >
      <Icon className={SIZES[size].icon} strokeWidth={2} />
    </span>
  );
}
