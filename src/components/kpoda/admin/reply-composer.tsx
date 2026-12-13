"use client";

/**
 * Zone de réponse à un client : réponses types insérées d'un clic, modifiables avant l'envoi.
 * Le texte reste en place si l'envoi échoue ; il n'est vidé qu'une fois la réponse partie.
 */
import { useActionState, useRef, useState } from "react";
import { adminSelect } from "@/components/kpoda/admin/format";
import { FormMessage, SubmitButton } from "@/components/kpoda/forms";
import { SUPPORT_REPLY_MAX } from "@/core/support/categories";
import { replyTicketAction } from "@/server/actions/admin-support";
import type { ActionState } from "@/server/actions/helpers";

type Canned = { readonly id: string; readonly title: string; readonly text: string };

export function ReplyComposer({ ticketId, canned, routeLabel }: { ticketId: string; canned: readonly Canned[]; routeLabel: string }) {
  const [text, setText] = useState("");
  const field = useRef<HTMLTextAreaElement>(null);
  const [state, action] = useActionState<ActionState, FormData>(async (prev, formData) => {
    const result = await replyTicketAction(prev, formData);
    if (result?.ok) setText("");
    return result;
  }, null);

  function insert(id: string) {
    const response = canned.find((c) => c.id === id);
    if (!response) return;
    setText((current) => (current.trim() ? `${current.trimEnd()}\n\n${response.text}` : response.text));
    field.current?.focus();
  }

  return (
    <form action={action} className="flex flex-col gap-3">
      <input type="hidden" name="ticketId" value={ticketId} />
      {canned.length > 0 ? (
        <div className="flex flex-col gap-1">
          <label htmlFor="reponse-type" className="text-sm font-semibold">
            Insérer une réponse type
          </label>
          <select id="reponse-type" value="" onChange={(event) => insert(event.target.value)} className={`${adminSelect} sm:max-w-sm`}>
            <option value="">— Choisir —</option>
            {canned.map((response) => (
              <option key={response.id} value={response.id}>
                {response.title}
              </option>
            ))}
          </select>
        </div>
      ) : null}
      <div className="flex flex-col gap-1">
        <label htmlFor="reponse" className="text-sm font-semibold">
          Votre réponse
        </label>
        <textarea
          ref={field}
          id="reponse"
          name="text"
          required
          rows={6}
          maxLength={SUPPORT_REPLY_MAX}
          value={text}
          onChange={(event) => setText(event.target.value)}
          aria-describedby="reponse-aide"
          className="w-full rounded-control border border-input bg-card px-3 py-2 text-base outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50"
        />
        <p id="reponse-aide" className="text-sm text-muted-foreground">
          {routeLabel}
        </p>
      </div>
      <SubmitButton className="self-start" pendingLabel="Envoi…">
        Envoyer la réponse
      </SubmitButton>
      <div aria-live="polite">
        <FormMessage state={state} />
      </div>
    </form>
  );
}
