/**
 * Commande de diagnostic des fournisseurs (documentation/pipeline.md, étape 4).
 *
 *   pnpm kpoda providers                  liste des fournisseurs du registre
 *   pnpm kpoda sync <CODE> <référence>    interroge le fournisseur et affiche les échéances normalisées
 *
 * Exemple : pnpm kpoda sync SONEB 123456789012AB
 *
 * N'écrit RIEN en base et n'a besoin d'aucune clé : seul l'appel au fournisseur est fait.
 * Le nom du titulaire est masqué à l'écran (une capture d'écran circule vite).
 */
import { isDomainError } from "../src/core/errors";
import { formatFcfa, formatFullDate } from "../src/core/format";
import { isAutomatic, parseIdentifiers, type ProviderDefinition } from "../src/core/providers/contract";
import { findProvider, providers } from "../src/core/providers/registry";
import { createProviderHttp, minIntervalFromEnv } from "../src/lib/providers/http";

const USAGE = `Usage :
  pnpm kpoda providers
  pnpm kpoda sync <CODE> <référence>     ex. pnpm kpoda sync SONEB 123456789012AB`;

/** « TESTEUR KPODA » → « T•••••• K•••• ». */
function maskName(name: string): string {
  return name
    .split(" ")
    .map((word) => (word.length <= 1 ? word : `${word[0]}${"•".repeat(word.length - 1)}`))
    .join(" ");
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
