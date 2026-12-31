/**
 * Réponses types du service client : insérées d'un clic, modifiables avant l'envoi.
 * Lecture : support.inbox ; création, modification, suppression : support.canned.
 */
import { NotFoundError, ValidationError } from "../errors";
import { recordAudit } from "../security";
import { assertCan, type StaffActor } from "../staff/team";
import type { StaffRequestContext } from "../staff/types";
import { SUPPORT_REPLY_MAX } from "./categories";
import { cleanMessage } from "./messages";
import type { CannedResponse, SupportDeps } from "./types";

type Context = Pick<StaffRequestContext, "ipHash">;
type Deps = Pick<SupportDeps, "store" | "audit">;

const CANNED_MAX = 50;
const TITLE_MAX = 80;

/** Réponses proposées au départ, ajoutées d'un clic puis modifiables. */
export const STARTER_RESPONSES: ReadonlyArray<{ readonly title: string; readonly text: string }> = [
  {
    title: "Où trouver ma référence",
    text: "Bonjour,\n\nVotre référence fait 12 chiffres puis 2 lettres.\n- SBEE : dans le cadre « Contrat » de la facture, à la ligne « Référence ». Elle est écrite avec des points ; vous pouvez la recopier avec ou sans.\n- SONEB : à la case « Numéro d'abonné », dans le tableau du haut (elle est aussi sur le coupon à droite). Ce n'est pas le « N° de police ».\n\nUne facture d'exemple est dans Kpoda : page Aide, « Où trouver ma référence ? ».\n\nSi Kpoda la refuse encore, dites-nous ce qui est affiché à l'écran.",
  },
  {
    title: "Facture pas à jour",
    text: "Bonjour,\n\nLe fournisseur met parfois quelques jours à enregistrer un paiement. Si vous avez payé, touchez « J'ai payé » : la facture est marquée réglée tout de suite.\n\nNous continuons à vérifier chaque jour de notre côté.",
  },
  {
    title: "Fournisseur indisponible",
    text: "Bonjour,\n\nNous n'arrivons pas à joindre le fournisseur en ce moment. Kpoda réessaie automatiquement : vous n'avez rien à faire. Vos factures se mettront à jour dès que son service répondra.",
  },
  {
    title: "Rappels non reçus",
    text: "Bonjour,\n\nOuvrez « Réglages » dans Kpoda et vérifiez où vous recevez vos messages, ainsi que les types de messages cochés. Par email, regardez aussi dans les courriers indésirables.\n\nDites-nous si rien n'arrive d'ici demain.",
  },
  {
    title: "Kpoda n'encaisse pas d'argent",
    text: "Bonjour,\n\nKpoda ne touche jamais à votre argent : vous payez vous-même, sur le site officiel du fournisseur ou en agence. Pour un problème de paiement, gardez votre reçu et contactez directement le fournisseur.\n\nNe donnez jamais un code de connexion ou un code de paiement à quelqu'un qui dit venir de Kpoda.",
  },
];

export async function listCanned(deps: Pick<SupportDeps, "store">, actor: StaffActor): Promise<CannedResponse[]> {
  assertCan(actor, "support.inbox");
  return deps.store.canned();
}

async function audit(deps: Deps, actor: StaffActor, context: Context, metadata: Record<string, unknown>): Promise<void> {
  await recordAudit(deps.audit, { action: "support.canned_update", actorType: "staff", actorId: actor.id, ipHash: context.ipHash, metadata });
}

export async function saveCanned(deps: Deps, actor: StaffActor, input: { id: string | null; title: string; text: string }, context: Context): Promise<void> {
  assertCan(actor, "support.canned");
  const title = cleanMessage(input.title).replace(/\s+/g, " ");
  if (title.length < 2) throw new ValidationError("Donnez un titre à cette réponse.", "title");
  if (title.length > TITLE_MAX) throw new ValidationError(`${TITLE_MAX} caractères au plus.`, "title");
  const text = cleanMessage(input.text);
  if (text.length < 2) throw new ValidationError("Écrivez le texte de la réponse.", "text");
  if (text.length > SUPPORT_REPLY_MAX) throw new ValidationError(`${SUPPORT_REPLY_MAX} caractères au plus.`, "text");

  const existing = await deps.store.canned();
  if (input.id !== null && !existing.some((c) => c.id === input.id)) throw new NotFoundError(`réponse type ${input.id}`);
  if (input.id === null && existing.length >= CANNED_MAX) throw new ValidationError(`${CANNED_MAX} réponses types au plus.`);
  await deps.store.saveCanned({ id: input.id, title, text });
  await audit(deps, actor, context, { change: input.id ? "modified" : "added", title });
}

export async function deleteCanned(deps: Deps, actor: StaffActor, input: { id: string }, context: Context): Promise<void> {
  assertCan(actor, "support.canned");
  const found = (await deps.store.canned()).find((c) => c.id === input.id);
  if (!found) throw new NotFoundError(`réponse type ${input.id}`);
  await deps.store.deleteCanned(input.id);
  await audit(deps, actor, context, { change: "deleted", title: found.title });
}

/** Ajoute les réponses conseillées qui manquent (reconnues à leur titre). */
export async function addStarterResponses(deps: Deps, actor: StaffActor, context: Context): Promise<{ added: number }> {
  assertCan(actor, "support.canned");
  const titles = new Set((await deps.store.canned()).map((c) => c.title));
  const missing = STARTER_RESPONSES.filter((r) => !titles.has(r.title));
  for (const response of missing) await deps.store.saveCanned({ id: null, ...response });
  if (missing.length > 0) await audit(deps, actor, context, { change: "starters", count: missing.length });
  return { added: missing.length };
}
