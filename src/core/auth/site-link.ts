/**
 * « Ouvrir le site » depuis WhatsApp (documentation/idéé.md, section 11.2) : le bot envoie un lien
 * de connexion à usage unique, valable 15 minutes, au numéro du compte (et à lui seul).
 *
 * - le lien contient l'identifiant de la demande et un secret aléatoire (≥ 256 bits) ; seule
 *   l'empreinte du secret est stockée ;
 * - ouvrir le lien NE connecte PAS : la page demande de toucher « Se connecter » (les aperçus de
 *   liens et les antivirus ouvrent les liens tout seuls) ;
 * - le secret ne sert qu'une fois : une deuxième ouverture est refusée.
 *
 * Même mécanique pour le lien « Télécharger mes données » envoyé par l'équipe à l'adresse vérifiée
 * d'un compte (src/core/staff/data-requests.ts) : valable 3 jours, il ne connecte pas.
 */
import { AuthError } from "../errors";
import { enforce, recordAudit } from "../security";
import { type AuthDeps, nowOf } from "./types";

export const SITE_LINK_TTL_MS = 15 * 60 * 1000;
export const DATA_EXPORT_TTL_MS = 3 * 24 * 60 * 60 * 1000;
const TOKEN_PATTERN = /^([A-Za-z0-9_-]{1,64})\.([A-Za-z0-9_-]{32,128})$/;

const EXPIRED = new AuthError(
  "expired",
  "Ce lien n'est plus valable (il ne sert qu'une fois, pendant 15 minutes). Demandez-en un nouveau au bot : écrivez « site ».",
);

/** Crée le lien (côté bot, pour le compte du numéro qui écrit). Renvoie le jeton à mettre dans l'adresse. */
export async function createSiteLink(deps: AuthDeps, input: { userId: string }): Promise<{ token: string; expiresAt: Date }> {
  const now = nowOf(deps);
  await enforce(deps.rateLimits, [["siteLinkPerUserHour", input.userId]], now);
  const secret = deps.crypto.randomToken();
  const expiresAt = new Date(now.getTime() + SITE_LINK_TTL_MS);
  const record = await deps.store.createToken({
    kind: "site_link",
    channel: "whatsapp",
    codeHash: deps.crypto.tokenHash(secret),
    userId: input.userId,
    expiresAt,
  });
  return { token: `${record.id}.${secret}`, expiresAt };
}

/** Comparaison sans fuite de temps. */
function sameText(a: string, b: string): boolean {
  let diff = a.length ^ b.length;
  for (let i = 0; i < Math.max(a.length, b.length); i += 1) diff |= (a.charCodeAt(i) || 0) ^ (b.charCodeAt(i) || 0);
  return diff === 0;
}

async function openLink(deps: AuthDeps, token: string, kind: "site_link" | "data_export") {
  const match = TOKEN_PATTERN.exec(token);
  if (!match) return null;
  const record = await deps.store.findToken(match[1]!);
  if (!record || record.kind !== kind || !record.userId) return null;
  if (!sameText(record.codeHash, deps.crypto.tokenHash(match[2]!))) return null;
  if (record.usedAt !== null || record.expiresAt.getTime() <= nowOf(deps).getTime()) return null;
  return record;
}

/** La page peut-elle proposer « Se connecter » ? (ne consomme rien) */
export async function isSiteLinkValid(deps: AuthDeps, token: string): Promise<boolean> {
  return (await openLink(deps, token, "site_link")) !== null;
}

/** Consomme le lien et renvoie le compte à connecter (la session est ouverte ensuite, méthode « whatsapp »). */
export async function consumeSiteLink(deps: AuthDeps, input: { token: string; ipHash: string | null }): Promise<{ userId: string }> {
  const record = await openLink(deps, input.token, "site_link");
  if (!record?.userId || !(await deps.store.consumeToken(record.id, nowOf(deps)))) throw EXPIRED;
  await recordAudit(deps.audit, {
    action: "auth.site_link_used",
    actorType: "user",
    actorId: record.userId,
    targetType: "auth_token",
    targetId: record.id,
    ipHash: input.ipHash,
  });
  return { userId: record.userId };
}

/** Lien « Télécharger mes données » : réutilisable jusqu'à son expiration (un téléchargement peut échouer). */
export async function createDataExportLink(deps: AuthDeps, input: { userId: string }): Promise<{ token: string; expiresAt: Date }> {
  const secret = deps.crypto.randomToken();
  const expiresAt = new Date(nowOf(deps).getTime() + DATA_EXPORT_TTL_MS);
  const record = await deps.store.createToken({ kind: "data_export", channel: "email", codeHash: deps.crypto.tokenHash(secret), userId: input.userId, expiresAt });
  return { token: `${record.id}.${secret}`, expiresAt };
}

/** Compte dont ce lien permet de télécharger les données ; null : lien inconnu ou expiré. */
export async function readDataExportLink(deps: AuthDeps, token: string): Promise<string | null> {
  return (await openLink(deps, token, "data_export"))?.userId ?? null;
}
