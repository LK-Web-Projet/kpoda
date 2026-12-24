"use client";

/**
 * Ajout d'un service (documentation/idéé.md, section 12.1, étape 2 de l'inscription) :
 *
 *   service automatique (SBEE, SONEB) : référence → [Vérifier] → « Ce compteur est-il au nom
 *   de H. K•••• ? » + factures trouvées → nom facultatif → [Oui, ajouter] ;
 *   échéance manuelle (loyer, scolarité…) : nom, montant, date, fréquence → [Ajouter].
 *   Un seul nom, celui qu'on verra partout ; « Autre échéance » demande aussi une catégorie, facultative.
 *
 * Fonctionne aussi sans JavaScript (formulaire classique, chaque étape revient du serveur).
 */
import { ArrowLeft, CircleCheck, Hourglass, Search, UserRound } from "lucide-react";
import { type FormEvent, useActionState } from "react";
import { FormError } from "@/components/kpoda/auth/form-error";
import { SuggestionField } from "@/components/kpoda/services/suggestion-field";
import { FieldWithHelp } from "@/components/kpoda/field-with-help";
import { SubmitButton } from "@/components/kpoda/forms";
import { Label } from "@/components/ui/label";
import { Mascot } from "@/components/kpoda/mascot";
import { mascotFor } from "@/components/kpoda/troupe";
import { Input } from "@/components/ui/input";
import { DUE_DATE_PENDING } from "@/core/format/date";
import { type AddServiceState, addServiceFlowAction } from "@/server/actions/services";

/** Met la saisie en majuscules sans déplacer le curseur (« 123456789012ab » → « 123456789012AB »). */
function toUpperCaseInPlace(event: FormEvent<HTMLInputElement>) {
  const input = event.currentTarget;
  const upper = input.value.toUpperCase();
  if (upper === input.value) return;
  const { selectionStart, selectionEnd } = input;
  input.value = upper;
  input.setSelectionRange(selectionStart, selectionEnd);
}

export type AddServiceField = {
  readonly key: string;
  readonly label: string;
  readonly hint: string;
  readonly example?: string;
  readonly maxLength?: number;
  /** Référence SBEE / SONEB : lettres mises en majuscules pendant la saisie. */
  readonly uppercase?: boolean;
  readonly optional?: boolean;
  readonly suggestions?: readonly string[];
  /** Photo d'aide, seulement si le fichier existe dans public/. */
  readonly helpImage?: string;
};

export type AddServiceProvider = {
  readonly code: string;
  readonly shortLabel: string;
  readonly automatic: boolean;
  readonly fields: readonly AddServiceField[];
};

const FREQUENCIES = [
  { value: "monthly", label: "Tous les mois" },
  { value: "quarterly", label: "Tous les 3 mois" },
  { value: "yearly", label: "Tous les ans" },
  { value: "once", label: "Une seule fois" },
] as const;

const radioTile =
  "flex min-h-12 cursor-pointer items-center gap-3 rounded-control bg-card px-3.5 ring-1 ring-border has-checked:ring-2 has-checked:ring-primary has-focus-visible:ring-3 has-focus-visible:ring-ring/50";

function Hidden({ values, skip = [] }: { values: Readonly<Record<string, string>>; skip?: readonly string[] }) {
  return (
    <>
      {Object.entries(values)
        .filter(([k]) => !skip.includes(k))
        .map(([k, v]) => (
          <input key={k} type="hidden" name={k} value={v} />
        ))}
    </>
  );
}

/** Service automatique : la référence ne dit rien, un nom aide à le reconnaître. */
function LabelField({ defaultValue }: { defaultValue?: string }) {
  return (
    <FieldWithHelp
      id="label"
      name="label"
      label="Donnez-lui un nom (facultatif)"
      hint="Pour le reconnaître facilement, ex. « Maison Calavi », « Chez maman »."
      maxLength={40}
      autoComplete="off"
      defaultValue={defaultValue}
    />
  );
}

export function AddServiceForm({
  provider,
  onboarding = false,
  today,
  initialValues,
}: {
  provider: AddServiceProvider;
  /** Champs déjà remplis à l'ouverture (ex. la catégorie d'une tuile « Vos catégories »). */
  initialValues?: Readonly<Record<string, string>>;
  /** Pendant l'inscription : après l'ajout, on passe à l'étape « Vos rappels ». */
  onboarding?: boolean;
  /** « AAAA-MM-JJ » du jour (fuseau du Bénin), valeur proposée pour la première échéance. */
  today: string;
}) {
  const [state, action] = useActionState<AddServiceState, FormData>(addServiceFlowAction, null);
  const values = state?.values ?? initialValues ?? {};
  const error = state?.step === "form" ? state.error : undefined;
  const field = state?.step === "form" ? state.field : undefined;
  const fieldError = (key: string) => (field === key ? error : undefined);
  const generalError = error && !(field && [...provider.fields.map((f) => f.key), "label", "amount", "firstDueDate", "endsAt", "frequency"].includes(field)) ? error : undefined;

  const common = (
    <>
      <input type="hidden" name="provider" value={provider.code} />
      {onboarding ? <input type="hidden" name="suivant" value="inscription" /> : null}
    </>
  );

  // ── Étape 2 : confirmation après vérification ──
  if (state?.step === "confirm") {
    const { preview } = state;
    return (
      <form action={action} className="flex flex-col gap-5" key="confirm">
        {common}
        <Hidden values={state.values} skip={["label"]} />
        <section aria-labelledby="verification" className="flex flex-col gap-4 rounded-card bg-card p-4 shadow-card ring-1 ring-border">
          <h2 id="verification" className="flex items-center gap-2 font-heading text-lg font-bold">
            <CircleCheck aria-hidden className="size-6 text-ok" />
            Référence trouvée chez {provider.shortLabel}
          </h2>
          {preview.holderNameMasked ? (
            <p className="flex items-start gap-3 rounded-control bg-muted px-3.5 py-3 text-lg">
              <UserRound aria-hidden className="mt-1 size-5 shrink-0 text-muted-foreground" />
              <span>
                {preview.subscription ? "Cet abonnement est-il" : "Ce compteur est-il"} au nom de <strong className="font-heading tracking-wide">{preview.holderNameMasked}</strong> ?
              </span>
            </p>
          ) : null}
          {preview.subscription ? (
            <div className="flex flex-col gap-1 text-base">
              <p>
                Fin de l&apos;abonnement : <strong className="font-heading">{preview.subscription.endDate}</strong>
                {preview.subscription.active === false ? " (connexion coupée)" : preview.subscription.active ? " (connexion active)" : ""}
              </p>
              {preview.subscription.formula ? (
                <p>
                  Formule : {preview.subscription.formula}
                  {preview.subscription.price ? `, ${preview.subscription.price} par mois` : ""}
                </p>
              ) : null}
              <p>Nous vous préviendrons 7 jours, 3 jours et 1 jour avant la fin, puis le jour même.</p>
            </div>
          ) : preview.count === 0 ? (
            <p className="flex items-center gap-3 text-base">
              {provider.code === "SBEE" || provider.code === "SONEB" ? <Mascot id={mascotFor("other", provider.code)} className="w-12 shrink-0" /> : null}
              <span>Aucune facture à payer pour le moment. Nous vous préviendrons dès qu&apos;une nouvelle arrive.</span>
            </p>
          ) : (
            <div className="flex flex-col gap-2">
              <p className="text-base">
                {preview.count === 1 ? "1 facture à payer" : `${preview.count} factures à payer`}, total{" "}
                <strong className="font-heading tabular-nums">{preview.total}</strong>
              </p>
              <ul className="flex flex-col divide-y divide-border rounded-control ring-1 ring-border">
                {preview.dues.map((d, i) => (
                  <li key={i} className="flex flex-wrap items-baseline justify-between gap-x-3 px-3.5 py-2.5">
                    <span className="font-medium">{d.title}</span>
                    <span className="flex flex-col items-end text-right">
                      {d.balance ? <span className="font-heading font-bold tabular-nums">{d.balance}</span> : null}
                      <span className="text-sm text-muted-foreground">{d.dueDate ? `avant le ${d.dueDate}` : DUE_DATE_PENDING}</span>
                    </span>
                  </li>
                ))}
              </ul>
              {preview.dues.some((d) => !d.dueDate) ? (
                <p className="text-base text-muted-foreground">
                  {provider.shortLabel} n&apos;a pas encore donné toutes les dates limites. Vous pouvez ajouter le service : nous les
                  compléterons dès qu&apos;elles arrivent.
                </p>
              ) : null}
            </div>
          )}
        </section>

        <LabelField defaultValue={state.values.label} />

        <div className="flex flex-col gap-3">
          <SubmitButton size="lg" name="intent" value="ajouter" pendingLabel="Ajout en cours…">
            Oui, ajouter ce service
          </SubmitButton>
          <SubmitButton variant="outline" name="intent" value="corriger">
            <ArrowLeft aria-hidden />
            Non, corriger la référence
          </SubmitButton>
        </div>
      </form>
    );
  }

  // ── Fournisseur injoignable : ajouter quand même ──
  if (state?.step === "unavailable") {
    return (
      <form action={action} className="flex flex-col gap-5" key="unavailable">
        {common}
        <Hidden values={state.values} skip={["label"]} />
        <p role="status" className="flex items-start gap-2 rounded-control bg-soon-bg px-3.5 py-3 text-base font-medium text-soon">
          <Hourglass aria-hidden className="mt-0.5 size-5 shrink-0" />
          <span>{state.message}</span>
        </p>
        <LabelField defaultValue={state.values.label} />
        <div className="flex flex-col gap-3">
          <SubmitButton size="lg" name="intent" value="ajouter" pendingLabel="Ajout en cours…">
            Ajouter quand même
          </SubmitButton>
          <SubmitButton variant="outline" name="intent" value="corriger">
            <ArrowLeft aria-hidden />
            Corriger la référence
          </SubmitButton>
        </div>
      </form>
    );
  }

  // ── Étape 1 : saisie ──
  return (
    <form action={action} className="flex flex-col gap-5" key={`form-${JSON.stringify(values)}`}>
      {common}
      {provider.fields.map((f) =>
        f.suggestions ? (
          <SuggestionField
            key={f.key}
            id={`champ-${f.key}`}
            name={f.key}
            label={f.label}
            hint={f.hint}
            suggestions={f.suggestions}
            required={!f.optional}
            maxLength={f.maxLength}
            autoComplete="off"
            className="[&_input]:text-lg"
            defaultValue={values[f.key]}
            error={fieldError(f.key)}
          />
        ) : (
          <FieldWithHelp
            key={f.key}
            id={`champ-${f.key}`}
            name={f.key}
            label={f.label}
            hint={f.example ? `${f.hint}. Ex. ${f.example}` : f.hint}
            required={!f.optional}
            maxLength={f.maxLength ?? 120}
            autoComplete="off"
            autoCapitalize={f.uppercase ? "characters" : provider.automatic ? "none" : "sentences"}
            onInput={f.uppercase ? toUpperCaseInPlace : undefined}
            spellCheck={false}
            inputMode={provider.automatic ? "text" : undefined}
            className={f.uppercase ? "[&_input]:text-lg [&_input]:uppercase" : "[&_input]:text-lg"}
            defaultValue={f.uppercase ? values[f.key]?.toUpperCase() : values[f.key]}
            error={fieldError(f.key)}
            help={
              provider.automatic
                ? {
                    title: "Où trouver ma référence ?",
                    text: `Sur votre facture ${provider.shortLabel}, en haut : « Référence abonné » (12 chiffres puis 2 lettres). Vous pouvez aussi la trouver sur un ancien reçu de paiement.`,
                    image: f.helpImage
                      ? { src: f.helpImage, alt: `Facture ${provider.shortLabel} : la référence abonné est entourée`, width: 800, height: 500 }
                      : undefined,
                  }
                : undefined
            }
          />
        ),
      )}

      {provider.automatic ? null : (
        <>
          <FieldWithHelp
            id="champ-amount"
            name="amount"
            label="Montant (facultatif)"
            hint="En FCFA, ex. 50 000. Laissez vide s'il change à chaque fois."
            inputMode="numeric"
            autoComplete="off"
            maxLength={15}
            defaultValue={values.amount}
            error={fieldError("amount")}
          />
          <FieldWithHelp
            id="champ-firstDueDate"
            name="firstDueDate"
            type="date"
            label="Date de la prochaine échéance"
            hint="Le jour où il faut payer."
            required
            defaultValue={values.firstDueDate ?? today}
            error={fieldError("firstDueDate")}
          />
          <fieldset className="flex flex-col gap-2">
            <legend className="mb-2 text-base font-semibold">Ça revient…</legend>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              {FREQUENCIES.map((f) => (
                <label key={f.value} className={radioTile}>
                  <input
                    type="radio"
                    name="frequency"
                    value={f.value}
                    defaultChecked={(values.frequency ?? "monthly") === f.value}
                    className="size-5 accent-primary"
                  />
                  <span className="text-base">{f.label}</span>
                </label>
              ))}
            </div>
            {fieldError("frequency") ? <FormError message={fieldError("frequency")} /> : null}
          </fieldset>
          <details className="rounded-control bg-muted px-3.5 py-2" open={Boolean(values.endsAt) || field === "endsAt"}>
            <summary className="flex min-h-11 cursor-pointer list-none items-center font-semibold text-primary [&::-webkit-details-marker]:hidden">
              Ça s&apos;arrête à une date ? (facultatif)
            </summary>
            <div className="flex flex-col gap-2 pb-2 pt-1">
              <Label htmlFor="champ-endsAt" className="text-base font-semibold">
                Dernière échéance
              </Label>
              <Input id="champ-endsAt" name="endsAt" type="date" defaultValue={values.endsAt} aria-invalid={field === "endsAt" || undefined} />
              {fieldError("endsAt") ? <FormError message={fieldError("endsAt")} /> : null}
            </div>
          </details>
        </>
      )}

      <FormError message={generalError} />

      {provider.automatic ? (
        <SubmitButton size="lg" name="intent" value="verifier" pendingLabel={`Vérification auprès de ${provider.shortLabel}…`}>
          <Search aria-hidden />
          Vérifier
        </SubmitButton>
      ) : (
        <SubmitButton size="lg" name="intent" value="ajouter" pendingLabel="Ajout en cours…">
          Ajouter
        </SubmitButton>
      )}
    </form>
  );
}
