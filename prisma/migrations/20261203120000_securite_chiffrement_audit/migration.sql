-- Étape 1 – Socle technique (documentation/securite.md, sections 5.1 et 5.3)
-- Migration écrite à la main : Prisma ne gère ni les contraintes CHECK ni les déclencheurs,
-- il les laisse en place sans les signaler comme écart avec le schéma.

-- ─── 1. Champs chiffrés : la base refuse toute valeur en clair ───────────────────
-- Format attendu : enc:v<version>:<…> (src/lib/crypto/aead.ts).
-- Dernier filet de sécurité si une écriture contournait l'extension Prisma.

ALTER TABLE "User"
  ADD CONSTRAINT "User_phone_chiffre" CHECK ("phone" ~ '^enc:v[0-9]+:');

ALTER TABLE "Contact"
  ADD CONSTRAINT "Contact_address_chiffre" CHECK ("address" ~ '^enc:v[0-9]+:');

ALTER TABLE "ServiceAccount"
  ADD CONSTRAINT "ServiceAccount_identifiers_chiffre" CHECK ("identifiers" ~ '^enc:v[0-9]+:'),
  ADD CONSTRAINT "ServiceAccount_holderName_chiffre" CHECK ("holderName" IS NULL OR "holderName" ~ '^enc:v[0-9]+:');

ALTER TABLE "Message"
  ADD CONSTRAINT "Message_body_chiffre" CHECK ("body" IS NULL OR "body" ~ '^enc:v[0-9]+:');

ALTER TABLE "StaffUser"
  ADD CONSTRAINT "StaffUser_mfaSecret_chiffre" CHECK ("mfaSecret" IS NULL OR "mfaSecret" ~ '^enc:v[0-9]+:');

-- ─── 2. Journal d'audit en ajout seul ───────────────────────────────────────────
-- Toute modification, suppression ou vidage est refusé, quel que soit l'utilisateur SQL.
-- Purge légale (durée de conservation) : par le propriétaire de la table, en désactivant
-- explicitement ces déclencheurs le temps de l'opération, et en le traçant.

CREATE FUNCTION "kpoda_audit_log_ajout_seul"() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'AuditLog est en ajout seul : % interdit', TG_OP
    USING ERRCODE = 'insufficient_privilege';
END;
$$;

CREATE TRIGGER "AuditLog_ajout_seul"
  BEFORE UPDATE OR DELETE ON "AuditLog"
  FOR EACH ROW EXECUTE FUNCTION "kpoda_audit_log_ajout_seul"();

CREATE TRIGGER "AuditLog_ajout_seul_vidage"
  BEFORE TRUNCATE ON "AuditLog"
  FOR EACH STATEMENT EXECUTE FUNCTION "kpoda_audit_log_ajout_seul"();
