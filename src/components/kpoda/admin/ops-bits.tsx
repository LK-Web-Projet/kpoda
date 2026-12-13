/**
 * Petits éléments des pages d'exploitation du back-office : santé, statut, état du worker.
 */
import Link from "next/link";
import type { ReactNode } from "react";
import { Chip, type ChipTone } from "@/components/kpoda/admin/customer-bits";
import { formatAdminDateTime } from "@/components/kpoda/admin/format";
import { Input } from "@/components/ui/input";
import type { ProviderHealth, ProviderStatusValue, WorkerState } from "@/core/ops";
import { AUDIT_ACTION_LABELS } from "@/core/staff/team";
import { cn } from "@/lib/utils";

export const PROVIDER_STATUS: Record<ProviderStatusValue, { label: string; tone: ChipTone }> = {
  ACTIVE: { label: "Proposé à tous", tone: "ok" },
  BETA: { label: "Testeurs seulement", tone: "soon" },
  DISABLED: { label: "Arrêté", tone: "late" },
};

const HEALTH: Record<ProviderHealth, { label: string; tone: ChipTone }> = {
  ok: { label: "Fonctionne", tone: "ok" },
  degraded: { label: "En difficulté", tone: "late" },
  unknown: { label: "Aucune vérification", tone: "neutral" },
};

export function HealthChip({ health }: { health: ProviderHealth }) {
  return <Chip tone={HEALTH[health].tone}>{HEALTH[health].label}</Chip>;
}

export function WorkerChip({ worker }: { worker: WorkerState }) {
  if (worker.by === "alarm") return <Chip tone="ok">Réveil automatique</Chip>;
  if (worker.status === "running") return <Chip tone="ok">En marche</Chip>;
  if (worker.status === "never") return <Chip tone="late">Jamais lancé</Chip>;
  return <Chip tone="late">Arrêté</Chip>;
}

export function lastSeen(worker: WorkerState): string {
  return worker.lastActivityAt ? `Dernière activité : ${formatAdminDateTime(worker.lastActivityAt)}.` : "Aucune activité enregistrée.";
}

/** Sujet d'une alerte à l'équipe (src/jobs/handlers, src/core/automation/watch.ts) en français. */
export function alertLabel(key: string): string {
  const [kind, code] = key.split(":");
  if (kind === "provider") return `${code} en panne`;
  if (kind === "format") return `${code}, dates illisibles`;
  if (kind === "breaker") return `${code}, messages « réglée » retenus`;
  if (key === "support:sla") return "clients sans réponse";
  return (AUDIT_ACTION_LABELS as Record<string, string>)[key]?.toLowerCase() ?? key;
}

/** Filtre en pastille (lien). */
export function FilterLink({ href, active, children }: { href: string; active: boolean; children: ReactNode }) {
  return (
    <Link
      href={href}
      prefetch={false}
      aria-current={active ? "page" : undefined}
      className={cn(
        "inline-flex min-h-10 items-center gap-2 rounded-full border px-4 text-[0.9375rem] font-semibold outline-none focus-visible:ring-3 focus-visible:ring-ring/50",
        active ? "border-primary bg-primary text-primary-foreground" : "border-border bg-card hover:bg-muted/40",
      )}
    >
      {children}
    </Link>
  );
}

/** Motif d'une action sensible, gardé dans le journal d'audit. */
export function ReasonField({ id, required = true, label = "Motif" }: { id: string; required?: boolean; label?: string }) {
  return (
    <div className="flex flex-col gap-1">
      <label htmlFor={id} className="text-sm font-semibold">
        {label}
      </label>
      <Input id={id} name="reason" required={required} minLength={5} maxLength={500} autoComplete="off" className="h-10" />
    </div>
  );
}
