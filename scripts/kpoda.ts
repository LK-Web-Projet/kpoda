/**
 * Commande de diagnostic des fournisseurs (documentation/pipeline.md, étape 4).
 *
 *   pnpm kpoda providers                  liste des fournisseurs du registre
 *   pnpm kpoda sync <CODE> <référence>    interroge le fournisseur et affiche les échéances normalisées
 *   pnpm kpoda activer <CODE…|tous>       rend des fournisseurs visibles de tous (statut ACTIVE en base)
 *   pnpm kpoda statut <CODE> <ACTIVE|BETA|DISABLED>
 *   pnpm kpoda email-test <adresse>       envoie un rappel d'EXEMPLE par email (Brevo)
 *   pnpm kpoda equipe-ajout <email> <prénom> [RÔLE]   ajoute un membre de l'équipe (SUPER_ADMIN par défaut)
 *   pnpm kpoda equipe-liste               liste l'équipe du back-office
 *   pnpm kpoda equipe-2fa-reset <email>   secours : oublie la double authentification d'un membre
 *
 * Exemple : pnpm kpoda sync SONEB 123456789012AB
 *
 * `providers` et `sync` n'écrivent RIEN en base et n'ont besoin d'aucune clé : seul l'appel au
 * fournisseur est fait. `activer` et `statut` changent la table Provider (en attendant le
 * back-office, étape 9) : il faut DATABASE_URL. `email-test` n'écrit rien en base : il envoie
 * un rappel fictif, mis en forme et envoyé exactement comme ceux du worker (BREVO_API_KEY).
 * Le nom du titulaire est masqué à l'écran (une capture d'écran circule vite).
 *
 * `equipe-*` (étape 9) : le premier super-administrateur ne peut naître que d'ici (accès au serveur
 * requis) ; ensuite, l'équipe se gère dans le back-office. Chaque commande est journalisée (staff.console).
 */
import { isDomainError } from "../src/core/errors";
import { formatFcfa, formatFullDate, maskName } from "../src/core/format";
import { isAutomatic, parseIdentifiers, type ProviderDefinition } from "../src/core/providers/contract";
import { findProvider, providers } from "../src/core/providers/registry";
import { createProviderHttp, minIntervalFromEnv } from "../src/lib/providers/http";

const USAGE = `Usage :
  pnpm kpoda providers
  pnpm kpoda sync <CODE> <référence>     ex. pnpm kpoda sync SONEB 123456789012AB
  pnpm kpoda activer <CODE…|tous>        ex. pnpm kpoda activer SBEE SONEB LOYER
  pnpm kpoda statut <CODE> <ACTIVE|BETA|DISABLED>
  pnpm kpoda email-test <adresse>        ex. pnpm kpoda email-test vous@exemple.com
  pnpm kpoda equipe-ajout <email> <prénom> [SUPER_ADMIN|ADMIN|SUPPORT|ANALYST|FINANCE]
  pnpm kpoda equipe-liste
  pnpm kpoda equipe-2fa-reset <email>`;

const STATUSES = ["ACTIVE", "BETA", "DISABLED"] as const;

/** Change le statut en base (la base est chargée seulement pour ces commandes). */
async function setStatus(codes: readonly string[], status: (typeof STATUSES)[number]): Promise<number> {
  const unknown = codes.filter((c) => !findProvider(c));
  if (unknown.length > 0) {
    console.error(`Fournisseur(s) inconnu(s) : ${unknown.join(", ")}. Liste : ${providers.map((p) => p.code).join(", ")}.`);
    return 2;
  }
  await import("dotenv/config");
  const { db } = await import("../src/lib/db");
  const { syncProviderCatalog } = await import("../src/lib/providers/catalog");
  try {
    await syncProviderCatalog(db, providers); // crée les lignes manquantes (comme pnpm db:seed)
    const { count } = await db.provider.updateMany({ where: { code: { in: codes.map((c) => c.toUpperCase()) } }, data: { status } });
    console.log(`${count} fournisseur(s) passé(s) en ${status} : ${codes.map((c) => c.toUpperCase()).join(", ")}.`);
    return 0;
  } finally {
    await db.$disconnect();
  }
}

function listProviders(): void {
  for (const p of providers) {
    const mode = isAutomatic(p) ? "automatique" : "saisie manuelle";
    const fields = p.fields.map((f) => f.key).join(", ");
    console.log(`${p.icon}  ${p.code.padEnd(10)} ${p.label.padEnd(22)} ${p.kind.padEnd(8)} ${mode.padEnd(16)} champs : ${fields}`);
  }
}

async function sync(provider: ProviderDefinition, reference: string): Promise<void> {
  if (!isAutomatic(provider)) {
    console.log(`${provider.label} : saisie manuelle, rien à interroger.`);
    return;
  }
  const field = provider.fields[0];
  if (!field) throw new Error(`${provider.code} : aucun champ déclaré.`);
  const ids = parseIdentifiers(provider, { [field.key]: reference });

  const http = createProviderHttp({
    minIntervalMs: minIntervalFromEnv(process.env.PROVIDER_MIN_INTERVAL_MS),
    onRequest: ({ host, status, durationMs }) =>
      console.log(`→ ${host} : ${status ?? "pas de réponse"} en ${durationMs} ms`),
  });
  const result = await provider.fetch(ids, http.forProvider(provider.code));

  console.log(`\n${provider.icon}  ${provider.label} (fournisseur v${provider.version})`);
  console.log(`Titulaire : ${result.holderName ? maskName(result.holderName) : "—"}`);
  if (result.dues.length === 0) {
    console.log("Aucune facture à payer. ✅");
    return;
  }
  const total = result.dues.reduce((sum, d) => sum + (d.balance ?? 0), 0);
  console.log(`${result.dues.length} facture(s) à payer, total ${formatFcfa(total)} :\n`);
  console.table(
    result.dues.map((d) => ({
      "N° facture": d.externalId,
      Libellé: d.title ?? "—",
      Montant: d.amount === undefined ? "—" : formatFcfa(d.amount),
      "Reste à payer": d.balance === undefined ? "—" : formatFcfa(d.balance),
      "Date limite": d.dueDate ? formatFullDate(d.dueDate) : "—",
    })),
  );
  const link = provider.paymentLink?.(ids);
  if (link) console.log(`Payer : ${link}`);
}

/** Rappel d'exemple (données fictives), par le même chemin que le worker : texte, mise en forme, Brevo. */
async function emailTest(to: string): Promise<number> {
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(to)) {
    console.error("Adresse email invalide. Ex. : pnpm kpoda email-test vous@exemple.com");
    return 2;
  }
  await import("dotenv/config");
  const { getConfig } = await import("../src/lib/config");
  const { getEmailSender } = await import("../src/channels/email");
  const { emailSubject, userMessage } = await import("../src/core/notifications");
  const config = getConfig();
  const now = new Date();
  const inDays = (days: number) => new Date(now.getTime() + days * 86_400_000);
  const text = userMessage({
    displayName: null,
    summary: null,
    lines: [
      { type: "due_soon", dueType: "BILL", serviceName: "Maison (exemple)", amount: 12_500, balance: 12_500, dueDate: inDays(3), payUrl: `${config.appUrl}/accueil` },
      { type: "due_soon", dueType: "RENEWAL", serviceName: "Internet (exemple)", amount: 15_000, balance: null, dueDate: inDays(7), payUrl: null },
    ],
    now,
    appUrl: config.appUrl,
  });
  console.log(config.email ? "Envoi par Brevo…" : "BREVO_API_KEY absente : le message est seulement affiché ci-dessous.");
  await getEmailSender().sendNotification(to, { subject: `[Test] ${emailSubject("due_soon")}`, text });
  console.log(`✅ Rappel d'exemple ${config.email ? "envoyé" : "affiché"} (${to.replace(/^(.).*@/, "$1•••@")}). Pensez à regarder les indésirables (spam).`);
  return 0;
}

/** Équipe du back-office : la base est chargée seulement pour ces commandes. */
async function team(action: "add" | "list" | "reset", args: readonly string[]): Promise<number> {
  await import("dotenv/config");
  const { db } = await import("../src/lib/db");
  const { prismaStaffStore } = await import("../src/lib/stores/staff");
  const { prismaAuditStore } = await import("../src/lib/stores/security");
  const { createStaffFromConsole, resetStaffMfaFromConsole, toStaffView } = await import("../src/core/staff");
  const { STAFF_ROLE_LABELS } = await import("../src/core/security");
  const deps = { staff: prismaStaffStore(db), audit: prismaAuditStore(db) };
  const masked = (email: string) => email.replace(/^(.).*@/, "$1•••@");
  try {
    if (action === "add") {
      const [workEmail = "", name = "", role = "SUPER_ADMIN"] = args;
      const created = await createStaffFromConsole(deps, { workEmail, name, role: role.toUpperCase() });
      console.log(`✅ ${created.name} (${masked(created.workEmail)}) ajouté : ${STAFF_ROLE_LABELS[created.role]}.`);
      console.log("   Connexion : /admin/connexion → code reçu par email → activation de l'application d'authentification.");
      return 0;
    }
    if (action === "reset") {
      const member = await resetStaffMfaFromConsole(deps, args[0] ?? "");
      console.log(`✅ Double authentification de ${member.name} oubliée, sessions fermées. Nouvelle clé à la prochaine connexion.`);
      return 0;
    }
    const members = (await deps.staff.list()).map(toStaffView);
    if (members.length === 0) console.log("Aucun membre. Créez le premier : pnpm kpoda equipe-ajout <email> <prénom>");
    for (const m of members) {
      const state = `${m.active ? "actif" : "désactivé"}${m.mfaEnabled ? ", 2FA ✔" : ", 2FA à activer"}`;
      console.log(`${m.name.padEnd(16)} ${masked(m.workEmail).padEnd(28)} ${STAFF_ROLE_LABELS[m.role].padEnd(22)} ${state}`);
    }
    return 0;
  } finally {
    await db.$disconnect();
  }
}

async function main(argv: readonly string[]): Promise<number> {
  const [command, code, reference] = argv;
  if (command === "providers") {
    listProviders();
    return 0;
  }
  if (command === "sync" && code && reference) {
    const provider = findProvider(code);
    if (!provider) {
      console.error(`Fournisseur inconnu : ${code}. Liste : ${providers.map((p) => p.code).join(", ")}.`);
      return 2;
    }
    await sync(provider, reference);
    return 0;
  }
  if (command === "activer" && code) {
    const codes = code.toLowerCase() === "tous" ? providers.map((p) => p.code) : argv.slice(1);
    return setStatus(codes, "ACTIVE");
  }
  if (command === "statut" && code && reference) {
    const status = STATUSES.find((s) => s === reference.toUpperCase());
    if (!status) {
      console.error(`Statut inconnu : ${reference} (${STATUSES.join(", ")}).`);
      return 2;
    }
    return setStatus([code], status);
  }
  if (command === "email-test" && code) return emailTest(code.trim());
  if (command === "equipe-ajout" && code && reference) return team("add", argv.slice(1));
  if (command === "equipe-liste") return team("list", []);
  if (command === "equipe-2fa-reset" && code) return team("reset", [code]);
  console.error(USAGE);
  return 2;
}

main(process.argv.slice(2))
  .then((code) => {
    process.exitCode = code;
  })
  .catch((error: unknown) => {
    if (isDomainError(error)) {
      console.error(`\n✖ ${error.userMessage}\n  (${error.code} : ${error.message})`);
    } else {
      console.error("\n✖ Erreur inattendue :", error);
    }
    process.exitCode = 1;
  });
