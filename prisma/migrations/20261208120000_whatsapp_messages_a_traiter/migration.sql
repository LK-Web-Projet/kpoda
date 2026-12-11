-- Étape 8, partie 3 : reprise par le worker des messages WhatsApp reçus mais pas encore traités.
-- CreateIndex
CREATE INDEX "Message_direction_processedAt_createdAt_idx" ON "Message"("direction", "processedAt", "createdAt");
