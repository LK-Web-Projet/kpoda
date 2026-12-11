-- Étape 9, partie 1 : connexion de l'équipe au back-office (double authentification TOTP, anti-rejeu),
-- fermeture des sessions d'un membre, lecture du journal d'audit.
-- AlterTable
ALTER TABLE "StaffUser" ADD COLUMN "mfaLastStep" INTEGER;

-- CreateIndex
CREATE INDEX "StaffSession_staffId_idx" ON "StaffSession"("staffId");

-- CreateIndex
CREATE INDEX "AuditLog_createdAt_idx" ON "AuditLog"("createdAt");
