"use server";

/**
 * Actions des services suivis (documentation/idéé.md, section 12.5) : ajouter (vérifier puis
 * confirmer), actualiser, « J'ai payé », renommer, sourdine, ne plus suivre, afficher le
 * titulaire (bouton « œil »), lien de paiement à partager.
 *
 * Toutes passent par memberSession() puis par un cas d'usage du noyau, qui vérifie que le
 * suivi ou l'échéance appartient bien à la personne.
 */
import { refresh } from "next/cache";
import { redirect } from "next/navigation";
import { ProviderFormatError, ProviderUnavailableError } from "@/core/errors";
import { formatFcfa, formatFullDate } from "@/core/format";
import { isAutomatic } from "@/core/providers/contract";
import { findProvider } from "@/core/providers/registry";
import {
  addService,
  createPaymentLink,
  markDuePaid,
  previewService,
  refreshAccount,
  refreshStaleAccounts,
  revealHolderName,
  unfollowService,
  updateFollow,
} from "@/core/use-cases";
import { getConfig } from "@/lib/config";
import { serviceDeps } from "@/server/services/deps";
import { type ActionState, idFrom, memberSession, text, toActionState } from "./helpers";

// ───────────────────────────── Ajouter un service ─────────────────────────────

export type PreviewView = {
  readonly holderNameMasked: string | null;
  readonly total: string;
  readonly count: number;
  readonly dues: ReadonlyArray<{ title: string; balance: string | null; dueDate: string | null }>;
  /** Abonnement : « 1er janvier 2027 », « Start · 50Mb/s », connexion active ou non. */
  readonly subscription: { readonly endDate: string; readonly formula: string | null; readonly active: boolean | null; readonly price: string | null } | null;
};

export type AddServiceState =
  | null
  | {
      readonly step: "form";
      readonly values: Readonly<Record<string, string>>;
      readonly error?: string;
      readonly field?: string;
    }
  | { readonly step: "confirm"; readonly values: Readonly<Record<string, string>>; readonly preview: PreviewView }
  /** Fournisseur injoignable : on peut ajouter quand même, la vérification se fera plus tard. */
  | { readonly step: "unavailable"; readonly values: Readonly<Record<string, string>>; readonly message: string };

const SCHEDULE_FIELDS = ["amount", "frequency", "firstDueDate", "endsAt"] as const;

/** Les valeurs saisies, pour réafficher le formulaire sans rien perdre. */
function formValues(formData: FormData, keys: readonly string[]): Record<string, string> {
  return Object.fromEntries(keys.flatMap((k) => (typeof formData.get(k) === "string" ? [[k, text(formData, k, 200) ?? ""]] : [])));
}

function parseAmountField(value: string | undefined): number | null {
  if (!value || value.trim() === "") return null;
  const digits = value.replace(/[\s  .]/g, "").replace(/f(cfa)?$/i, "");
  return /^\d{1,12}$/.test(digits) ? Number(digits) : Number.NaN;
}

/**
 * Un seul formulaire, trois boutons : « Vérifier » (aperçu sans rien enregistrer),
 * « Oui, ajouter » (enregistre), « Corriger » (retour au formulaire).
 */
export async function addServiceFlowAction(_prev: AddServiceState, formData: FormData): Promise<AddServiceState> {
  const provider = findProvider(text(formData, "provider", 20) ?? "");
  const intent = text(formData, "intent", 20);
  const keys = [...(provider?.fields.map((f) => f.key) ?? []), "label", ...SCHEDULE_FIELDS];
  const values = formValues(formData, keys);
  if (!provider) return { step: "form", values, error: "Choisissez d'abord un service." };

  if (intent === "corriger") return { step: "form", values };

  const fields = Object.fromEntries(provider.fields.map((f) => [f.key, values[f.key] ?? ""]));
  let followId: string;
  try {
    const session = await memberSession();
    const deps = serviceDeps();

    if (intent === "verifier" && isAutomatic(provider)) {
      try {
        const preview = await previewService(deps, { userId: session.userId, providerCode: provider.code, fields, via: "web" });
        return {
          step: "confirm",
          values,
          preview: {
            holderNameMasked: preview.holderNameMasked,
            total: formatFcfa(preview.total),
            count: preview.dues.length,
            dues: preview.dues.slice(0, 6).map((d) => ({
              title: d.title ?? "Facture",
              balance: d.balance === null ? null : formatFcfa(d.balance),
              dueDate: d.dueDate ? formatFullDate(d.dueDate) : null,
            })),
            subscription: preview.subscription
              ? {
                  endDate: formatFullDate(preview.subscription.expiresAt),
                  formula: [preview.subscription.formula, preview.subscription.speed].filter(Boolean).join(" · ") || null,
                  active: preview.subscription.active,
                  price: preview.subscription.amount === null ? null : formatFcfa(preview.subscription.amount),
                }
              : null,
          },
        };
      } catch (error) {
        if (error instanceof ProviderUnavailableError || error instanceof ProviderFormatError) {
          return {
            step: "unavailable",
            values,
            message: `Le site de ${provider.shortLabel} ne répond pas pour le moment. Vous pouvez ajouter le service quand même : nous vérifierons plus tard.`,
          };
        }
        throw error;
      }
    }

    const amount = parseAmountField(values.amount);
    if (Number.isNaN(amount)) return { step: "form", values, error: "Montant : des chiffres seulement, ex. 50 000.", field: "amount" };
    const added = await addService(deps, {
      userId: session.userId,
      providerCode: provider.code,
      fields,
      label: values.label || null,
      via: "web",
      schedule: isAutomatic(provider)
        ? undefined
        : {
            amount,
            frequency: (values.frequency ?? "monthly") as "once" | "monthly" | "quarterly" | "yearly",
            firstDueDate: values.firstDueDate ?? "",
            endsAt: values.endsAt || null,
          },
    });
    followId = added.followId;
  } catch (error) {
    const state = toActionState(error, "ajouter un service");
    return { step: "form", values, error: state?.error, field: state?.field };
  }
  redirect(text(formData, "suivant", 20) === "inscription" ? "/bienvenue/rappels" : `/services/${followId}?ajoute=1`);
}

// ───────────────────────────── Actions sur un service suivi ─────────────────────────────

export async function refreshServiceAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const followId = idFrom(formData, "followId");
  if (!followId) return { error: "Service introuvable." };
  try {
    const session = await memberSession();
    const result = await refreshAccount(serviceDeps(), { userId: session.userId, followId, via: "web" });
    refresh();
    if (result.message) return { error: result.message };
    return {
      ok:
        result.status === "cached"
          ? "Déjà vérifié il y a moins de 30 minutes : tout est à jour."
          : result.openDues === 0
            ? "Vérifié à l'instant : rien à payer."
            : `Vérifié à l'instant : ${result.openDues === 1 ? "1 facture à payer" : `${result.openDues} factures à payer`}.`,
    };
  } catch (error) {
    return toActionState(error, "actualiser");
  }
}

/**
 * Chargement de l'app : revérifie les services pas vérifiés depuis plus d'une heure (ou en échec).
 * Appelée par <OpenRefresh /> une fois la page affichée ; vrai si l'écran doit être réaffiché.
 * Silencieuse : un fournisseur en panne garde simplement l'état connu.
 */
export async function refreshOnOpenAction(): Promise<{ changed: boolean }> {
  try {
    const session = await memberSession();
    const { changed } = await refreshStaleAccounts(serviceDeps(), { userId: session.userId, via: "web" });
    return { changed };
  } catch (error) {
    toActionState(error, "actualiser à l'ouverture");
    return { changed: false };
  }
}

export async function markDuePaidAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const dueId = idFrom(formData, "dueId");
  if (!dueId) return { error: "Échéance introuvable." };
  try {
    const session = await memberSession();
    const result = await markDuePaid(serviceDeps(), { userId: session.userId, dueId, via: "web" });
    refresh();
    return { ok: result.alreadySettled ? "Elle était déjà réglée." : "C'est noté : échéance réglée. 👍" };
  } catch (error) {
    return toActionState(error, "J'ai payé");
  }
}

export async function renameServiceAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const followId = idFrom(formData, "followId");
  if (!followId) return { error: "Service introuvable." };
  try {
    const session = await memberSession();
    await updateFollow(serviceDeps(), { userId: session.userId, followId, label: text(formData, "label", 80) ?? null, via: "web" });
    refresh();
    return { ok: "Nom enregistré." };
  } catch (error) {
    return toActionState(error, "renommer");
  }
}

export async function muteServiceAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const followId = idFrom(formData, "followId");
  if (!followId) return { error: "Service introuvable." };
  const muted = text(formData, "muted", 2) === "1";
  try {
    const session = await memberSession();
    await updateFollow(serviceDeps(), { userId: session.userId, followId, muted, via: "web" });
    refresh();
    return { ok: muted ? "Rappels coupés pour ce service." : "Rappels réactivés pour ce service." };
  } catch (error) {
    return toActionState(error, "sourdine");
  }
}

const SERVICE_SWITCHES = ["notifyNew", "notifyReminders"] as const;

/**
 * Cases « Nouvelle facture disponible » et « Rappel avant la date » d'un service.
 * Seules les cases affichées (champ caché « switches ») sont modifiées : un abonnement,
 * qui n'a pas de facture, ne montre que la seconde.
 */
export async function serviceAlertsAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const followId = idFrom(formData, "followId");
  if (!followId) return { error: "Service introuvable." };
  const shown = (text(formData, "switches", 40) ?? "").split(",");
  const patch: { notifyNew?: boolean; notifyReminders?: boolean } = {};
  for (const key of SERVICE_SWITCHES) if (shown.includes(key)) patch[key] = formData.get(key) === "1";
  try {
    const session = await memberSession();
    await updateFollow(serviceDeps(), { userId: session.userId, followId, ...patch, via: "web" });
    refresh();
    return { ok: "Choix enregistrés." };
  } catch (error) {
    return toActionState(error, "messages du service");
  }
}

export async function unfollowServiceAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const followId = idFrom(formData, "followId");
  if (!followId) return { error: "Service introuvable." };
  try {
    const session = await memberSession();
    await unfollowService(serviceDeps(), { userId: session.userId, followId, via: "web" });
  } catch (error) {
    return toActionState(error, "ne plus suivre");
  }
  redirect("/services?retire=1");
}

/** Bouton « œil » : nom complet du titulaire, à la demande (jamais affiché par défaut). */
export async function revealHolderAction(followId: string): Promise<{ name: string | null } | { error: string }> {
  if (!/^[a-z0-9]{10,40}$/.test(followId)) return { error: "Service introuvable." };
  try {
    const session = await memberSession();
    return { name: await revealHolderName(serviceDeps(), { userId: session.userId, followId, via: "web" }) };
  } catch (error) {
    return { error: toActionState(error, "afficher le titulaire")?.error ?? "Indisponible." };
  }
}

/** « Envoyer à quelqu'un pour qu'il paie » : lien /p/[jeton], valable 30 jours. */
export async function sharePaymentLinkAction(
  followId: string,
  dueId: string | null,
): Promise<{ url: string } | { error: string }> {
  if (!/^[a-z0-9]{10,40}$/.test(followId) || (dueId !== null && !/^[a-z0-9]{10,40}$/.test(dueId))) {
    return { error: "Service introuvable." };
  }
  try {
    const session = await memberSession();
    const { token } = await createPaymentLink(serviceDeps(), { userId: session.userId, followId, dueId });
    return { url: `${getConfig().appUrl}/p/${token}` };
  } catch (error) {
    return { error: toActionState(error, "lien de paiement")?.error ?? "Indisponible." };
  }
}
