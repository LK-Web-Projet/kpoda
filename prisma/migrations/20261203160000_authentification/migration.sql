-- Étape 3 – Authentification (documentation/idéé.md, D15 et section 8 ; securite.md, section 4.1)
-- Migration relue à la main : renommages plutôt que suppression + création (aucune donnée perdue).

-- ─── 1. Compte : numéro OU email, toujours vérifiés ────────────────────────────
ALTER TABLE "User"
  ALTER COLUMN "phone" DROP NOT NULL,
  ALTER COLUMN "phoneHash" DROP NOT NULL,
  ADD COLUMN "email" TEXT,
  ADD COLUMN "emailHash" TEXT,
  ADD COLUMN "emailVerifiedAt" TIMESTAMP(3);

CREATE UNIQUE INDEX "User_emailHash_key" ON "User"("emailHash");

-- Email chiffré par l'application, comme le numéro (User_phone_chiffre accepte déjà NULL).
ALTER TABLE "User"
  ADD CONSTRAINT "User_email_chiffre" CHECK ("email" IS NULL OR "email" ~ '^enc:v[0-9]+:');

-- ─── 2. Méthodes de connexion rattachées au compte ──────────────────────────────
CREATE TABLE "AuthIdentity" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "method" TEXT NOT NULL,
    "subjectHash" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lastUsedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AuthIdentity_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "AuthIdentity_method_valide" CHECK ("method" IN ('google', 'email', 'whatsapp'))
);

CREATE INDEX "AuthIdentity_userId_idx" ON "AuthIdentity"("userId");
CREATE UNIQUE INDEX "AuthIdentity_method_subjectHash_key" ON "AuthIdentity"("method", "subjectHash");

ALTER TABLE "AuthIdentity" ADD CONSTRAINT "AuthIdentity_userId_fkey"
  FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- ─── 3. Preuves de connexion : email et WhatsApp ────────────────────────────────
-- Jetons de 10 minutes : ceux en cours sont simplement effacés.
DELETE FROM "AuthToken";

DROP INDEX "AuthToken_phoneHash_kind_idx";
ALTER TABLE "AuthToken" RENAME COLUMN "phoneHash" TO "targetHash";

ALTER TABLE "AuthToken"
  ALTER COLUMN "targetHash" DROP NOT NULL,
  ADD COLUMN "channel" TEXT NOT NULL,
  ADD COLUMN "target" TEXT,
  ADD COLUMN "browserHash" TEXT,
  ADD COLUMN "device" TEXT,
  ADD COLUMN "userId" TEXT,
  ADD COLUMN "confirmedAt" TIMESTAMP(3),
  ADD COLUMN "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  ADD CONSTRAINT "AuthToken_target_chiffre" CHECK ("target" IS NULL OR "target" ~ '^enc:v[0-9]+:'),
  ADD CONSTRAINT "AuthToken_channel_valide" CHECK ("channel" IN ('email', 'whatsapp'));

CREATE INDEX "AuthToken_targetHash_kind_idx" ON "AuthToken"("targetHash", "kind");
CREATE INDEX "AuthToken_codeHash_idx" ON "AuthToken"("codeHash");
CREATE INDEX "AuthToken_browserHash_idx" ON "AuthToken"("browserHash");
CREATE INDEX "AuthToken_expiresAt_idx" ON "AuthToken"("expiresAt");

-- ─── 4. Sessions : méthode de connexion (page « Mes appareils ») ────────────────
ALTER TABLE "Session" ADD COLUMN "method" TEXT;
CREATE INDEX "Session_userId_idx" ON "Session"("userId");

-- ─── 5. Équipe : email professionnel renommé ────────────────────────────────────
-- Un champ chiffré est reconnu par son nom seul (src/lib/crypto/fields.ts) :
-- User.email étant chiffré, l'email de l'équipe prend un nom distinct.
ALTER TABLE "StaffUser" RENAME COLUMN "email" TO "workEmail";
ALTER INDEX "StaffUser_email_key" RENAME TO "StaffUser_workEmail_key";
