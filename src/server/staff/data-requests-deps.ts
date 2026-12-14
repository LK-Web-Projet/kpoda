/** Assemblage des demandes de droits traitées par l'équipe (src/core/staff/data-requests.ts). */
import "server-only";
import { getEmailSender } from "@/channels/email";
import { track } from "@/core/analytics";
import { DATA_EXPORT_TTL_MS } from "@/core/auth";
import type { DataRequestDeps } from "@/core/staff";
import { getConfig } from "@/lib/config";
import { db } from "@/lib/db";
import { logger } from "@/lib/logger";
import { prismaDataRequestStore } from "@/lib/stores/data-requests";
import { deleteUserAccount } from "@/server/account/data-rights";
import { authDeps } from "@/server/auth/deps";
import { serviceDeps } from "@/server/services/deps";
import { customerAdminDeps } from "./customers-deps";

let cached: DataRequestDeps | undefined;

export function dataRequestDeps(): DataRequestDeps {
  cached ??= {
    requests: prismaDataRequestStore(db),
    customers: customerAdminDeps().customers,
    auth: authDeps(),
    async deleteAccount(userId, now, by) {
      const stats = await deleteUserAccount(userId, now, by);
      await track(serviceDeps().analytics, "account.deleted", stats, { source: "admin", now });
    },
    sendExportLink: (to, token) =>
      getEmailSender().sendAccountNotice(to, {
        subject: "Vos données sont prêtes",
        text: [
          "Bonjour,",
          "Vous avez demandé à recevoir toutes les données que Kpoda garde sur vous. Ouvrez ce lien, puis touchez « Télécharger » :",
          `${getConfig().appUrl}/mes-donnees/${token}`,
          `Le lien est valable ${DATA_EXPORT_TTL_MS / 86_400_000} jours. Ne le transmettez à personne : il donne accès à vos données.`,
          "Vous n'avez rien demandé ? N'ouvrez pas le lien et écrivez-nous depuis la page Aide de Kpoda.",
        ].join("\n\n"),
      }),
    async sendDeletionNotice(to) {
      try {
        await getEmailSender().sendAccountNotice(to, {
          subject: "Votre compte est supprimé",
          text: "Bonjour,\n\nComme vous l'avez demandé, votre compte Kpoda est supprimé. Votre numéro, votre adresse, vos services, vos références et vos proches sont effacés.\n\nVous ne recevrez plus aucun message de notre part. Merci d'avoir utilisé Kpoda.",
        });
      } catch (error) {
        logger.error("Suppression de compte : email de confirmation non envoyé", { error: error instanceof Error ? error.message : String(error) });
      }
    },
    now: () => new Date(),
  };
  return cached;
}
