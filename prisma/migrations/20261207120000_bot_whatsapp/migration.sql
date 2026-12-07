-- Étape 8, partie 1 : bot WhatsApp (documentation/pipeline.md).
-- BotSession.context (JSON en clair, jamais utilisé jusqu'ici) devient "draft" : texte chiffré par
-- l'application (src/lib/crypto/fields.ts), car une référence de compteur peut s'y trouver
-- pendant l'ajout d'un service. Les sessions existantes (vides) sont simplement effacées.
DELETE FROM "BotSession";
ALTER TABLE "BotSession" DROP COLUMN "context";
ALTER TABLE "BotSession" ADD COLUMN "draft" TEXT;
ALTER TABLE "BotSession"
  ADD CONSTRAINT "BotSession_draft_chiffre" CHECK ("draft" IS NULL OR "draft" ~ '^enc:v[0-9]+:');
