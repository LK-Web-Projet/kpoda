-- Notifications sur le téléphone (étape 9 quater, partie 3).
-- Texte discret par défaut : rien de personnel ne se lit écran verrouillé sans l'avoir choisi.
ALTER TABLE "User" ADD COLUMN "pushDetails" BOOLEAN NOT NULL DEFAULT false;

-- Un appareil = une connexion : la supprimer (déconnexion, « Mes appareils », suppression du compte) coupe ses notifications.
CREATE TABLE "PushDevice" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "sessionId" TEXT NOT NULL,
    "pushEndpoint" TEXT NOT NULL,
    "endpointHash" TEXT NOT NULL,
    "pushPublic" TEXT NOT NULL,
    "pushAuth" TEXT NOT NULL,
    "lastSentAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PushDevice_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "PushDevice_pushEndpoint_chiffre" CHECK ("pushEndpoint" ~ '^enc:v[0-9]+:'),
    CONSTRAINT "PushDevice_pushAuth_chiffre" CHECK ("pushAuth" ~ '^enc:v[0-9]+:')
);
CREATE UNIQUE INDEX "PushDevice_sessionId_key" ON "PushDevice"("sessionId");
CREATE UNIQUE INDEX "PushDevice_endpointHash_key" ON "PushDevice"("endpointHash");
CREATE INDEX "PushDevice_userId_idx" ON "PushDevice"("userId");
ALTER TABLE "PushDevice" ADD CONSTRAINT "PushDevice_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "PushDevice" ADD CONSTRAINT "PushDevice_sessionId_fkey" FOREIGN KEY ("sessionId") REFERENCES "Session"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Clés de signature des envois : une seule ligne, créée par l'application au premier usage.
CREATE TABLE "PushKey" (
    "id" TEXT NOT NULL,
    "vapidPublic" TEXT NOT NULL,
    "vapidSecret" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PushKey_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "PushKey_vapidSecret_chiffre" CHECK ("vapidSecret" ~ '^enc:v[0-9]+:')
);

-- Réservées à l'application, comme toutes les tables.
ALTER TABLE "PushDevice" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "PushKey" ENABLE ROW LEVEL SECURITY;
