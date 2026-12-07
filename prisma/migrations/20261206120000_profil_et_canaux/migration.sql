-- Profil et canaux de réception (documentation/idéé.md, section 11.6).
-- Nom de famille : chiffré par l'application, comme l'email et le numéro ; la base refuse une valeur en clair.
ALTER TABLE "User" ADD COLUMN     "lastName" TEXT,
ADD COLUMN     "notifyByEmail" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN     "notifyByWhatsapp" BOOLEAN NOT NULL DEFAULT true;

ALTER TABLE "User"
  ADD CONSTRAINT "User_lastName_chiffre" CHECK ("lastName" IS NULL OR "lastName" ~ '^enc:v[0-9]+:');

-- Proches (2026-12-06) : un proche peut avoir un email et un numéro WhatsApp (une ligne par moyen).
ALTER TABLE "Contact" ADD COLUMN "personId" TEXT;
