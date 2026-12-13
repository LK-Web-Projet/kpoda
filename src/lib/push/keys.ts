/**
 * Clés qui signent les notifications (VAPID) : le navigateur n'accepte que les messages de Kpoda.
 * Créées au premier usage et gardées en base (clé secrète chiffrée) : rien à ajouter chez l'hébergeur, et le
 * site, le worker et le réveil ont toujours les mêmes. Les changer obligerait chaque appareil à se réabonner.
 */
import "server-only";
import { generateVAPIDKeys } from "web-push";
import { Prisma } from "@/generated/prisma/client";
import { db } from "@/lib/db";

export type PushKeys = { readonly publicKey: string; readonly privateKey: string };

const ROW = "vapid";
let cached: PushKeys | undefined;

async function stored(): Promise<PushKeys | null> {
  const row = await db.pushKey.findUnique({ where: { id: ROW }, select: { vapidPublic: true, vapidSecret: true } });
  return row ? { publicKey: row.vapidPublic, privateKey: row.vapidSecret } : null;
}

export async function pushKeys(): Promise<PushKeys> {
  if (cached) return cached;
  let keys = await stored();
  if (!keys) {
    const { publicKey, privateKey } = generateVAPIDKeys();
    try {
      await db.pushKey.create({ data: { id: ROW, vapidPublic: publicKey, vapidSecret: privateKey } });
      keys = { publicKey, privateKey };
    } catch (error) {
      // Deux premiers usages en même temps : celles enregistrées d'abord servent à tous.
      if (!(error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002")) throw error;
      keys = await stored();
      if (!keys) throw error;
    }
  }
  return (cached = keys);
}
