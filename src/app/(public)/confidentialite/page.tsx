import type { Metadata } from "next";
import { LegalPage } from "@/components/kpoda/legal-page";
import { CONSENT_VERSIONS } from "@/core/consent";

export const metadata: Metadata = { title: "Politique de confidentialité" };

export default function Page() {
  return (
    <LegalPage title="Politique de confidentialité" version={CONSENT_VERSIONS.privacy}>
      <p>Responsable du traitement : lk.corp solution (Bénin), éditeur de Kpoda.</p>
      <h2>1. Ce que nous collectons</h2>
      <ul>
        <li>Votre email et/ou votre numéro WhatsApp, vérifiés, pour vous connecter et vous envoyer vos rappels.</li>
        <li>Les références de vos services (ex. référence abonné SBEE) et les factures lues chez le fournisseur, dont le nom du titulaire.</li>
        <li>Vos échéances saisies (loyer, scolarité…), vos réglages et, si vous le voulez bien, votre commune et votre situation.</li>
        <li>Les numéros et adresses email des proches que vous ajoutez, leur accord (WhatsApp) ou leur demande d&apos;arrêt.</li>
        <li>
          Si vous le choisissez, un proche voit dans son propre compte les services que vous partagez et leurs factures, en lecture seule et
          jamais le nom du titulaire. Vous pouvez l&apos;arrêter à tout moment. Voir les services d&apos;un proche ne lui montre pas les vôtres.
        </li>
        <li>
          Si vous activez les notifications sur un appareil : l&apos;adresse technique donnée par son navigateur, chiffrée, jusqu&apos;à ce que
          vous les coupiez ou vous déconnectiez.
        </li>
        <li>Si vous installez l&apos;application : la date de la première et de la dernière ouverture depuis son icône, et le type d&apos;appareil (Android, iPhone ou ordinateur).</li>
        <li>Des mesures d&apos;usage sous pseudonyme (jamais votre nom ni votre numéro).</li>
        <li>
          Visite de la page de présentation, même sans compte : la page vue, le site ou le réseau d&apos;où vous venez (son nom
          seulement), le type d&apos;appareil et le pays. Mesuré par Kpoda lui-même, sans cookie ni service extérieur ; votre adresse
          IP n&apos;est pas gardée, seulement une empreinte qui change chaque jour pour compter les visiteurs. Rien n&apos;est mesuré
          si votre navigateur demande à ne pas être suivi.
        </li>
      </ul>
      <h2>2. Pourquoi</h2>
      <ul>
        <li>Faire fonctionner le service : suivre vos factures et vous prévenir à temps (exécution du service).</li>
        <li>Sécuriser votre compte : limites, détection d&apos;abus, journal des actions sensibles (intérêt légitime).</li>
        <li>Améliorer Kpoda : statistiques sous pseudonyme ; vous pouvez vous y opposer (Mes données).</li>
        <li>Savoir si la page de présentation est vue, et d&apos;où viennent les visiteurs (intérêt légitime, sans cookie).</li>
        <li>Entraîner des modèles d&apos;IA sur des données rendues anonymes : seulement avec votre accord, décoché par défaut.</li>
      </ul>
      <h2>3. Protection</h2>
      <p>
        Numéros, emails, références, noms et messages sont chiffrés dans notre base. Les recherches se font sur des empreintes, jamais
        sur les valeurs en clair. Le nom du titulaire est masqué à l&apos;écran par défaut. Nous ne vendons jamais vos données.
      </p>
      <h2>4. Combien de temps</h2>
      <ul>
        <li>Codes de connexion : 24 heures. Sessions expirées : 90 jours.</li>
        <li>Conversations WhatsApp : 12 mois (le contenu est ensuite supprimé).</li>
        <li>Demandes au service client : 24 mois, puis anonymisées.</li>
        <li>Factures et historique : tant que votre compte existe ; ensuite, anonymisés.</li>
        <li>Service que vous retirez : sa référence et le nom du titulaire sont effacés 30 jours après, si personne d&apos;autre ne le suit.</li>
        <li>Mesures d&apos;usage : 24 mois, puis de simples totaux.</li>
        <li>Visites de la page de présentation : 24 mois, puis supprimées.</li>
        <li>Journal de sécurité : 5 ans.</li>
      </ul>
      <h2>5. Vos droits, en libre-service</h2>
      <p>
        Dans Réglages → Mes données : télécharger toutes vos données, changer vos choix, supprimer votre compte. La suppression efface
        immédiatement votre numéro, votre email, vos références, vos destinataires et vos conversations ; les montants des factures
        restent dans nos statistiques sans aucun lien avec vous. Vous ne pouvez plus vous connecter ? Écrivez au service client, qui
        vérifie que c&apos;est bien vous et s&apos;en occupe. Vous pouvez aussi saisir l&apos;Autorité de protection des données
        personnelles (APDP) du Bénin.
      </p>
      <h2>6. Sous-traitants</h2>
      <p>
        Meta (WhatsApp Business), Google (connexion), Brevo (emails), Cloudflare (sécurité du site) et notre hébergeur, chacun pour la
        seule part nécessaire au service. Les notifications passent par le service de votre navigateur (Google, Apple, Mozilla ou
        Microsoft), qui transmet un message chiffré sans pouvoir le lire.
      </p>
    </LegalPage>
  );
}
