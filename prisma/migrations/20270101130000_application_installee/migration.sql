-- Application installée : le compte a-t-il ouvert Kpoda depuis l'icône de son téléphone (ou ordinateur) ?
-- Rempli à l'ouverture depuis l'icône (src/components/kpoda/app-open.tsx). Rien pour les comptes existants :
-- ils seront marqués à leur prochaine ouverture depuis l'icône.
ALTER TABLE "User"
  ADD COLUMN "appInstalledAt" TIMESTAMP(3),
  ADD COLUMN "appOpenedAt" TIMESTAMP(3),
  ADD COLUMN "appPlatform" TEXT;

-- Rubrique « Visites » et Metabase : une ligne par compte qui a installé l'application, sans identifiant.
CREATE OR REPLACE VIEW analytics.app_installs AS
SELECT analytics.jour("appInstalledAt") AS "installed_on", analytics.jour("appOpenedAt") AS "last_opened_on", "appPlatform" AS "platform"
FROM public."User"
WHERE "appInstalledAt" IS NOT NULL AND "deletedAt" IS NULL;
