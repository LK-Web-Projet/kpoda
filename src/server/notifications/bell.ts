import "server-only";
import { getProfile } from "@/core/profile";
import { countNews } from "@/core/use-cases";
import { profileDeps, serviceDeps } from "@/server/services/deps";

/** Nombre de la cloche ; `countedAt` : heure du serveur, pour garder le plus récent. */
export type BellCount = { readonly unread: number; readonly waiting: number; readonly countedAt: number };

export async function bellCount(userId: string): Promise<BellCount> {
  const { notifications } = await getProfile(profileDeps(), userId);
  const { unread, waiting, now } = await countNews(serviceDeps(), { userId, preferences: notifications });
  return { unread, waiting, countedAt: now.getTime() };
}
