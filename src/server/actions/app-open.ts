"use server";

/** Ouverture de Kpoda depuis l'icône de l'application installée (src/components/kpoda/app-open.tsx). */
import { headers } from "next/headers";
import { db } from "@/lib/db";
import { appPlatformOf } from "@/lib/install";
import { recordAppOpen } from "@/lib/stores/app-install";
import { memberSession, toActionState } from "./helpers";

export async function appOpenedAction(): Promise<void> {
  try {
    const session = await memberSession();
    await recordAppOpen(db, session.userId, appPlatformOf((await headers()).get("user-agent")), new Date());
  } catch (error) {
    toActionState(error, "noter l'ouverture depuis l'icône");
  }
}
