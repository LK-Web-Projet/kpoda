-- Étape 7 bis : deux cases par service suivi (documentation/idéé.md, section 11).
-- Les suivis existants gardent tous leurs messages (true).

-- AlterTable
ALTER TABLE "Follow" ADD COLUMN     "notifyNew" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN     "notifyReminders" BOOLEAN NOT NULL DEFAULT true;
