import type { Metadata, Viewport } from "next";
import { Inter, Plus_Jakarta_Sans } from "next/font/google";
import { InstallScript } from "@/components/kpoda/install-script";
import { ServiceWorker } from "@/components/kpoda/service-worker";
import { ThemeWatcher } from "@/components/kpoda/theme";
import { ThemeScript } from "@/components/kpoda/theme-script";
import { Toaster } from "@/components/ui/sonner";
import { THEME_BAR_COLORS } from "@/lib/theme";
import "./globals.css";

// Polices de la charte graphique (documentation/charte-graphique.md, section 6)
const inter = Inter({
  variable: "--font-sans",
  subsets: ["latin"],
});

const plusJakarta = Plus_Jakarta_Sans({
  variable: "--font-display",
  subsets: ["latin"],
  weight: ["600", "700", "800"],
});

export const metadata: Metadata = {
  title: {
    default: "Kpoda",
    template: "%s · Kpoda",
  },
  description: "Suivez toutes vos factures au même endroit.",
  applicationName: "Kpoda",
  authors: [{ name: "lk.corp solution" }],
  // iPhone : nom et affichage une fois ajoutée à l'écran d'accueil (le reste vient de manifest.ts).
  appleWebApp: { capable: true, title: "Kpoda", statusBarStyle: "default" },
};

export const viewport: Viewport = {
  // Couleur de la barre du navigateur mobile : sable (clair) / nuit (sombre), définie dans src/lib/theme.ts
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: THEME_BAR_COLORS.light },
    { media: "(prefers-color-scheme: dark)", color: THEME_BAR_COLORS.dark },
  ],
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    // suppressHydrationWarning : le script de thème modifie la classe de <html> avant React.
    <html
      lang="fr"
      className={`${inter.variable} ${plusJakarta.variable} h-full antialiased`}
      suppressHydrationWarning
    >
      <head>
        <ThemeScript />
        <InstallScript />
      </head>
      <body className="flex min-h-full flex-col">
        <ThemeWatcher />
        {children}
        <Toaster />
        <ServiceWorker />
      </body>
    </html>
  );
}
