"use server";

/**
 * Actions d'exploitation du back-office (documentation/back-office.md, 3.3 à 3.5 et 3.9).
 * Session de l'équipe + permission (src/server/staff/actor.ts), puis cas d'usage du noyau
 * (src/core/ops), qui revérifie la permission et journalise.
 */
import { revalidatePath } from "next/cache";
import { formatFcfa, formatFullDate } from "@/core/format";
import {
  cancelJob,
  isSettingKey,
  rearmBreaker,
  type ReferenceTest,
  resendNotification,
  retryJob,
  runJobNow,
  setInstallCampaign,
  type SettingKey,
  testReference,
  updateProvider,
  updateSetting,
} from "@/core/ops";
import { opsDeps, settingsDeps } from "@/server/ops/deps";
import { forgetSettings } from "@/server/ops/settings";
import { staffActor } from "@/server/staff/actor";
import { type ActionState, idFrom, text, toActionState } from "./helpers";

const reasonOf = (formData: FormData) => text(formData, "reason", 501) ?? "";
const codeOf = (formData: FormData) => text(formData, "code", 20) ?? "";

function refreshProvider(code: string): void {
  revalidatePath("/admin/fournisseurs");
  revalidatePath(`/admin/fournisseurs/${code}`);
}

// ─── Fournisseurs ───

export async function updateProviderAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const code = codeOf(formData);
  try {
    const { actor, context } = await staffActor("providers.manage");
    const order = text(formData, "sortOrder", 10)?.trim() ?? "";
    const { changed } = await updateProvider(
      opsDeps(),
      actor,
      { code, status: text(formData, "status", 20) ?? "", sortOrder: order === "" ? Number.NaN : Number(order), reason: reasonOf(formData) },
      context,
    );
    refreshProvider(code);
    return { ok: changed ? "Enregistré." : "Rien à changer." };
  } catch (error) {
    return toActionState(error, "fournisseur : statut");
  }
}

export async function rearmBreakerAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const code = codeOf(formData);
  try {
    const { actor, context } = await staffActor("providers.manage");
    await rearmBreaker(opsDeps(), actor, { code, reason: reasonOf(formData) }, context);
    refreshProvider(code);
    return { ok: "Disjoncteur réarmé : les messages retenus partiront au prochain envoi." };
  } catch (error) {
    return toActionState(error, "fournisseur : disjoncteur");
  }
}

const plural = (n: number, word: string) => `${n} ${word}${n > 1 ? "s" : ""}`;

function testMessage(result: ReferenceTest): ActionState {
  const seconds = `(${(result.durationMs / 1000).toFixed(1).replace(".", ",")} s)`;
  if (result.status !== "ok") return { error: `${result.detail ?? "Échec"} ${seconds}` };
  if (result.expiresAt) return { ok: `Réponse correcte ${seconds} : abonnement jusqu'au ${formatFullDate(result.expiresAt)}.` };
  if (result.dues.length === 0) return { ok: `Réponse correcte ${seconds} : aucune facture à payer.` };
  const lines = result.dues
    .slice(0, 5)
    .map((d) => `${d.amount === null ? "montant inconnu" : formatFcfa(d.amount)}${d.dueDate ? ` avant le ${formatFullDate(d.dueDate)}` : ""}`);
  return { ok: `Réponse correcte ${seconds} : ${plural(result.dues.length, "facture")} à payer. ${lines.join(" ; ")}.` };
}

export async function testReferenceAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const code = codeOf(formData);
  try {
    const { actor, context } = await staffActor("providers.manage");
    // Champs « id.<clé> » : ceux que le fournisseur demande (le noyau ignore les autres).
    const values = Object.fromEntries([...formData].flatMap(([name, value]) => (name.startsWith("id.") && typeof value === "string" ? [[name.slice(3), value.slice(0, 200)]] : [])));
    return testMessage(await testReference(opsDeps(), actor, { code, values, reason: reasonOf(formData) }, context));
  } catch (error) {
    return toActionState(error, "fournisseur : essai");
  }
}

// ─── Rappels envoyés ───

export async function resendNotificationAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const id = idFrom(formData, "id");
  if (!id) return { error: "Rappel introuvable." };
  try {
    const { actor, context } = await staffActor("notifications.read");
    await resendNotification(opsDeps(), actor, { id }, context);
    revalidatePath("/admin/notifications");
    return { ok: "Repartira au prochain envoi (15 min au plus)." };
  } catch (error) {
    return toActionState(error, "rappels : renvoi");
  }
}

// ─── Tâches ───

export async function runJobAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  try {
    const { actor, context } = await staffActor("jobs.manage");
    const { worker, by } = await runJobNow(opsDeps(), actor, { name: text(formData, "name", 60) ?? "" }, context);
    revalidatePath("/admin/taches");
    if (by === "alarm") return { ok: "C'est noté : elle partira au prochain réveil (15 minutes au plus)." };
    return { ok: worker === "running" ? "Lancée : résultat dans quelques secondes." : "En file : elle partira quand le worker sera relancé." };
  } catch (error) {
    return toActionState(error, "tâches : lancement");
  }
}

export async function retryJobAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  try {
    const { actor, context } = await staffActor("jobs.manage");
    await retryJob(opsDeps(), actor, { name: text(formData, "name", 60) ?? "", id: text(formData, "id", 40) ?? "" }, context);
    revalidatePath("/admin/taches");
    return { ok: "Relancée." };
  } catch (error) {
    return toActionState(error, "tâches : relance");
  }
}

export async function cancelJobAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  try {
    const { actor, context } = await staffActor("jobs.manage");
    await cancelJob(opsDeps(), actor, { name: text(formData, "name", 60) ?? "", id: text(formData, "id", 40) ?? "" }, context);
    revalidatePath("/admin/taches");
    return { ok: "Annulée." };
  } catch (error) {
    return toActionState(error, "tâches : annulation");
  }
}

// ─── Réglages ───

const BOOLEANS: ReadonlySet<SettingKey> = new Set(["reminders.paused", "sync.paused", "signups.open"]);
const TEXTS: ReadonlySet<SettingKey> = new Set(["site.notice"]);

function settingValue(key: SettingKey, raw: string): unknown {
  if (BOOLEANS.has(key)) return raw === "true" ? true : raw === "false" ? false : raw;
  if (TEXTS.has(key)) return raw;
  return raw.trim() === "" ? Number.NaN : Number(raw);
}

export async function updateSettingAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const key = text(formData, "key", 60);
  if (!isSettingKey(key)) return { error: "Réglage inconnu." };
  try {
    const { actor, context } = await staffActor("settings.manage");
    await updateSetting(settingsDeps(), actor, { key, value: settingValue(key, text(formData, "value", 400) ?? ""), reason: reasonOf(formData) }, context);
    forgetSettings();
    revalidatePath("/admin/reglages");
    return { ok: "Enregistré. Pris en compte partout en 30 secondes." };
  } catch (error) {
    return toActionState(error, "réglages");
  }
}

/** Lancer ou arrêter l'invitation à installer l'application (super-administrateur). */
export async function installCampaignAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const launch = formData.get("launch") === "true";
  try {
    const { actor, context } = await staffActor("announcements.send");
    await setInstallCampaign(settingsDeps(), actor, { launch }, context);
    forgetSettings();
    revalidatePath("/admin/reglages");
    return { ok: launch ? "Invitation lancée : chaque client la verra à sa prochaine ouverture (dans 30 secondes au plus)." : "Invitation arrêtée." };
  } catch (error) {
    return toActionState(error, "invitation à installer");
  }
}
