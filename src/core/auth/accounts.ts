/**
 * Rattachement d'une preuve de connexion à un compte (documentation/securite.md, section 4.1).
 *
 * Règles :
 * - une adresse email n'est rattachée à un compte que si elle est VÉRIFIÉE (code reçu, ou
 *   « email_verified » de Google) : une adresse non prouvée ne peut pas prendre un compte ;
 * - une même adresse, qu'elle vienne de Google ou d'un code, ouvre le même compte ;
 * - Google est reconnu par son identifiant stable (`sub`), même si l'adresse change ensuite ;
 * - un numéro WhatsApp n'est rattaché qu'après une preuve (message envoyé depuis ce numéro,
 *   ou code reçu sur WhatsApp) ;
 * - inscriptions fermées (réglage du back-office) : un compte existant se connecte, aucun n'est créé.
 *   La personne a déjà prouvé son adresse ou son numéro : le message ne révèle rien à un tiers.
 */
import { AuthError } from "../errors";
import { type AuthDeps, type AuthMethod, DuplicateAccountError, type NewUser, nowOf } from "./types";

export const SIGNUPS_CLOSED = "Les inscriptions sont fermées pour le moment. Réessayez dans quelques jours.";

/** Crée le compte ; si un autre appel l'a créé au même instant, relit celui-ci. */
async function createOrFind(
  deps: AuthDeps,
  data: NewUser,
  find: () => Promise<string | null>,
): Promise<{ userId: string; created: boolean }> {
  if (deps.signupsOpen && !(await deps.signupsOpen())) throw new AuthError("signups_closed", SIGNUPS_CLOSED);
  try {
    return { userId: await deps.store.createUser(data), created: true };
  } catch (error) {
    if (!(error instanceof DuplicateAccountError)) throw error;
    const existing = await find();
    if (!existing) throw error;
    return { userId: existing, created: false };
  }
}

export type ResolvedAccount = { readonly userId: string; readonly created: boolean };

/** Adresse email PROUVÉE (normalisée) → compte. */
export async function accountForVerifiedEmail(
  deps: AuthDeps,
  email: string,
  options: { displayName?: string | null; method?: AuthMethod } = {},
): Promise<ResolvedAccount> {
  const now = nowOf(deps);
  const emailHash = deps.crypto.index("email", email);

  let account: ResolvedAccount;
  const existing = await deps.store.findUserIdByEmailHash(emailHash);
  if (existing) {
    await deps.store.markEmailVerified(existing, now);
    account = { userId: existing, created: false };
  } else {
    account = await createOrFind(
      deps,
      {
        signupChannel: "web",
        displayName: options.displayName ?? null,
        email: { value: email, hash: emailHash, verifiedAt: now },
      },
      () => deps.store.findUserIdByEmailHash(emailHash),
    );
  }
  await deps.store.upsertIdentity(account.userId, "email", emailHash, now);
  if (account.created) await deps.onWebSignUp?.({ userId: account.userId, method: options.method ?? "email" });
  return account;
}

/** Numéro WhatsApp PROUVÉ (E.164) → compte. */
export async function accountForVerifiedPhone(
  deps: AuthDeps,
  phone: string,
  signupChannel: NewUser["signupChannel"] = "web",
): Promise<ResolvedAccount> {
  const now = nowOf(deps);
  const phoneHash = deps.crypto.index("phone", phone);

  let account: ResolvedAccount;
  const existing = await deps.store.findUserIdByPhoneHash(phoneHash);
  if (existing) {
    await deps.store.markPhoneVerified(existing, now);
    account = { userId: existing, created: false };
  } else {
    account = await createOrFind(
      deps,
      { signupChannel, phone: { value: phone, hash: phoneHash, verifiedAt: now } },
      () => deps.store.findUserIdByPhoneHash(phoneHash),
    );
  }
  await deps.store.upsertIdentity(account.userId, "whatsapp", phoneHash, now);
  if (account.created && signupChannel === "web") await deps.onWebSignUp?.({ userId: account.userId, method: "whatsapp" });
  return account;
}

/** Identité Google déjà vérifiée par le noyau Google (google.ts) → compte. */
export async function accountForGoogle(
  deps: AuthDeps,
  identity: { sub: string; email: string; givenName?: string | null },
): Promise<ResolvedAccount> {
  const now = nowOf(deps);
  const subjectHash = deps.crypto.index("google", identity.sub);

  const known = await deps.store.findUserIdByIdentity("google", subjectHash);
  if (known) {
    await deps.store.upsertIdentity(known, "google", subjectHash, now);
    return { userId: known, created: false };
  }

  const account = await accountForVerifiedEmail(deps, identity.email, { displayName: identity.givenName ?? null, method: "google" });
  await deps.store.upsertIdentity(account.userId, "google", subjectHash, now);
  return account;
}

export const METHOD_LABELS: Record<AuthMethod, string> = {
  google: "Google",
  email: "Code par email",
  whatsapp: "WhatsApp",
};
