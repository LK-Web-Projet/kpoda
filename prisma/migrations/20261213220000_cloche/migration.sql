-- Cloche (étape 9 quater, partie 1) : dernière fois que la personne a ouvert ses notifications.
-- Ce qui est arrivé depuis est « nouveau ». Vide : jamais ouvertes.
ALTER TABLE "User" ADD COLUMN "inboxSeenAt" TIMESTAMP(3);
