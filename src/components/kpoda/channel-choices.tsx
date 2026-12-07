/**
 * « Recevoir mes rappels par » : ☑ Email ☑ WhatsApp (Mon profil, et inscription).
 * Les deux cochées : le même rappel part des deux côtés.
 *
 * Seules les cases utilisables sont envoyées (champ caché « channels ») : une case grisée
 * (pas d'adresse, WhatsApp en pause) ne change pas le choix enregistré.
 */
import Link from "next/link";

const row = "flex min-h-12 items-start gap-3 rounded-control px-1 py-2";
const box = "mt-0.5 size-6 shrink-0 accent-primary";

export function ChannelChoices({
  emailMasked,
  phoneMasked,
  whatsappEnabled,
  notifyByEmail,
  notifyByWhatsapp,
  emailHref = "/parametres/email",
}: {
  /** Adresse vérifiée, masquée ; null si aucune. */
  emailMasked: string | null;
  /** Numéro vérifié, masqué ; null si aucun. */
  phoneMasked: string | null;
  whatsappEnabled: boolean;
  notifyByEmail: boolean;
  notifyByWhatsapp: boolean;
  emailHref?: string;
}) {
  const shown = [emailMasked ? "email" : null, whatsappEnabled ? "whatsapp" : null].filter(Boolean).join(",");
  return (
    <fieldset className="flex flex-col gap-1">
      <legend className="mb-2 text-base font-semibold">Recevoir mes rappels par</legend>
      <input type="hidden" name="channels" value={shown} />

      <label className={row}>
        <input type="checkbox" name="notifyByEmail" value="1" defaultChecked={notifyByEmail} disabled={!emailMasked} className={box} />
        <span className="flex flex-col">
          <span className="text-base font-medium">Email</span>
          {emailMasked ? (
            <span className="text-sm text-muted-foreground">{emailMasked}</span>
          ) : (
            <span className="text-sm text-muted-foreground">
              Aucune adresse.{" "}
              <Link href={emailHref} className="font-semibold text-primary underline-offset-4 hover:underline">
                Ajouter mon email
              </Link>
            </span>
          )}
        </span>
      </label>

      <label className={row}>
        <input type="checkbox" name="notifyByWhatsapp" value="1" defaultChecked={whatsappEnabled && notifyByWhatsapp} disabled={!whatsappEnabled} className={box} />
        <span className="flex flex-col">
          <span className="text-base font-medium">WhatsApp</span>
          <span className="text-sm text-muted-foreground">
            {!whatsappEnabled
              ? "Bientôt disponible."
              : phoneMasked
                ? phoneMasked
                : "Il faudra relier votre numéro (un message à envoyer, rien à recopier)."}
          </span>
        </span>
      </label>
    </fieldset>
  );
}
