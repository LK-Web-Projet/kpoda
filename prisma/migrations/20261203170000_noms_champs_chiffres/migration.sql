-- Un champ chiffré est reconnu par son NOM seul (src/lib/crypto/fields.ts) : « body » appartient
-- à Message.body (chiffré). Les deux autres colonnes « body », en clair, sont renommées pour que
-- l'extension ne les confonde pas (une note créée depuis un ticket aurait été refusée).
-- Garde-fou permanent : tests/lib/crypto.test.ts (« schéma : noms des champs chiffrés »).
ALTER TABLE "TicketNote" RENAME COLUMN "body" TO "text";
ALTER TABLE "CannedResponse" RENAME COLUMN "body" TO "text";
