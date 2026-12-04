-- Étape 5 (moteurs et cas d'usage).
-- Disjoncteur par fournisseur (documentation/idéé.md, section 9.5) : nombre d'échéances ouvertes
-- AVANT chaque synchronisation, pour compter les comptes passés de « au moins une » à « zéro ».
ALTER TABLE "SyncRun" ADD COLUMN "openBefore" INTEGER;

-- Réponse d'un destinataire à une invitation, et STOP : recherche par numéro (empreinte),
-- tous comptes confondus.
CREATE INDEX "Contact_addressHash_idx" ON "Contact"("addressHash");
