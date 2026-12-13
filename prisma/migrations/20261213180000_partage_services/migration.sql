-- Étape 9 bis, partie 2 : un proche voit les services partagés dans son propre compte, en lecture seule.

-- Accès fermé pour les proches déjà enregistrés : c'est à la personne de l'ouvrir.
ALTER TABLE "Contact" ADD COLUMN "appAccess" BOOLEAN NOT NULL DEFAULT false;

CREATE TABLE "ServiceShare" (
    "id" TEXT NOT NULL,
    "ownerId" TEXT NOT NULL,
    "viewerId" TEXT NOT NULL,
    "contactId" TEXT NOT NULL,
    "status" TEXT NOT NULL,
    "answeredAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ServiceShare_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "ServiceShare_status_connu" CHECK ("status" IN ('accepted', 'declined', 'left')),
    CONSTRAINT "ServiceShare_pas_avec_soi" CHECK ("ownerId" <> "viewerId")
);

CREATE UNIQUE INDEX "ServiceShare_contactId_key" ON "ServiceShare"("contactId");
CREATE INDEX "ServiceShare_ownerId_idx" ON "ServiceShare"("ownerId");
CREATE INDEX "ServiceShare_viewerId_idx" ON "ServiceShare"("viewerId");

ALTER TABLE "ServiceShare" ADD CONSTRAINT "ServiceShare_ownerId_fkey" FOREIGN KEY ("ownerId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ServiceShare" ADD CONSTRAINT "ServiceShare_viewerId_fkey" FOREIGN KEY ("viewerId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ServiceShare" ADD CONSTRAINT "ServiceShare_contactId_fkey" FOREIGN KEY ("contactId") REFERENCES "Contact"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Suivi partagé : il n'existe que par le partage ET par le suivi de la personne qui partage.
-- L'un des deux supprimé, la base retire l'accès elle-même (ON DELETE CASCADE).
ALTER TABLE "Follow" ADD COLUMN "shareId" TEXT,
ADD COLUMN "sourceFollowId" TEXT;

CREATE INDEX "Follow_shareId_idx" ON "Follow"("shareId");
CREATE INDEX "Follow_sourceFollowId_idx" ON "Follow"("sourceFollowId");

ALTER TABLE "Follow" ADD CONSTRAINT "Follow_shareId_fkey" FOREIGN KEY ("shareId") REFERENCES "ServiceShare"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "Follow" ADD CONSTRAINT "Follow_sourceFollowId_fkey" FOREIGN KEY ("sourceFollowId") REFERENCES "Follow"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Un suivi « viewer » a toujours une origine ; un suivi à soi n'en a jamais.
ALTER TABLE "Follow" ADD CONSTRAINT "Follow_partage_coherent" CHECK (
  ("role" = 'owner' AND "shareId" IS NULL AND "sourceFollowId" IS NULL)
  OR ("role" = 'viewer' AND "shareId" IS NOT NULL AND "sourceFollowId" IS NOT NULL)
);
