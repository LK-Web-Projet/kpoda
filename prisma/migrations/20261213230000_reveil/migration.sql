-- Réveil automatique (étape 9 quater, partie 2) : où en est chaque tâche quand le worker ne tourne pas.
-- Une ligne par tâche, plus la ligne « reveil » : verrou du passage et empreinte du secret attendu.
CREATE TABLE "ScheduledTask" (
    "name" TEXT NOT NULL,
    "startedAt" TIMESTAMP(3),
    "finishedAt" TIMESTAMP(3),
    "succeededAt" TIMESTAMP(3),
    "lockedUntil" TIMESTAMP(3),
    "tokenHash" TEXT,
    "result" JSONB,
    "error" TEXT,

    CONSTRAINT "ScheduledTask_pkey" PRIMARY KEY ("name")
);

-- Réservée à l'application, comme toutes les tables.
ALTER TABLE "ScheduledTask" ENABLE ROW LEVEL SECURITY;
