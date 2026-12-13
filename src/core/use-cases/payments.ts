/**
 * Liens de paiement `/p/[jeton]` (documentation/idéé.md, section 11.7).
 *
 * Une page publique minimale : la référence à copier, le montant, et un bouton vers le site
 * officiel du fournisseur. Sert dans les rappels WhatsApp, et pour demander à un proche de payer
 * (« Envoyer à quelqu'un pour qu'il paie »).
 *
 * - le jeton est aléatoire (≥ 128 bits) ; seule son empreinte est stockée ;
 * - la page ne montre ni le nom du titulaire, ni le nom donné au service, ni le compte Kpoda ;
 * - le lien expire (30 jours).
 */
import { track } from "../analytics";
import { isOpen } from "../engines/types";
import { NotFoundError } from "../errors";
import type { ProviderCategory } from "../providers/contract";
import { isAutomatic } from "../providers/contract";
import { enforce } from "../security";
import { requireFollow, requireReadableFollow } from "./services";
import { loadAccount } from "./sync";
import type { ServiceDeps, Via } from "./types";

export const PAYMENT_LINK_TTL_DAYS = 30;
const TOKEN_PATTERN = /^[A-Za-z0-9_-]{16,128}$/;

export async function createPaymentLink(
  deps: ServiceDeps,
  input: {
    userId: string;
    followId: string;
    dueId?: string | null;
    /** Pour l'envoyer à quelqu'un d'autre : un service reçu en partage ne se repartage pas. */
    forward?: boolean;
  },
): Promise<{ token: string; expiresAt: Date }> {
  const { account } = await (input.forward ? requireFollow : requireReadableFollow)(deps, input.userId, input.followId);
  const dueId = input.dueId ?? null;
  if (dueId) {
    const due = await deps.store.getDue(dueId);
    if (!due || due.serviceAccountId !== account.id) throw new NotFoundError(`échéance ${dueId}`);
  }
  const now = deps.now();
  await enforce(deps.rateLimits, [["paymentLinkPerUserDay", input.userId]], now);
  const token = deps.crypto.randomToken();
  const expiresAt = new Date(now.getTime() + PAYMENT_LINK_TTL_DAYS * 24 * 3600_000);
  await deps.store.createPaymentLink({ tokenHash: deps.crypto.tokenHash(token), serviceAccountId: account.id, dueId, expiresAt }, now);
  return { token, expiresAt };
}

export type PaymentInfo = {
  readonly providerCode: string;
  readonly providerLabel: string;
  readonly category: ProviderCategory;
  /** Référence à recopier sur le site officiel (services automatiques). */
  readonly reference: string | null;
  readonly dueTitle: string | null;
  readonly dueDate: Date | null;
  /** Montant à payer (solde de l'échéance, ou total des échéances ouvertes). */
  readonly amount: number;
  /** Plus rien à payer pour ce lien. */
  readonly settled: boolean;
  readonly paymentUrl: string | null;
};

/** Page publique : jeton inconnu, mal formé ou expiré → introuvable (même réponse). */
export async function openPaymentLink(deps: ServiceDeps, input: { token: string; from: Via }): Promise<PaymentInfo> {
  if (!TOKEN_PATTERN.test(input.token)) throw new NotFoundError("lien de paiement");
  const now = deps.now();
  const link = await deps.store.findPaymentLink(deps.crypto.tokenHash(input.token));
  if (!link || link.expiresAt.getTime() <= now.getTime()) throw new NotFoundError("lien de paiement");

  const { account, provider } = await loadAccount(deps, link.serviceAccountId);
  const dues = (await deps.store.listDues(account.id)).filter((d) => link.dueId === null || d.id === link.dueId);
  const open = dues.filter((d) => isOpen(d.status));
  const single = link.dueId !== null ? (dues[0] ?? null) : open.length === 1 ? (open[0] ?? null) : null;

  await track(deps.analytics, "pay_link.clicked", { provider: provider.code, from: input.from }, { source: input.from, now });
  return {
    providerCode: provider.code,
    providerLabel: provider.label,
    category: provider.category,
    reference: isAutomatic(provider) ? (account.identifiers.reference ?? null) : null,
    dueTitle: single?.title ?? null,
    dueDate: single?.dueDate ?? null,
    amount: open.reduce((sum, d) => sum + (d.balance ?? 0), 0),
    settled: open.length === 0,
    paymentUrl: provider.paymentLink?.(account.identifiers) ?? null,
  };
}
