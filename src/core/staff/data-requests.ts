/**
 * Demandes de droits traitées par l'équipe (back-office.md, 3.7 ; donnees-et-ia.md, section 6).
 *
 * En temps normal la personne fait tout elle-même dans « Mes données ». Ce module sert quand elle ne
 * peut plus se connecter (compte suspendu, accès perdu) ou préfère écrire à l'équipe :
 * 1. la demande est enregistrée, avec la façon dont l'identité a été vérifiée (motif) ;
 * 2. elle est traitée : fichier envoyé à l'adresse VÉRIFIÉE du compte, compte supprimé, ou correction faite ;
 * 3. ou refusée, avec un motif.
 * Chaque étape laisse une trace dans le journal d'audit. L'équipe ne voit jamais le contenu du fichier.
 */
import { z } from "zod";
import { createDataExportLink } from "../auth/site-link";
import type { AuthDeps } from "../auth/types";
import { ConflictError, NotFoundError, ValidationError } from "../errors";
import { type AuditAction, recordAudit } from "../security";
import type { CustomerAdminStore } from "./customers";
import { assertCan, type StaffActor } from "./team";
import type { StaffRequestContext } from "./types";

export const DATA_REQUEST_TYPES = {
  export: "Recevoir ses données",
  rectification: "Corriger ses données",
  deletion: "Supprimer son compte",
} as const;
export type DataRequestType = keyof typeof DATA_REQUEST_TYPES;
export const isDataRequestType = (value: unknown): value is DataRequestType =>
  typeof value === "string" && Object.hasOwn(DATA_REQUEST_TYPES, value);

/** Délai de réponse que l'équipe se donne (à confirmer avec le juriste). */
export const DATA_REQUEST_DAYS = 30;
const DAY_MS = 86_400_000;
export const dataRequestDeadline = (createdAt: Date): Date => new Date(createdAt.getTime() + DATA_REQUEST_DAYS * DAY_MS);

/** Mot à recopier pour supprimer un compte, par la personne comme par l'équipe. */
export const DELETE_CONFIRMATION = "SUPPRIMER";

export type DataRequestRow = {
  readonly id: string;
  readonly userId: string;
  readonly type: string;
  /** self : faite et traitée par la personne dans l'application ; staff : enregistrée par l'équipe. */
  readonly origin: string;
  readonly status: string;
  readonly createdAt: Date;
  readonly completedAt: Date | null;
  readonly handledBy: string | null;
};

export interface DataRequestStore {
  create(request: { userId: string; type: DataRequestType; staffId: string; now: Date }): Promise<string>;
  get(id: string): Promise<DataRequestRow | null>;
  /** À traiter, la plus ancienne d'abord. */
  pending(limit: number): Promise<DataRequestRow[]>;
  /** Terminées, la plus récente d'abord. */
  recent(limit: number): Promise<DataRequestRow[]>;
  pendingOf(userId: string): Promise<DataRequestRow[]>;
  recentOf(userId: string, limit: number): Promise<DataRequestRow[]>;
  /** false : déjà terminée par quelqu'un d'autre. */
  close(id: string, result: { status: "done" | "rejected"; staffId: string; now: Date }): Promise<boolean>;
}

export type DataRequestDeps = {
  readonly requests: DataRequestStore;
  readonly customers: Pick<CustomerAdminStore, "hits" | "contactValues">;
  readonly auth: AuthDeps;
  /** Supprime le compte et termine la demande, dans une seule transaction. */
  readonly deleteAccount: (userId: string, now: Date, by: { requestId: string; staffId: string }) => Promise<void>;
  readonly sendExportLink: (to: string, token: string) => Promise<void>;
  /** Prévient que le compte est supprimé. Un échec d'envoi ne change rien à la suppression. */
  readonly sendDeletionNotice: (to: string) => Promise<void>;
  readonly now: () => Date;
};

type Context = Pick<StaffRequestContext, "ipHash">;

const reasonSchema = z
  .string()
  .trim()
  .min(5, "Expliquez en quelques mots (au moins 5 caractères).")
  .max(500, "Le motif est trop long.");

function parseReason(value: string): string {
  const result = reasonSchema.safeParse(value);
  if (!result.success) throw new ValidationError(result.error.issues[0]?.message ?? "Motif invalide.", "reason");
  return result.data;
}

const audit = (deps: DataRequestDeps, actor: StaffActor, context: Context, action: AuditAction, userId: string, reason: string, metadata: Record<string, unknown>) =>
  recordAudit(deps.auth.audit, { action, actorType: "staff", actorId: actor.id, targetType: "user", targetId: userId, reason, ipHash: context.ipHash, metadata });

const ALREADY = "Cette demande est déjà terminée.";

async function openRequest(deps: DataRequestDeps, requestId: string, type?: DataRequestType): Promise<DataRequestRow> {
  const request = await deps.requests.get(requestId);
  if (!request || (type && request.type !== type)) throw new NotFoundError(`demande ${requestId}`);
  if (request.status !== "pending") throw new ConflictError(ALREADY, "demande terminée");
  return request;
}

export async function listDataRequests(deps: DataRequestDeps, actor: StaffActor): Promise<{ pending: DataRequestRow[]; recent: DataRequestRow[] }> {
  assertCan(actor, "data.requests");
  const [pending, recent] = await Promise.all([deps.requests.pending(50), deps.requests.recent(20)]);
  return { pending, recent };
}

/** Demandes d'un seul client, pour sa fiche. Elles restent visibles après la suppression du compte. */
export async function customerDataRequests(deps: DataRequestDeps, actor: StaffActor, userId: string): Promise<{ pending: DataRequestRow[]; recent: DataRequestRow[] }> {
  assertCan(actor, "data.requests");
  const [pending, recent] = await Promise.all([deps.requests.pendingOf(userId), deps.requests.recentOf(userId, 5)]);
  return { pending, recent };
}

/** Enregistre la demande d'un client (reçue par message, email, téléphone, courrier). */
export async function recordDataRequest(deps: DataRequestDeps, actor: StaffActor, input: { userId: string; type: unknown; reason: string }, context: Context): Promise<string> {
  assertCan(actor, "data.requests");
  if (!isDataRequestType(input.type)) throw new ValidationError("Choisissez ce que la personne demande.", "type");
  const reason = parseReason(input.reason);
  const [customer] = await deps.customers.hits([input.userId]);
  if (!customer) throw new NotFoundError(`client ${input.userId}`);
  if (customer.deletedAt) throw new ConflictError("Ce compte a déjà été supprimé.", "compte supprimé");
  if ((await deps.requests.pendingOf(input.userId)).some((r) => r.type === input.type)) {
    throw new ConflictError("La même demande attend déjà d'être traitée.", "demande en double");
  }
  const id = await deps.requests.create({ userId: input.userId, type: input.type, staffId: actor.id, now: deps.now() });
  await audit(deps, actor, context, "data.request_open", input.userId, reason, { request: id, type: input.type });
  return id;
}

/** Envoie à l'adresse vérifiée du compte un lien pour télécharger le fichier. */
export async function sendRequestedExport(deps: DataRequestDeps, actor: StaffActor, input: { requestId: string; reason: string }, context: Context): Promise<void> {
  assertCan(actor, "data.requests");
  const reason = parseReason(input.reason);
  const request = await openRequest(deps, input.requestId, "export");
  const email = (await deps.customers.contactValues(request.userId))?.email;
  if (!email) throw new ConflictError("Ce compte n'a pas d'adresse email vérifiée : le fichier ne peut pas être envoyé d'ici.", "aucune adresse");
  const { token } = await createDataExportLink(deps.auth, { userId: request.userId });
  await deps.sendExportLink(email, token);
  await deps.requests.close(request.id, { status: "done", staffId: actor.id, now: deps.now() });
  await audit(deps, actor, context, "data.export", request.userId, reason, { request: request.id });
}

/** Supprime le compte à la demande de la personne : mêmes effets que « Supprimer mon compte ». */
export async function deleteRequestedAccount(deps: DataRequestDeps, actor: StaffActor, input: { requestId: string; confirmation: string; reason: string }, context: Context): Promise<void> {
  assertCan(actor, "data.requests");
  if (input.confirmation.trim().toUpperCase() !== DELETE_CONFIRMATION) {
    throw new ValidationError(`Pour confirmer, écrivez ${DELETE_CONFIRMATION} dans la case.`, "confirmation");
  }
  const reason = parseReason(input.reason);
  const request = await openRequest(deps, input.requestId, "deletion");
  const email = (await deps.customers.contactValues(request.userId))?.email ?? null;
  await deps.deleteAccount(request.userId, deps.now(), { requestId: request.id, staffId: actor.id });
  await audit(deps, actor, context, "data.delete", request.userId, reason, { request: request.id });
  if (email) await deps.sendDeletionNotice(email);
}

/** Correction faite, ou demande refusée. Un export et une suppression se terminent en les faisant. */
export async function closeDataRequest(deps: DataRequestDeps, actor: StaffActor, input: { requestId: string; done: boolean; reason: string }, context: Context): Promise<void> {
  assertCan(actor, "data.requests");
  const reason = parseReason(input.reason);
  const request = await openRequest(deps, input.requestId, input.done ? "rectification" : undefined);
  const status = input.done ? "done" : "rejected";
  if (!(await deps.requests.close(request.id, { status, staffId: actor.id, now: deps.now() }))) throw new ConflictError(ALREADY, "demande terminée");
  await audit(deps, actor, context, "data.request_close", request.userId, reason, { request: request.id, type: request.type, status });
}
