/**
 * Profil, réglages des rappels, consentements, fin de l'inscription (étape 6).
 */
import { describe, expect, it } from "vitest";
import { createMemoryTracker } from "@/core/analytics";
import { ValidationError } from "@/core/errors";
import {
  COMMUNES,
  completeOnboarding,
  channelsSentence,
  effectiveChannels,
  getConsents,
  getProfile,
  memberTester,
  type ProfileDeps,
  updateConsents,
  updateProfile,
  updateReceptionChannels,
  updateReminderSettings,
} from "@/core/profile";
import { createMemoryConsentStore, createMemoryProfileStore } from "@/core/profile/memory-store";
import type { AuditEntry } from "@/core/security";

function setup() {
  const store = createMemoryProfileStore();
  const consents = createMemoryConsentStore();
  const audits: AuditEntry[] = [];
  const { tracker, records } = createMemoryTracker();
  const now = new Date("2026-12-04T10:00:00Z");
  store.add("u1");
  const deps: ProfileDeps = { store, consents, audit: { append: async (e) => void audits.push(e) }, analytics: tracker, now: () => now };
  return { deps, store, consents, audits, records, now };
}

describe("profil et réglages", () => {
  it("les 77 communes, sans doublon", () => {
    expect(COMMUNES).toHaveLength(77);
    expect(new Set(COMMUNES).size).toBe(77);
  });

  it("valeurs par défaut : le 25 à 8 h, tous les messages activés", async () => {
    const { deps } = setup();
    const profile = await getProfile(deps, "u1");
    expect(profile).toMatchObject({ reminderDay: 25, reminderHour: 8, phoneVerified: false });
    expect(Object.values(profile.notifications).every(Boolean)).toBe(true);
  });

  it("rappels : jour 1–28, heure 6–21 ; les types non cochés sont désactivés", async () => {
    const { deps, records } = setup();
    await updateReminderSettings(deps, { userId: "u1", via: "web", reminderDay: "5", reminderHour: "19", notifications: ["due_soon", "new_due"] });
    const profile = await getProfile(deps, "u1");
    expect(profile).toMatchObject({ reminderDay: 5, reminderHour: 19 });
    expect(profile.notifications).toEqual({ new_due: true, due_soon: true, settled: false, monthly_summary: false, expiring: false });
    expect(records.at(-1)).toMatchObject({ name: "settings.updated", properties: { section: "reminders", via: "web" } });

    for (const [day, hour] of [[29, 8], [0, 8], [10, 22], [10, 5], ["abc", 8]] as const) {
      await expect(
        updateReminderSettings(deps, { userId: "u1", via: "web", reminderDay: day, reminderHour: hour, notifications: [] }),
      ).rejects.toBeInstanceOf(ValidationError);
    }
  });

  it("profil : listes fermées, prénom nettoyé", async () => {
    const { deps } = setup();
    await updateProfile(deps, { userId: "u1", via: "web", displayName: "  Awa\u0000 <b>  ", commune: "Abomey-Calavi", householdType: "family" });
    expect(await getProfile(deps, "u1")).toMatchObject({ displayName: "Awa b", commune: "Abomey-Calavi", householdType: "family" });
    await updateProfile(deps, { userId: "u1", via: "web", commune: "" });
    expect((await getProfile(deps, "u1")).commune).toBeNull();
    await expect(updateProfile(deps, { userId: "u1", via: "web", commune: "Paris" })).rejects.toBeInstanceOf(ValidationError);
    await expect(updateProfile(deps, { userId: "u1", via: "web", householdType: "roi" })).rejects.toBeInstanceOf(ValidationError);
  });

  it("nom de famille : nettoyé, vide = effacé, trop long refusé", async () => {
    const { deps } = setup();
    await updateProfile(deps, { userId: "u1", via: "web", displayName: "Awa", lastName: "  Dossou\u0000 <i> " });
    expect(await getProfile(deps, "u1")).toMatchObject({ displayName: "Awa", lastName: "Dossou i" });
    await updateProfile(deps, { userId: "u1", via: "web", lastName: "" });
    expect((await getProfile(deps, "u1")).lastName).toBeNull();
    await expect(updateProfile(deps, { userId: "u1", via: "web", lastName: "x".repeat(61) })).rejects.toBeInstanceOf(ValidationError);
  });
});

describe("membre testeur (Réglages)", () => {
  it("client, membre testeur, ancien membre testeur : lu, jamais modifiable par la personne", async () => {
    const { deps, store } = setup();
    expect(memberTester(await getProfile(deps, "u1"))).toBeNull();
    const since = new Date("2026-12-29T09:00:00Z");
    store.add("u2", { role: "tester", testerSince: since });
    expect(await getProfile(deps, "u2")).toMatchObject({ role: "tester", testerSince: since });
    expect(memberTester(await getProfile(deps, "u2"))).toBe("current");
    expect(memberTester({ role: "user", testerSince: since })).toBe("former");
    // Mon profil n'accepte pas ces champs.
    await updateProfile(deps, { userId: "u1", via: "web", role: "tester", testerSince: since } as never);
    expect(memberTester(await getProfile(deps, "u1"))).toBeNull();
  });
});

describe("où recevoir les rappels (Mon profil)", () => {
  it("par défaut les deux cases sont cochées ; on peut décocher l'une, l'autre ou les deux", async () => {
    const { deps, records } = setup();
    expect(await getProfile(deps, "u1")).toMatchObject({ notifyByEmail: true, notifyByWhatsapp: true });
    await updateReceptionChannels(deps, { userId: "u1", email: true, whatsapp: false, via: "web" });
    expect(await getProfile(deps, "u1")).toMatchObject({ notifyByEmail: true, notifyByWhatsapp: false });
    expect(records.at(-1)).toMatchObject({ name: "settings.updated", properties: { section: "channels", via: "web" } });
    await updateReceptionChannels(deps, { userId: "u1", email: false, whatsapp: false, via: "web" });
    expect(await getProfile(deps, "u1")).toMatchObject({ notifyByEmail: false, notifyByWhatsapp: false });
  });

  it("canaux effectifs : cochés, vérifiés et disponibles (même règle que l'envoi)", () => {
    const base = { email: "awa@example.test", phoneVerified: true, notifyByEmail: true, notifyByWhatsapp: true, pushDevices: 0 };
    expect(effectiveChannels(base, true)).toEqual(["whatsapp", "email"]);
    // WhatsApp en pause : l'email seul.
    expect(effectiveChannels(base, false)).toEqual(["email"]);
    // Case cochée mais numéro non vérifié, ou pas d'adresse : rien de ce côté.
    expect(effectiveChannels({ ...base, phoneVerified: false }, true)).toEqual(["email"]);
    expect(effectiveChannels({ ...base, email: null }, true)).toEqual(["whatsapp"]);
    expect(effectiveChannels({ ...base, notifyByEmail: false, notifyByWhatsapp: false }, true)).toEqual([]);
    // Un appareil abonné aux notifications suffit à être prévenu.
    expect(effectiveChannels({ ...base, email: null, notifyByWhatsapp: false, pushDevices: 2 }, true)).toEqual(["push"]);
    expect(channelsSentence(effectiveChannels({ ...base, pushDevices: 1 }, true))).toBe("par email, sur WhatsApp et sur votre téléphone");
    expect(channelsSentence(["push", "email"])).toBe("par email et sur votre téléphone");
    expect(channelsSentence(["whatsapp"])).toBe("sur WhatsApp");
    expect(channelsSentence([])).toBe("");
  });
});

describe("fin de l'inscription", () => {
  it("enregistre rappels, réponses facultatives et choix IA, une seule fois", async () => {
    const { deps, store, consents, audits, records, now } = setup();
    store.follows.set("u1", 1);
    const input = {
      userId: "u1",
      reminderDay: 25,
      reminderHour: 8,
      notifications: ["new_due", "due_soon", "settled", "monthly_summary", "expiring"],
      commune: "Cotonou",
      householdType: "",
      acquisitionSource: "friend",
      modelTraining: false,
    };
    expect(await completeOnboarding(deps, input)).toEqual({ alreadyDone: false });
    expect(await getProfile(deps, "u1")).toMatchObject({ onboardedAt: now, commune: "Cotonou", householdType: null, acquisitionSource: "friend" });
    expect(consents.records).toEqual([expect.objectContaining({ purpose: "model_training", granted: false })]);
    expect(audits.map((a) => a.action)).toEqual(["consent.update"]);
    expect(records.at(-1)).toMatchObject({
      name: "user.onboarded",
      properties: { phoneVerified: false, services: 1, reminderDay: 25, reminderHour: 8, profileAnswers: 2 },
    });

    expect(await completeOnboarding(deps, { ...input, modelTraining: true })).toEqual({ alreadyDone: true });
    expect(consents.records).toHaveLength(1);
  });
});

describe("consentements par finalité (Mes données)", () => {
  it("par défaut : mesure d'usage oui, IA et nouveautés non ; seuls les changements sont enregistrés", async () => {
    const { deps, consents, audits } = setup();
    expect(await getConsents(deps, "u1")).toEqual({ analytics: true, model_training: false, marketing: false });

    expect(await updateConsents(deps, { userId: "u1", via: "web", choices: { analytics: false, model_training: false, marketing: true } })).toEqual({
      changed: ["analytics", "marketing"],
    });
    expect(await getConsents(deps, "u1")).toEqual({ analytics: false, model_training: false, marketing: true });
    expect(consents.records.map((r) => `${r.purpose}:${r.granted}`)).toEqual(["analytics:false", "marketing:true"]);
    expect(audits).toHaveLength(1);

    expect(await updateConsents(deps, { userId: "u1", via: "web", choices: { analytics: false } })).toEqual({ changed: [] });
    expect(consents.records).toHaveLength(2);
  });

  it("s'opposer à la mesure d'usage détache aussi le passé ; les autres choix n'y touchent pas", async () => {
    const { deps, records } = setup();
    const choose = (choices: Parameters<typeof updateConsents>[1]["choices"]) => updateConsents(deps, { userId: "u1", via: "web", choices });
    await choose({ marketing: true });
    expect(records.map((r) => r.subjectId)).toEqual(["pseudo:u1"]);
    await choose({ analytics: false });
    expect(records[0]).toMatchObject({ name: "settings.updated", subjectId: null });
  });
});
