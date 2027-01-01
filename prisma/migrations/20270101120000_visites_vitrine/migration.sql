-- Visites de la vitrine, mesurées par Kpoda lui-même (src/core/analytics/site-visit.ts).
-- Ni cookie, ni adresse IP, ni nom : la page, la provenance, l'appareil, le pays,
-- et une empreinte qui change chaque jour. Supprimées au bout de 24 mois (tâche retention-purge).
CREATE TABLE "SiteVisit" (
    "id" TEXT NOT NULL,
    "occurredAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "path" TEXT NOT NULL,
    "source" TEXT NOT NULL,
    "referrer" TEXT,
    "campaign" TEXT,
    "device" TEXT NOT NULL,
    "country" TEXT,
    "visitor" TEXT NOT NULL,

    CONSTRAINT "SiteVisit_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "SiteVisit_occurredAt_idx" ON "SiteVisit"("occurredAt");

-- Réservée à l'application, comme toutes les tables (migration 20261213200000).
ALTER TABLE "SiteVisit" ENABLE ROW LEVEL SECURITY;

-- Lue par le back-office (rubrique « Visites ») et par Metabase, comme les autres vues analytics.
CREATE OR REPLACE VIEW analytics.site_visits AS
SELECT "occurredAt" AS "occurred_at", analytics.jour("occurredAt") AS "day", "path", "source", "referrer", "campaign", "device", "country", "visitor"
FROM public."SiteVisit";
