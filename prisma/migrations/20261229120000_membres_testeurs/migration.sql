-- Membres testeurs : date du premier passage en testeur, gardée quand la personne redevient cliente.
ALTER TABLE "User" ADD COLUMN "testerSince" TIMESTAMP(3);

-- Testeurs déjà marqués à la main : la date réelle est inconnue, on prend celle de la migration.
UPDATE "User" SET "testerSince" = CURRENT_TIMESTAMP WHERE "role" = 'tester' AND "testerSince" IS NULL;
