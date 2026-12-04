-- Étape 6 – Application web : message du formulaire « Nous contacter », chiffré par l'application.
-- La base refuse une valeur en clair (même règle que les autres champs 🔒, migration 20261203120000).
ALTER TABLE "SupportTicket" ADD COLUMN "firstMessage" TEXT;

ALTER TABLE "SupportTicket"
  ADD CONSTRAINT "SupportTicket_firstMessage_chiffre" CHECK ("firstMessage" IS NULL OR "firstMessage" ~ '^enc:v[0-9]+:');
