-- Étape 9 quater, partie 4 : date de la réponse d'un proche (WhatsApp accepté ou refusé, STOP, « Ne plus recevoir »),
-- pour la montrer dans la cloche de la personne qui l'a ajouté. Vide : pas de réponse, ou réponse d'avant cette date.
ALTER TABLE "Contact" ADD COLUMN "answeredAt" TIMESTAMP(3);
