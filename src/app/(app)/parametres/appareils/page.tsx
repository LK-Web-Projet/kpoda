import { CircleCheck, Smartphone } from "lucide-react";
import type { Metadata } from "next";
import { Suspense } from "react";
import { listDevices, METHOD_LABELS, type AuthMethod } from "@/core/auth";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { formatSyncStamp } from "@/core/format/date";
import { revokeSessionAction } from "@/server/actions/auth";
import { authDeps } from "@/server/auth/deps";
import { requireMember } from "@/server/auth/session";

export const metadata: Metadata = { title: "Mes appareils" };

/** Sessions actives et déconnexion à distance (documentation/securite.md, section 4.1). */
export default function Page({ searchParams }: PageProps<"/parametres/appareils">) {
  return (
    <div className="flex flex-col gap-6 py-2">
      <header className="flex flex-col gap-2">
        <h1 className="font-heading text-3xl font-bold">Mes appareils</h1>
        <p className="text-base text-muted-foreground">
          Votre compte est ouvert sur ces appareils. Un appareil inconnu ? Déconnectez-le.
        </p>
      </header>
      <Suspense fallback={<Skeleton className="h-48 w-full rounded-card" />}>
        <Devices searchParams={searchParams} />
      </Suspense>
    </div>
  );
}

async function Devices({ searchParams }: Pick<PageProps<"/parametres/appareils">, "searchParams">) {
  const session = await requireMember();
  const devices = await listDevices(authDeps(), session);
  const { deconnecte } = await searchParams;
  const now = new Date();

  return (
    <>
      {deconnecte === "1" ? (
        <p role="status" className="flex items-center gap-2 rounded-control bg-ok-bg px-3.5 py-3 font-medium text-ok">
          <CircleCheck aria-hidden className="size-5" /> Appareil déconnecté.
        </p>
      ) : null}
      <ul className="flex flex-col gap-3">
        {devices.map((device) => (
          <li key={device.id} className="flex flex-col gap-3 rounded-card bg-card p-4 shadow-card ring-1 ring-border">
            <div className="flex items-start gap-3">
              <Smartphone aria-hidden className="mt-0.5 size-6 shrink-0 text-muted-foreground" />
              <div className="flex flex-1 flex-col">
                <p className="text-base font-semibold">
                  {device.device}
                  {device.current ? (
                    <span className="ml-2 rounded-full bg-ok-bg px-2 py-0.5 text-sm font-semibold text-ok">Cet appareil</span>
                  ) : null}
                </p>
                <p className="text-sm text-muted-foreground">
                  {device.method && device.method in METHOD_LABELS ? `${METHOD_LABELS[device.method as AuthMethod]} · ` : ""}
                  Actif {formatSyncStamp(device.lastSeenAt, now)}
                </p>
              </div>
            </div>
            <form action={revokeSessionAction}>
              <input type="hidden" name="sessionId" value={device.id} />
              <Button type="submit" variant={device.current ? "outline" : "destructive"} size="sm">
                {device.current ? "Me déconnecter" : "Déconnecter cet appareil"}
              </Button>
            </form>
          </li>
        ))}
      </ul>
    </>
  );
}
