import type { Metadata } from "next";
import { InstallSettings } from "@/components/kpoda/install-app";
import { SettingsPage } from "@/components/kpoda/settings-page";

export const metadata: Metadata = { title: "Installer Kpoda" };

/** Mettre Kpoda sur l'écran d'accueil : bouton, ou marche à suivre selon l'appareil. */
export default function Page() {
  return (
    <SettingsPage title="Installer Kpoda" intro="Ouvrez vos factures d'un seul geste, comme une application.">
      <InstallSettings />
    </SettingsPage>
  );
}
