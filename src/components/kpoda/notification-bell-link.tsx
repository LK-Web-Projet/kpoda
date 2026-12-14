"use client";

/**
 * Cloche et sa pastille. L'en-tête n'est pas recalculé à chaque changement de page : quand la liste
 * vient d'être vue (<NotificationsSeen />), la pastille s'efface ici même, sans attendre le serveur.
 *
 * Une notification arrive pendant que Kpoda est ouvert : la page se met à jour seule. Retour dans Kpoda après
 * une minute ou plus : seul le nombre est redemandé (une saisie en cours n'est pas touchée).
 */
import { Bell } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState, useSyncExternalStore } from "react";
import { bellCountAction, markNotificationsSeenAction } from "@/server/actions/notifications";

/** Heure (du serveur) à laquelle la liste a été vue pour la dernière fois dans cette page ouverte. */
let seenAt = 0;
const listeners = new Set<() => void>();
const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => void listeners.delete(listener);
};

type Count = { unread: number; waiting: number; countedAt: number };

const RECOUNT_AFTER_MS = 60_000;

/** Le nombre le plus récent : celui de la page, ou celui redemandé depuis. */
function useLiveCount(fromPage: Count): Count {
  const [live, setLive] = useState<Count | null>(null);
  const router = useRouter();
  useEffect(() => {
    let last = Date.now();
    const onMessage = (event: MessageEvent) => {
      if ((event.data as { type?: unknown } | null)?.type !== "kpoda-nouvelle") return;
      last = Date.now();
      router.refresh();
    };
    const onReturn = () => {
      if (document.visibilityState !== "visible" || Date.now() - last < RECOUNT_AFTER_MS) return;
      last = Date.now();
      // Lue ici, pas avec usePathname() : la cloche est dans le cadre commun, préparé avant de connaître la page.
      if (window.location.pathname === "/notifications") router.refresh();
      else
        bellCountAction()
          .then((count) => count && setLive(count))
          .catch(() => undefined);
    };
    // Absent sur un navigateur ancien ou une adresse sans https.
    const worker = "serviceWorker" in navigator ? navigator.serviceWorker : null;
    worker?.addEventListener("message", onMessage);
    document.addEventListener("visibilitychange", onReturn);
    return () => {
      worker?.removeEventListener("message", onMessage);
      document.removeEventListener("visibilitychange", onReturn);
    };
  }, [router]);
  return live && live.countedAt > fromPage.countedAt ? live : fromPage;
}

export function NotificationBellLink(fromPage: Count) {
  const { unread, waiting, countedAt } = useLiveCount(fromPage);
  const seen = useSyncExternalStore(
    subscribe,
    () => seenAt,
    () => 0,
  );
  const count = (countedAt > seen ? unread : 0) + waiting;
  return (
    <Link
      href="/notifications"
      aria-label={count === 0 ? "Notifications" : `Notifications, ${count === 1 ? "1 nouvelle" : `${count} nouvelles`}`}
      className="relative inline-flex size-12 shrink-0 items-center justify-center rounded-control text-foreground outline-none hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring/50 max-md:ios:glass max-md:ios:rounded-full"
    >
      <Bell aria-hidden className="size-6" />
      {count > 0 ? (
        <span
          aria-hidden
          className="absolute top-1 right-0.5 flex h-5 min-w-5 items-center justify-center rounded-full bg-late px-1 text-xs font-bold text-background ring-2 ring-background"
        >
          {count > 9 ? "9+" : count}
        </span>
      ) : null}
    </Link>
  );
}

/** Dans la page « Notifications » : la liste affichée à `upTo` est vue, la pastille s'efface. */
export function NotificationsSeen({ upTo }: { upTo: number }) {
  useEffect(() => {
    markNotificationsSeenAction(upTo)
      .then((at) => {
        if (at === null) return;
        seenAt = Math.max(seenAt, at);
        for (const listener of listeners) listener();
      })
      .catch(() => undefined);
  }, [upTo]);
  return null;
}
