import { ArrowLeft } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { ActionForm, SubmitButton } from "@/components/kpoda/forms";
import { Input } from "@/components/ui/input";
import { can } from "@/core/security";
import { type CannedResponse, listCanned, STARTER_RESPONSES, SUPPORT_REPLY_MAX } from "@/core/support";
import { addStarterResponsesAction, deleteCannedAction, saveCannedAction } from "@/server/actions/admin-support";
import { requireStaff } from "@/server/staff/session";
import { supportDeps } from "@/server/support/deps";

export const metadata: Metadata = { title: "Back-office · Réponses types" };

const area =
  "w-full rounded-control border border-input bg-card px-3 py-2 text-[0.9375rem] outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50";

/** Réponses types : lecture pour toute l'équipe du support, écriture pour les administrateurs. */
export default async function Page() {
  const { staff } = await requireStaff("support.inbox");
  const canned = await listCanned(supportDeps(), { id: staff.id, role: staff.role });
  const editable = can(staff.role, "support.canned");
  const missing = STARTER_RESPONSES.filter((r) => !canned.some((c) => c.title === r.title)).length;

  return (
    <div className="flex flex-col gap-6">
      <Link href="/admin/support" className="inline-flex items-center gap-1.5 self-start text-[0.9375rem] font-semibold text-primary underline-offset-4 hover:underline">
        <ArrowLeft aria-hidden className="size-4" />
        Boîte de réception
      </Link>
      <header className="flex flex-col gap-1">
        <h1 className="font-heading text-3xl font-extrabold">Réponses types</h1>
        <p className="text-base text-muted-foreground">À insérer d&apos;un clic dans une réponse, puis à adapter au client.</p>
      </header>

      {editable && missing > 0 ? (
        <ActionForm action={addStarterResponsesAction} className="rounded-card border border-dashed border-border p-4">
          <p className="text-[0.9375rem]">
            {missing} réponse{missing > 1 ? "s" : ""} conseillée{missing > 1 ? "s" : ""} pour commencer (référence, facture pas à jour, rappels…).
          </p>
          <SubmitButton size="sm" variant="secondary" className="self-start" pendingLabel="Ajout…">
            Les ajouter
          </SubmitButton>
        </ActionForm>
      ) : null}

      {canned.length === 0 ? (
        <p className="text-muted-foreground">Aucune réponse type pour le moment.</p>
      ) : (
        <ul className="flex flex-col gap-2">
          {canned.map((response) => (
            <li key={response.id}>
              <details className="rounded-card border border-border bg-card px-4 py-3">
                <summary className="cursor-pointer text-base font-semibold">{response.title}</summary>
                <div className="flex flex-col gap-3 pt-3">
                  {editable ? (
                    <>
                      <CannedForm response={response} />
                      <ActionForm action={deleteCannedAction} hidden={{ id: response.id }}>
                        <SubmitButton size="sm" variant="destructive" className="self-start" pendingLabel="Suppression…">
                          Supprimer
                        </SubmitButton>
                      </ActionForm>
                    </>
                  ) : (
                    <p className="text-[0.9375rem] whitespace-pre-line">{response.text}</p>
                  )}
                </div>
              </details>
            </li>
          ))}
        </ul>
      )}

      {editable ? (
        <section className="flex flex-col gap-3 rounded-card border border-border bg-card p-4">
          <h2 className="font-heading text-lg font-bold">Nouvelle réponse</h2>
          <CannedForm />
        </section>
      ) : null}
    </div>
  );
}

function CannedForm({ response }: { response?: CannedResponse }) {
  const key = response?.id ?? "nouvelle";
  return (
    <ActionForm action={saveCannedAction} hidden={response ? { id: response.id } : undefined}>
      <div className="flex flex-col gap-1">
        <label htmlFor={`titre-${key}`} className="text-sm font-semibold">
          Titre
        </label>
        <Input id={`titre-${key}`} name="title" required minLength={2} maxLength={80} defaultValue={response?.title} className="h-10" />
      </div>
      <div className="flex flex-col gap-1">
        <label htmlFor={`texte-${key}`} className="text-sm font-semibold">
          Texte
        </label>
        <textarea id={`texte-${key}`} name="text" required minLength={2} maxLength={SUPPORT_REPLY_MAX} rows={6} defaultValue={response?.text} className={area} />
      </div>
      <SubmitButton size="sm" className="self-start" pendingLabel="Enregistrement…">
        {response ? "Enregistrer" : "Ajouter"}
      </SubmitButton>
    </ActionForm>
  );
}
