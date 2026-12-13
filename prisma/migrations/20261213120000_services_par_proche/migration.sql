-- Étape 9 bis, partie 1 : choisir les services que reçoit chaque proche.
-- Les proches déjà enregistrés gardent « Tous » : rien ne change pour eux.
ALTER TABLE "Contact" ADD COLUMN "allServices" BOOLEAN NOT NULL DEFAULT true;

CREATE TABLE "ContactService" (
    "contactId" TEXT NOT NULL,
    "followId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ContactService_pkey" PRIMARY KEY ("contactId","followId")
);

CREATE INDEX "ContactService_followId_idx" ON "ContactService"("followId");

ALTER TABLE "ContactService" ADD CONSTRAINT "ContactService_contactId_fkey" FOREIGN KEY ("contactId") REFERENCES "Contact"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ContactService" ADD CONSTRAINT "ContactService_followId_fkey" FOREIGN KEY ("followId") REFERENCES "Follow"("id") ON DELETE CASCADE ON UPDATE CASCADE;
