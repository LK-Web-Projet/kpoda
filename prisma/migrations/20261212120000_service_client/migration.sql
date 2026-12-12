-- Étape 9, partie 3 : boîte de réception du service client.

-- Attente du client (tri de la boîte de réception, alerte « sans réponse ») : vide quand l'équipe a répondu.
ALTER TABLE "SupportTicket" ADD COLUMN "waitingSince" TIMESTAMP(3) DEFAULT CURRENT_TIMESTAMP;
ALTER TABLE "SupportTicket" ADD COLUMN "slaAlertedAt" TIMESTAMP(3);
UPDATE "SupportTicket" SET "waitingSince" = CASE WHEN "status" = 'resolved' THEN NULL ELSE "createdAt" END;

CREATE INDEX "SupportTicket_userId_createdAt_idx" ON "SupportTicket"("userId", "createdAt");
CREATE INDEX "SupportTicket_assigneeId_status_idx" ON "SupportTicket"("assigneeId", "status");

-- Notes internes : texte libre sur une personne, donc chiffré (le nom du champ est unique dans le schéma).
ALTER TABLE "TicketNote" RENAME COLUMN "text" TO "noteText";
ALTER TABLE "TicketNote"
  ADD CONSTRAINT "TicketNote_noteText_chiffre" CHECK ("noteText" ~ '^enc:v[0-9]+:');
CREATE INDEX "TicketNote_ticketId_createdAt_idx" ON "TicketNote"("ticketId", "createdAt");

-- Échanges d'une demande faite sur le site : pas forcément de numéro WhatsApp.
ALTER TABLE "Message" ALTER COLUMN "phoneHash" DROP NOT NULL;
