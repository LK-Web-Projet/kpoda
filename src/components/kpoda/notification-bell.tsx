import "server-only";
import { unstable_rethrow } from "next/navigation";
import { Suspense } from "react";
import { getProfile } from "@/core/profile";
import { countNews } from "@/core/use-cases";
import { logger } from "@/lib/logger";
import { requireMember } from "@/server/auth/session";
import { profileDeps, serviceDeps } from "@/server/services/deps";
import { NotificationBellLink } from "./notification-bell-link";

/** Cloche de l'en-tête : le nombre arrive après la page, sans jamais la retarder ni la casser. */
export function NotificationBell() {
  return (
    <Suspense fallback={<NotificationBellLink unread={0} waiting={0} countedAt={0} />}>
      <CountedBell />
    </Suspense>
  );
}

async function CountedBell() {
  const session = await requireMember();
  return <NotificationBellLink {...await countFor(session.userId)} />;
}

async function countFor(userId: string) {
  try {
    const { notifications } = await getProfile(profileDeps(), userId);
    const { unread, waiting, now } = await countNews(serviceDeps(), { userId, preferences: notifications });
    return { unread, waiting, countedAt: now.getTime() };
  } catch (error) {
    unstable_rethrow(error);
    logger.error("Cloche : nombre indisponible", { error: error instanceof Error ? error.message : String(error) });
    return { unread: 0, waiting: 0, countedAt: 0 };
  }
}
