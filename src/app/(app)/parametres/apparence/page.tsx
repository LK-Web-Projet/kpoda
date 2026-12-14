import type { Metadata } from "next";
import { SettingsPage } from "@/components/kpoda/settings-page";
import { ThemeSwitcher } from "@/components/kpoda/theme-switcher";

export const metadata: Metadata = { title: "Apparence" };

/** Clair, sombre, ou comme le téléphone : gardé sur cet appareil. */
export default function Page() {
  return (
    <SettingsPage title="Apparence" intro="Le changement se voit tout de suite, sur cet appareil seulement.">
      <ThemeSwitcher legend="Couleurs de l'écran" />
    </SettingsPage>
  );
}
