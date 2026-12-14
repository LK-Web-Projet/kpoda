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

  afterPayShared: "Une fois payé, nous le verrons à la prochaine vérification.",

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

  // ── Mes proches ──
  contactsTitle: (max: number) => `👥 *Vos proches* (${max} au plus)\nIls reçoivent un résumé de vos rappels.`,
  noContacts: "Vous n'avez encore ajouté personne.",
  addContact: "➕ Ajouter",
  removeContact: "➖ Retirer",
  myContacts: "👥 Mes proches",
  addContactRow: "➕ Ajouter un proche",
  removeContactRow: "➖ Retirer un proche",
  menuRow: "🏠 Menu",
  contactGets: (what: string) => `🧾 Reçoit : ${what}`,
  contactSharedWith: (what: string) => `🧾 Vous partagez : ${what}`,
  contactByAccount: "par son compte Kpoda",
  contactSharesToo: (services: number) => `🤝 Partage aussi ${services === 1 ? "1 service" : `${services} services`} avec vous`,
  contactSees: {
    accepted: "📱 Voit ces services dans son compte Kpoda",
    waiting: "📱 Peut les voir dans son compte Kpoda, s'il accepte",
    declined: "📱 N'a pas voulu les voir dans son compte",
    left: "📱 A quitté le partage : ne reçoit plus rien",
  },
  contactAccessRow: "Voir dans son compte",
  contactAccessHint: "Lecture seule, avec son accord",
  contactAccessOpened: (name: string) =>
    `C'est enregistré ✅ Si *${name}* a un compte Kpoda avec ce même email ou ce même numéro, il pourra voir ces services, en lecture seule, après son accord.`,
  contactAccessClosed: (name: string) => `C'est enregistré ✅ *${name}* ne voit plus vos services dans son compte.`,

  // ── Services partagés avec moi ──
  shareOffer: (who: string | null, services: number) =>
    `🤝 *${who ?? "Un proche"}* partage ${services === 1 ? "1 service" : `${services} services`} avec vous.\n\nSi vous acceptez, vous verrez ces factures ici, en lecture seule, et vous recevrez leurs rappels. Vous pourrez arrêter à tout moment.`,
  shareAccept: "✅ Accepter",
  shareDecline: "❌ Refuser",
  shareAccepted: (who: string | null) => `C'est fait ✅ Les services partagés par *${who ?? "votre proche"}* sont dans « Mes factures ».`,
  shareDeclined: "D'accord : vous ne verrez pas ces factures ici.",
  sharedTitle: (who: string | null) => `👥 *Partagé par ${who ?? "un proche"}* (lecture seule)`,
  receivedShares: (names: string) => `🤝 *Partagent leurs services avec vous* : ${names}`,
  // Partager les siens en retour
  receivedRow: (who: string | null) => `🤝 ${who ?? "Un proche"}`,
  receivedHint: "Partage ses services avec vous",
  receivedPerson: (who: string | null, services: number) =>
    `🤝 *${who ?? "Un proche"}* partage ${services === 0 ? "ses services" : services === 1 ? "1 service" : `${services} services`} avec vous, en lecture seule.`,
  leaveShareButton: "🚪 Quitter",
  shareBackButton: "🤝 Partager aussi",
  shareBackHint: "Vos services ne lui sont pas montrés. Pour les partager aussi, touchez « Partager aussi ».",
  shareBackChoose: (who: string | null) =>
    `🤝 *Partager aussi mes services avec ${who ?? "ce proche"}*\n\nTouchez « Tous mes services », ou un premier service : vous pourrez en ajouter d'autres juste après.\n\nCette personne choisira d'accepter ou non, et ne pourra que regarder.`,
  shareBackDone: (who: string | null) => `C'est proposé ✅ *${who ?? "Votre proche"}* le verra dans son compte Kpoda et choisira d'accepter ou non.`,
  shareBackFull: (max: number) => `Vous partagez déjà vos services avec ${max} proches, le maximum. Retirez-en un pour en ajouter un autre.`,
  confirmLeaveShare: (who: string | null) => `Ne plus voir les services partagés par *${who ?? "votre proche"}* ? Vous n'en recevrez plus les rappels non plus.`,
  confirmLeaveYes: "✅ Oui, quitter",
  shareLeft: "C'est fait : vous ne voyez plus ces services.",

  contactServicesRow: (name: string) => `🧾 Services : ${name}`,
  chooseContactServices: "🧾 Ses services",
  contactServicesTitle: (name: string) =>
    `🧾 *Services de ${name}*\nIl reçoit les rappels des services cochés ✅. Touchez un service pour le cocher ou le décocher.\n\n« Tous mes services » comprend aussi ceux que vous ajouterez plus tard.`,
  allServices: "Tous mes services",
  addFirstService: "➕ Ajouter un service",
  moreServices: "➡️ Suite",
  noServiceToShare: "Vous ne suivez encore aucun service. Ajoutez-en un, puis choisissez ce que vos proches reçoivent.",
  keepOneService: (name: string) => `Il faut garder au moins un service. Pour que *${name}* ne reçoive plus rien, retirez-le de vos proches.`,
  askContactLabel: "Comment s'appelle ce proche ? (ex. Maman)",
  askContactWay: "Comment le prévenir ?",
  byEmail: "📧 Par email",
  byWhatsapp: "💬 Sur WhatsApp",
  askContactEmail: "Quelle est son adresse email ?",
  askContactPhone: "Quel est son numéro WhatsApp ? (ex. 01 97 00 00 00)",
  contactAddedEmail: "C'est fait ✅ Nous lui envoyons un premier email pour lui dire que vous l'avez ajouté. Il recevra les rappels de tous vos services, et pourra les voir dans son compte Kpoda s'il accepte (lecture seule).",
  contactAddedWhatsapp: "C'est fait ✅ Nous lui demanderons d'abord son accord sur WhatsApp. Il recevra les rappels de tous vos services, et pourra les voir dans son compte Kpoda s'il accepte (lecture seule).",
  chooseContactToRemove: "Quel proche voulez-vous retirer ?",
  confirmRemoveContact: (name: string) => `Retirer *${name}* de vos proches ? Il ne recevra plus vos rappels et ne verra plus vos services.`,
  confirmRemoveYes: "✅ Oui, retirer",
  contactRemoved: "C'est fait : ce proche ne recevra plus vos rappels et ne voit plus vos services.",

  // ── Réglages ──
  settingsTitle: "⚙️ *Vos réglages*",
  settingsSummary: (day: number, hour: number) => `📅 Résumé du mois : le ${day} à ${hour} h`,
  settingsChannels: (channels: string) => `📬 Rappels reçus : ${channels}`,
  settingsTypes: (types: string) => `🔔 Messages : ${types}`,
  settingsChoose: "Que voulez-vous changer ?",
  askDay: "Quel jour du mois voulez-vous recevoir votre résumé ? (un nombre entre 1 et 28)",
  askHour: "À quelle heure ? (entre 6 h et 21 h, ex. 8)",
  badDay: "Écrivez un nombre entre 1 et 28.",
  badHour: "Écrivez une heure entre 6 et 21, par exemple 8.",
  saved: "C'est enregistré ✅",
  channelsChoose: "Où voulez-vous recevoir vos rappels ?",
  noEmailYet: (appUrl: string) => `Pour recevoir aussi vos rappels par email, ajoutez votre adresse sur le site : ${appUrl}/parametres/email`,
  noChannelWarning: "⚠️ Vous ne recevrez plus aucun rappel.",
  typesChoose: "Touchez un message pour l'activer (✅) ou le couper (⬜).",

  // ── Mes données ──
  dataTitle: "🔐 *Mes données*\nTouchez un choix pour le changer.",
  dataExport: (url: string) =>
    `📦 Pour télécharger vos données, ouvrez le site avec ce lien (valable 15 minutes, une seule fois), puis Réglages › Mes données :\n${url}`,
  deleteWarning:
    "⚠️ *Supprimer votre compte* efface vos services, vos proches et vos réglages. C'est définitif.\n\nPour confirmer, écrivez *SUPPRIMER*. Pour annuler, écrivez « menu ».",
  deleteCancelled: "Suppression annulée. Votre compte est conservé.",
  deleted: "Votre compte Kpoda est supprimé. Merci de nous avoir fait confiance 🙏\n\nÉcrivez-nous si vous voulez revenir.",

  // ── Conseiller ──
  askSupport: "🙋 Écrivez votre question en un seul message. Un conseiller vous répondra ici.",
  supportTooShort: "Décrivez votre demande en quelques mots (10 caractères au moins).",
  supportSent:
    "Merci ! Votre demande est transmise ✅\n\nUn conseiller vous répond ici, en général sous 24 h ouvrées. En attendant, l'assistant automatique se met en pause : écrivez *menu* pour le retrouver.",

  // ── Aide ──
  help:
    "❓ *Comment ça marche ?*\n\n" +
    "Kpoda vérifie vos factures pour vous et vous prévient ici avant la date limite.\n\n" +
    "• *Mes factures* : ce qu'il reste à payer\n" +
    "• *Actualiser* : vérifier maintenant chez SBEE, SONEB…\n" +
    "• *Ajouter un service* : un compteur, un loyer, un abonnement…\n" +
    "• *Payer* : le lien vers le site officiel ; *J'ai payé* : marquer une échéance comme réglée\n" +
    "• *Mes proches* : qui reçoit aussi vos rappels, et pour quels services\n" +
    "• *Réglages* et *Mes données* : vos choix\n" +
    "• *Ouvrir le site* : tout voir sur un téléphone ou un ordinateur\n" +
    "• *Parler à un conseiller* : une personne vous répond ici\n\n" +
    "Écrivez « menu » à tout moment pour revenir ici.",
} as const;

export const FREQUENCY_LABELS = {
  monthly: "Tous les mois",
  quarterly: "Tous les 3 mois",
  yearly: "Tous les ans",
  once: "Une seule fois",
} as const;
