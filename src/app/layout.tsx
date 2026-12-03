import type { Metadata, Viewport } from "next";
import { Inter, Plus_Jakarta_Sans } from "next/font/google";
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
};

export const viewport: Viewport = {
  // Couleur de la barre du navigateur mobile : sable (clair) / nuit (sombre)
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#FBF8F3" },
    { media: "(prefers-color-scheme: dark)", color: "#0A1428" },
  ],
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html
      lang="fr"
      className={`${inter.variable} ${plusJakarta.variable} h-full antialiased`}
    >
      <body className="min-h-full flex flex-col">{children}</body>
    </html>
  );
}
