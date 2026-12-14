-- Étape 10 – Données (documentation/donnees-et-ia.md, sections 5 et 6)
-- 1. Demandes de droits : d'où elles viennent, qui les a traitées.
-- 2. Services que plus personne ne suit : depuis quand (référence effacée 30 jours après).
-- 3. Schéma « analytics » : des vues sans nom, numéro, adresse, référence ni identifiant de compte.
--    Ce sont des vues, pas des copies : supprimer un compte l'en retire aussitôt, rien à recalculer.
--    Une migration qui change une colonne lue par une vue doit d'abord supprimer cette vue, puis la recréer.

-- ─── 1. Demandes de droits ───
ALTER TABLE "DataRequest"
  ADD COLUMN "origin" TEXT NOT NULL DEFAULT 'self',
  ADD COLUMN "handledBy" TEXT;
CREATE INDEX "DataRequest_status_createdAt_idx" ON "DataRequest"("status", "createdAt");
CREATE INDEX "DataRequest_userId_idx" ON "DataRequest"("userId");

-- ─── 2. Services sans personne ───
ALTER TABLE "ServiceAccount" ADD COLUMN "unfollowedAt" TIMESTAMP(3);

-- ─── 3. Schéma analytics ───
CREATE SCHEMA IF NOT EXISTS analytics;
REVOKE ALL ON SCHEMA analytics FROM PUBLIC;

-- Les dates sont enregistrées en UTC ; les jours sont ceux du Bénin.
CREATE OR REPLACE FUNCTION analytics.jour(instant timestamp) RETURNS date
LANGUAGE sql STABLE AS $$ SELECT ((instant AT TIME ZONE 'UTC') AT TIME ZONE 'Africa/Porto-Novo')::date $$;

-- Événements de plus de 24 mois : seul leur nombre par jour est gardé (tâche retention-purge).
CREATE TABLE IF NOT EXISTS analytics.event_archive (
  "day" date NOT NULL,
  "name" text NOT NULL,
  "source" text NOT NULL,
  "total" integer NOT NULL,
  PRIMARY KEY ("day", "name", "source")
);
ALTER TABLE analytics.event_archive ENABLE ROW LEVEL SECURITY;

-- Événements produit. « person » est un pseudonyme ; vide si la personne s'est opposée à la mesure d'usage.
CREATE OR REPLACE VIEW analytics.events AS
SELECT "occurredAt" AS "occurred_at", analytics.jour("occurredAt") AS "day", "name", "source", "subjectId" AS "person", "properties"
FROM public."AnalyticsEvent";

CREATE OR REPLACE VIEW analytics.events_daily AS
SELECT "day", "name", "source", sum("total")::int AS "total"
FROM (
  SELECT analytics.jour("occurredAt") AS "day", "name", "source", count(*) AS "total" FROM public."AnalyticsEvent" GROUP BY 1, 2, 3
  UNION ALL
  SELECT "day", "name", "source", "total" FROM analytics.event_archive
) AS compte
GROUP BY 1, 2, 3;

-- Jours où une personne s'est servie de Kpoda (site ou bot) : rétention.
CREATE OR REPLACE VIEW analytics.activity AS
SELECT DISTINCT "subjectId" AS "person", analytics.jour("occurredAt") AS "day", "source"
FROM public."AnalyticsEvent"
WHERE "subjectId" IS NOT NULL AND "source" IN ('web', 'whatsapp');

-- Un compte par ligne, sans identifiant : où en est-il de ses débuts ?
CREATE OR REPLACE VIEW analytics.accounts AS
SELECT
  analytics.jour(u."createdAt") AS "signed_up_on",
  u."signupChannel" AS "channel",
  u."acquisitionSource" AS "heard_from",
  u."deletedAt" IS NOT NULL AS "deleted",
  u."onboardedAt" IS NOT NULL AS "onboarded",
  EXISTS (SELECT 1 FROM public."Follow" f WHERE f."userId" = u."id" AND f."role" = 'owner') AS "has_service",
  EXISTS (
    SELECT 1 FROM public."Notification" n
    WHERE n."userId" = u."id" AND n."contactId" IS NULL AND n."status" IN ('sent', 'delivered', 'read')
  ) AS "reminded"
FROM public."User" u;

-- Une facture annoncée ou rappelée au moins une fois par ligne : a-t-elle été réglée, et à temps ?
CREATE OR REPLACE VIEW analytics.reminded_bills AS
SELECT
  a."providerCode" AS "provider",
  d."type"::text AS "type",
  d."amount",
  r."first_reminded_at",
  analytics.jour(r."first_reminded_at") AS "first_reminded_on",
  r."reminders",
  d."dueDate"::date AS "due_on",
  d."status"::text AS "status",
  CASE WHEN d."settledAt" >= r."first_reminded_at" THEN d."settledAt" END AS "settled_at",
  d."settledBy" AS "settled_by",
  CASE WHEN d."settledAt" >= r."first_reminded_at" AND d."dueDate" IS NOT NULL
    THEN analytics.jour(d."settledAt") <= d."dueDate"::date END AS "on_time"
FROM public."Due" d
JOIN public."ServiceAccount" a ON a."id" = d."serviceAccountId"
JOIN (
  SELECT e."dueId", min(COALESCE(n."sentAt", v."createdAt")) AS "first_reminded_at", count(DISTINCT e."id")::int AS "reminders"
  FROM public."EventDelivery" v
  JOIN public."DueEvent" e ON e."id" = v."dueEventId"
  JOIN public."Notification" n ON n."id" = v."notificationId" AND n."status" IN ('sent', 'delivered', 'read')
  WHERE v."outcome" = 'sent' AND e."type" NOT IN ('settled', 'partially_paid')
  GROUP BY 1
) r ON r."dueId" = d."id";

-- Messages par jour, moyen d'envoi et état.
CREATE OR REPLACE VIEW analytics.messages_daily AS
SELECT analytics.jour("createdAt") AS "day", "eventType" AS "type", "channel", "status", "contactId" IS NOT NULL AS "to_relative", count(*)::int AS "total"
FROM public."Notification" GROUP BY 1, 2, 3, 4, 5;

-- Vérifications chez les fournisseurs.
CREATE OR REPLACE VIEW analytics.provider_daily AS
SELECT analytics.jour("startedAt") AS "day", "providerCode" AS "provider", "status", count(*)::int AS "total", round(avg("durationMs"))::int AS "average_ms"
FROM public."SyncRun" GROUP BY 1, 2, 3;

-- Dernier choix de chaque compte vivant, par finalité. Les comptes sans choix n'y sont pas.
CREATE OR REPLACE VIEW analytics.consents AS
SELECT "purpose", "version", "granted", count(*)::int AS "accounts"
FROM (
  SELECT DISTINCT ON (c."userId", c."purpose") c."purpose", c."version", c."granted"
  FROM public."ConsentRecord" c JOIN public."User" u ON u."id" = c."userId" AND u."deletedAt" IS NULL
  ORDER BY c."userId", c."purpose", c."createdAt" DESC, c."id" DESC
) AS dernier
GROUP BY 1, 2, 3;

CREATE OR REPLACE VIEW analytics.data_requests AS
SELECT "type", "origin", "status", "createdAt" AS "created_at", "completedAt" AS "completed_at"
FROM public."DataRequest";

-- Comme pour les tables : rien pour les rôles de l'API automatique de l'hébergeur de la base.
DO $$
DECLARE
  r text;
BEGIN
  FOR r IN SELECT rolname FROM pg_roles WHERE rolname IN ('anon', 'authenticated') LOOP
    EXECUTE format('REVOKE ALL ON SCHEMA analytics FROM %I', r);
    EXECUTE format('REVOKE ALL ON ALL TABLES IN SCHEMA analytics FROM %I', r);
  END LOOP;
END $$;
