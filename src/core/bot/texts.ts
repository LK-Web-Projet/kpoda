/**
 * Textes du bot : phrases courtes, sans jargon, avec un emoji qui a un sens
 * (public peu à l'aise avec le numérique ; charte graphique, section « Ton des messages »).
 */
export const BOT_COPY = {
  greeting: (name: string | null) => (name ? `Bonjour ${name} 👋` : "Bonjour 👋"),
  menuBody: "Que voulez-vous faire ? Touchez « Menu » pour choisir.",
  menuButton: "Menu",
  notUnderstood: "Je n'ai pas compris 🙂 Choisissez dans le menu, ou écrivez par exemple « factures », « payer » ou « ajouter ».",
  blocked: "Ce compte n'est pas accessible pour le moment. Contactez le service client si besoin.",
  sessionError: "Un souci est survenu de notre côté 😕 Réessayez dans un instant.",

  // ── Inscription par WhatsApp ──
  welcome: (appUrl: string) =>
    "Bonjour 👋 Bienvenue sur *Kpoda* !\n\n" +
    "Kpoda vous rappelle vos factures (électricité, eau, loyer, abonnements…) avant la date limite, ici sur WhatsApp.\n\n" +
    `Pour commencer, acceptez nos conditions d'utilisation (${appUrl}/conditions) et notre politique de confidentialité (${appUrl}/confidentialite).`,
  termsAgain: (appUrl: string) =>
    "Nos conditions ont changé. Pour continuer, acceptez les nouvelles versions :\n\n" +
    `• Conditions d'utilisation : ${appUrl}/conditions\n• Confidentialité : ${appUrl}/confidentialite`,
  acceptButton: "✅ J'accepte",
  declineButton: "Non merci",
  declined: "D'accord, rien n'est enregistré. Écrivez-nous quand vous voulez 🙂",
  accountCreated: "Merci ! Votre compte Kpoda est créé ✅\n\nComment vous appelez-vous ? (votre prénom)",
  skipName: "Passer",
  nameSaved: (name: string | null) => `${name ? `Enchanté ${name} !` : "C'est noté !"} Ajoutons votre premier service 👇`,

  // ── Mes factures ──
  noServices: "Vous ne suivez encore aucun service. Ajoutez votre compteur SBEE, SONEB, votre loyer…",
  billsTitle: (name: string | null) => (name ? `Voici vos échéances, ${name} 👇` : "Voici vos échéances 👇"),
  nothingToPay: "✅ rien à payer",
  total: (amount: string) => `*Total à payer : ${amount}*`,
  allPaid: "Tout est réglé ✅",
  details: (appUrl: string) => `Le détail et l'historique sont sur le site : ${appUrl}/accueil`,

  // ── Actualiser ──
  refreshed: "🔄 C'est à jour.",
  refreshNothing: "Vos services sont suivis à la main : rien à vérifier chez un fournisseur.",
  refreshProblem: (name: string, message: string) => `⚠️ ${name} : ${message}`,

  // ── Ajouter un service ──
  chooseProvider: "Quel service voulez-vous ajouter ?",
  chooseButton: "Choisir",
  exampleHint: (example: string) => `Exemple : ${example}`,
  previewFound: (holder: string | null, dues: number, total: string) =>
    `${holder ? `Ce service est-il au nom de *${holder}* ?` : "Nous avons trouvé ce service."}\n\n` +
    (dues > 0 ? `${dues === 1 ? "1 facture en cours" : `${dues} factures en cours`} : ${total}.` : "Aucune facture à payer pour le moment."),
  previewUnavailable: (provider: string) =>
    `Le site de ${provider} ne répond pas pour le moment. Voulez-vous l'ajouter quand même ? Nous vérifierons plus tard.`,
  yes: "✅ Oui",
  no: "❌ Non",
  notAdded: "D'accord, rien n'est ajouté.",
  askLabel: "Comment voulez-vous l'appeler ? (ex. Maison Calavi)",
  skip: "Passer",
  askAmount: "Quel est le montant ? (en FCFA, ex. 60 000)",
  unknownAmount: "Je ne sais pas",
  badAmount: "Je n'ai pas compris ce montant. Écrivez seulement le nombre, par exemple 60 000.",
  askDate: "Quelle est la prochaine date limite ? (jour/mois, ex. 05/01)",
  badDate: "Je n'ai pas compris cette date. Écrivez-la comme ceci : 05/01 ou 05/01/2027.",
  askFrequency: "Cette échéance revient :",
  added: (name: string) => `C'est fait ✅ *${name}* est suivi. Vous recevrez vos rappels ici.`,
  addedDues: (dues: number) => (dues === 1 ? "1 facture en cours." : `${dues} factures en cours.`),
  addedLater: "La vérification chez le fournisseur se fera dans quelques minutes.",
  myBills: "📋 Mes factures",
  anotherService: "➕ Autre service",
  menu: "🏠 Menu",

  // ── Payer ──
  nothingDue: "Rien à payer pour le moment ✅",
  choosePay: "Quelle facture voulez-vous payer ?",
  payLink: (name: string, amount: string, url: string) =>
    `💳 *${name}* : ${amount}\n\nTouchez ce lien : il affiche la référence à copier et ouvre le site officiel pour payer.\n${url}`,
  payManual: "Pour le loyer, la scolarité ou une tontine : payez comme d'habitude, puis touchez « J'ai payé ».",
  afterPay: "Une fois payé, nous le verrons à la prochaine vérification. Vous pouvez aussi toucher « J'ai payé ».",

  // ── J'ai payé ──
  choosePaid: "Quelle échéance avez-vous payée ?",
  confirmPaid: (name: string, amount: string) => `Vous avez payé *${name}* (${amount}) ?`,
  confirmPaidYes: "✅ Oui, payé",
  paidDone: "Merci, c'est noté ✅",
  paidProvider: (provider: string) => `Si ${provider} la montre encore dans quelques jours, nous vous préviendrons.`,
  alreadyPaid: "Cette échéance est déjà réglée ✅",

  // ── Site ──
  siteLink: (url: string) =>
    `🌐 Voici votre lien pour ouvrir Kpoda sur le site (valable 15 minutes, une seule fois) :\n${url}\n\nNe le transférez à personne : il ouvre votre compte.`,

  // ── Aide ──
  help:
    "❓ *Comment ça marche ?*\n\n" +
    "Kpoda vérifie vos factures pour vous et vous prévient ici avant la date limite.\n\n" +
    "• *Mes factures* : ce qu'il reste à payer\n" +
    "• *Actualiser* : vérifier maintenant chez SBEE, SONEB…\n" +
    "• *Ajouter un service* : un compteur, un loyer, un abonnement…\n" +
    "• *Payer* : le lien vers le site officiel\n" +
    "• *J'ai payé* : marquer une échéance comme réglée\n" +
    "• *Ouvrir le site* : tout voir sur un téléphone ou un ordinateur\n\n" +
    "Écrivez « menu » à tout moment pour revenir ici.",
} as const;

export const FREQUENCY_LABELS = {
  monthly: "Tous les mois",
  quarterly: "Tous les 3 mois",
  yearly: "Tous les ans",
  once: "Une seule fois",
} as const;
