import { TriangleAlert } from "lucide-react";

/** Message d'erreur d'un formulaire : lu par les lecteurs d'écran dès son apparition. */
export function FormError({ id, message }: { id?: string; message?: string | null }) {
  if (!message) return null;
  return (
    <p
      id={id}
      role="alert"
      className="flex items-start gap-2 rounded-control bg-late-bg px-3.5 py-3 text-base font-medium text-late"
    >
      <TriangleAlert aria-hidden className="mt-0.5 size-5 shrink-0" />
      <span>{message}</span>
    </p>
  );
}
