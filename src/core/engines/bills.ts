/**
 * Moteur BILLS (SBEE, SONEB…) : documentation/idéé.md, section 9.1.
 *
 *   apparaît → OPEN ──(solde diminue)──► PARTIAL
 *               │                          │
 *               └──(disparaît de l'API)────┴──► SETTLED ──(réapparaît)──► reopened → OPEN
 *
 * À n'appeler QU'APRÈS une synchronisation réussie : un échec d'appel n'est jamais un paiement
 * (le cas d'usage n'appelle pas le moteur dans ce cas).
 *
 * « J'ai payé » déclaré par la personne : l'API met souvent un ou deux jours à le voir. Pendant
 * USER_PAID_GRACE_DAYS, une facture déclarée payée qui figure encore chez le fournisseur reste
 * réglée, sans événement ; au-delà, elle est rouverte.
 */
import type { NormalizedDue } from "../providers/contract";
import { type EngineResult, isOpen, isoDay, type LocalDue, resultBuilder } from "./types";

export const USER_PAID_GRACE_DAYS = 7;
const DAY_MS = 86_400_000;

const statusFor = (balance: number | undefined, amount: number | undefined) =>
  balance !== undefined && amount !== undefined && balance < amount ? "PARTIAL" : "OPEN";

export function diffBills(local: readonly LocalDue[], remote: readonly NormalizedDue[], now: Date): EngineResult {
  const out = resultBuilder();
  const localById = new Map(local.map((d) => [d.externalId, d]));
  const remoteIds = new Set(remote.map((d) => d.externalId));

  for (const rd of remote) {
    const ld = localById.get(rd.externalId);
    const seen = {
      balance: rd.balance ?? null,
      amount: rd.amount ?? null,
      // Une date déjà connue n'est jamais effacée : sans elle, plus aucun rappel ne partirait.
      dueDate: rd.dueDate ?? ld?.dueDate ?? null,
      lastSeenAt: now,
      raw: rd.raw,
      ...(rd.title ? { title: rd.title } : {}),
    };

    if (!ld) {
      out.create({
        externalId: rd.externalId,
        type: rd.type,
        source: "api",
        status: statusFor(rd.balance, rd.amount),
        title: rd.title ?? null,
        amount: rd.amount ?? null,
        balance: rd.balance ?? null,
        dueDate: rd.dueDate ?? null,
        periodStart: rd.periodStart ?? null,
        periodEnd: rd.periodEnd ?? null,
        data: rd.data ?? null,
        raw: rd.raw ?? null,
      });
      out.event({
        externalId: rd.externalId,
        type: "appeared",
        before: null,
        after: { balance: rd.balance ?? null, amount: rd.amount ?? null, dueDate: isoDay(rd.dueDate) },
      });
      continue;
    }

    if (!isOpen(ld.status)) {
      const declaredRecently =
        ld.status === "SETTLED" &&
        ld.settledBy === "user" &&
        ld.settledAt !== null &&
        now.getTime() - ld.settledAt.getTime() < USER_PAID_GRACE_DAYS * DAY_MS;
      if (declaredRecently) {
        // Le fournisseur n'a pas encore enregistré le paiement : on reste discret.
        out.update(ld.externalId, { lastSeenAt: now, raw: rd.raw });
        continue;
      }
      out.update(ld.externalId, {
        ...seen,
        status: statusFor(rd.balance, rd.amount),
        settledAt: null,
        settledBy: null,
      });
      out.event({
        externalId: ld.externalId,
        type: "reopened",
        before: { status: ld.status },
        after: { balance: rd.balance ?? null },
      });
      continue;
    }

    const before = ld.balance ?? 0;
    const after = rd.balance ?? 0;
    if (after < before) {
      out.update(ld.externalId, { ...seen, status: "PARTIAL" });
      out.event({ externalId: ld.externalId, type: "partially_paid", before: { balance: before }, after: { balance: after } });
    } else {
      // Solde identique, ou en hausse (pénalité) : mise à jour silencieuse.
      out.update(ld.externalId, seen);
    }
  }

  for (const ld of local) {
    if (isOpen(ld.status) && !remoteIds.has(ld.externalId)) {
      out.update(ld.externalId, { status: "SETTLED", balance: 0, settledAt: now, settledBy: "api" });
      out.event({ externalId: ld.externalId, type: "settled", before: { balance: ld.balance }, after: { balance: 0, by: "api" } });
    }
  }
  return out.build();
}

/** « J'ai payé » : réglée par la personne (web ou WhatsApp). Sans effet si déjà réglée. */
export function settleByUser(due: LocalDue, now: Date): EngineResult {
  if (!isOpen(due.status)) return { creates: [], updates: [], events: [] };
  const out = resultBuilder();
  out.update(due.externalId, { status: "SETTLED", balance: 0, settledAt: now, settledBy: "user" });
  out.event({ externalId: due.externalId, type: "settled", before: { balance: due.balance }, after: { by: "user" } });
  return out.build();
}
