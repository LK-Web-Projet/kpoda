import type { Metadata } from "next";
import Link from "next/link";
import { LegalPage } from "@/components/kpoda/legal-page";
import { CONSENT_VERSIONS } from "@/core/consent";

export const metadata: Metadata = { title: "Conditions d'utilisation" };

export default function Page() {
  return (
    <LegalPage title="Conditions d'utilisation" version={CONSENT_VERSIONS.terms}>
      <h2>1. Ce qu&apos;est Kpoda</h2>
      <p>
        Kpoda est un service de lk.corp solution qui vous aide à suivre vos factures (électricité, eau, loyer, scolarité…) et vous
        rappelle leurs échéances, sur le site et sur WhatsApp.
      </p>
      <p>
        Kpoda <strong>n&apos;est pas un service officiel</strong> de la SBEE, de la SONEB ni d&apos;aucun autre fournisseur. Les
        informations affichées proviennent de leurs plateformes publiques et peuvent être en retard ou incomplètes : en cas de doute,
        le montant indiqué par le fournisseur fait foi.
      </p>
      <h2>2. Kpoda ne prend pas votre argent</h2>
      <p>
        Vous payez toujours directement le fournisseur (site officiel, agence, Mobile Money). Kpoda ne collecte aucun paiement et ne
        vous demandera jamais votre code Mobile Money ni un mot de passe.
      </p>
      <h2>3. Votre compte</h2>
      <ul>
        <li>Vous vous connectez avec Google, un code reçu par email, ou WhatsApp. Ne transmettez jamais un code de connexion.</li>
        <li>Vous ne suivez que des factures que vous avez le droit de suivre (les vôtres, ou celles d&apos;un proche avec son accord).</li>
        <li>Un destinataire que vous ajoutez donne son accord sur WhatsApp, et peut écrire STOP à tout moment.</li>
      </ul>
      <h2>4. Usage correct</h2>
      <p>
        Il est interdit d&apos;utiliser Kpoda pour rechercher les factures ou le nom de personnes qui ne vous l&apos;ont pas permis.
        Les vérifications de références sont limitées, et un usage abusif entraîne la suspension du compte.
      </p>
      <h2>5. Disponibilité</h2>
      <p>
        Nous faisons de notre mieux pour que les rappels arrivent à temps, mais un fournisseur ou WhatsApp peut être indisponible.
        Kpoda ne peut pas être tenu responsable d&apos;une pénalité de retard : gardez l&apos;habitude de vérifier vos dates limites.
      </p>
      <h2>6. Prix</h2>
      <p>Le service est gratuit pendant la phase de lancement. Tout changement vous sera annoncé à l&apos;avance.</p>
      <h2>7. Vos données</h2>
      <p>
        Voir la <Link href="/confidentialite" className="font-semibold text-primary underline underline-offset-4">politique de confidentialité</Link>.
        Vous pouvez supprimer votre compte à tout moment, dans Réglages → Mes données.
      </p>
      <h2>8. Contact</h2>
      <p>Une question ? Page Aide → « Nous contacter », une fois connecté.</p>
    </LegalPage>
  );
}
