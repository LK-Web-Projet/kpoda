"use client";

/**
 * Ajouter un proche : « Par email » et/ou « Sur WhatsApp ». Chaque case cochée fait
 * apparaître son champ (page Proches).
 */
import { useRef, useState } from "react";
import { FieldWithHelp } from "@/components/kpoda/field-with-help";
import { useFormResets } from "@/components/kpoda/use-form-resets";

const row = "flex min-h-12 items-start gap-3 rounded-control px-1 py-2";
const box = "mt-0.5 size-6 shrink-0 accent-primary";

export function ContactWays({ whatsappEnabled }: { whatsappEnabled: boolean }) {
  const [byEmail, setByEmail] = useState(true);
  const [byWhatsapp, setByWhatsapp] = useState(false);
  const ref = useRef<HTMLFieldSetElement>(null);
  const resets = useFormResets(ref);
  return (
    <fieldset ref={ref} className="flex flex-col gap-2">
      <legend className="mb-2 text-base font-semibold">Lui envoyer les rappels</legend>

      <label className={row}>
        <input key={resets} type="checkbox" name="byEmail" value="1" checked={byEmail} onChange={(e) => setByEmail(e.target.checked)} className={box} />
        <span className="text-base font-medium">Par email</span>
      </label>
      {byEmail ? (
        <FieldWithHelp id="dest-email" name="email" type="email" inputMode="email" autoComplete="off" label="Son adresse email" hint="Ex. prenom@exemple.com" required maxLength={254} />
      ) : null}

      <label className={row}>
        <input
          key={resets}
          type="checkbox"
          name="byWhatsapp"
          value="1"
          checked={whatsappEnabled && byWhatsapp}
          disabled={!whatsappEnabled}
          onChange={(e) => setByWhatsapp(e.target.checked)}
          className={box}
        />
        <span className="flex flex-col">
          <span className="text-base font-medium">Sur WhatsApp</span>
          {!whatsappEnabled ? <span className="text-sm text-muted-foreground">Bientôt disponible.</span> : null}
        </span>
      </label>
      {whatsappEnabled && byWhatsapp ? (
        <FieldWithHelp id="dest-phone" name="phone" type="tel" inputMode="tel" autoComplete="off" label="Son numéro WhatsApp" hint="Ex. 01 97 00 00 00" required maxLength={20} />
      ) : null}
    </fieldset>
  );
}
