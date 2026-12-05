-- Étape 7 – Automatisation : envois WhatsApp planifiés (worker pg-boss).
-- - EventDelivery : qui a été prévenu de quel événement (jamais deux fois la même personne) ;
-- - Notification : texte envoyé chiffré par l'application, clé de déduplication (résumé mensuel), tentatives ;
-- - Contact.invitedAt : invitation d'un destinataire envoyée une seule fois ;
-- - AuditLog (action, createdAt) : comptages de la surveillance de sécurité.

-- AlterTable
ALTER TABLE "Contact" ADD COLUMN     "invitedAt" TIMESTAMP(3);

-- AlterTable
ALTER TABLE "Notification" ADD COLUMN     "attempts" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "dedupeKey" TEXT,
ADD COLUMN     "messageText" TEXT;

-- CreateTable
CREATE TABLE "EventDelivery" (
    "dueEventId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "notificationId" TEXT,
    "outcome" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "EventDelivery_pkey" PRIMARY KEY ("dueEventId","userId")
);

-- CreateIndex
CREATE INDEX "EventDelivery_userId_idx" ON "EventDelivery"("userId");

-- CreateIndex
CREATE INDEX "EventDelivery_notificationId_idx" ON "EventDelivery"("notificationId");

-- CreateIndex
CREATE UNIQUE INDEX "Notification_dedupeKey_key" ON "Notification"("dedupeKey");

-- CreateIndex
CREATE INDEX "Notification_status_createdAt_idx" ON "Notification"("status", "createdAt");

-- CreateIndex
CREATE INDEX "Notification_userId_createdAt_idx" ON "Notification"("userId", "createdAt");

-- CreateIndex
CREATE INDEX "AuditLog_action_createdAt_idx" ON "AuditLog"("action", "createdAt");

-- AddForeignKey
ALTER TABLE "EventDelivery" ADD CONSTRAINT "EventDelivery_dueEventId_fkey" FOREIGN KEY ("dueEventId") REFERENCES "DueEvent"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EventDelivery" ADD CONSTRAINT "EventDelivery_notificationId_fkey" FOREIGN KEY ("notificationId") REFERENCES "Notification"("id") ON DELETE SET NULL ON UPDATE CASCADE;


-- La base refuse un texte en clair (même règle que les autres champs 🔒, migration 20261203120000).
ALTER TABLE "Notification"
  ADD CONSTRAINT "Notification_messageText_chiffre" CHECK ("messageText" IS NULL OR "messageText" ~ '^enc:v[0-9]+:');
