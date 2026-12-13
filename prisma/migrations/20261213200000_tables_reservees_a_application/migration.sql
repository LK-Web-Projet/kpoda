-- Les tables sont réservées à l'application (documentation/securite.md, section 2).
--
-- Kpoda lit et écrit avec le rôle propriétaire des tables : rien ne change pour lui.
-- Les rôles « anon » et « authenticated » appartiennent à l'API automatique de l'hébergeur de la base,
-- que Kpoda n'utilise pas : ils n'ont rien à faire ici. Sans ces rôles (base locale), cette partie est ignorée.

-- 1. Protection par ligne, sans aucune règle : tout autre rôle que le propriétaire ne voit rien.
DO $$
DECLARE
  t record;
BEGIN
  FOR t IN SELECT tablename FROM pg_tables WHERE schemaname = 'public' LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t.tablename);
  END LOOP;
END $$;

-- 2. Aucun droit pour ces rôles, sur les tables d'aujourd'hui et sur celles que créeront les prochaines migrations.
DO $$
DECLARE
  r text;
BEGIN
  FOR r IN SELECT rolname FROM pg_roles WHERE rolname IN ('anon', 'authenticated') LOOP
    EXECUTE format('REVOKE ALL ON ALL TABLES IN SCHEMA public FROM %I', r);
    EXECUTE format('REVOKE ALL ON ALL SEQUENCES IN SCHEMA public FROM %I', r);
    EXECUTE format('REVOKE ALL ON ALL FUNCTIONS IN SCHEMA public FROM %I', r);
    EXECUTE format('ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL ON TABLES FROM %I', r);
    EXECUTE format('ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL ON SEQUENCES FROM %I', r);
    EXECUTE format('ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL ON FUNCTIONS FROM %I', r);
  END LOOP;
END $$;
