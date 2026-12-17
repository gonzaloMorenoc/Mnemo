import type { Metadata } from "next";
import { Manrope, JetBrains_Mono, Newsreader } from "next/font/google";

import { AppProviders } from "@/components/providers/app-providers";

import "./globals.css";

const display = Newsreader({ subsets: ["latin"], variable: "--font-editorial", display: "swap" });
const sans = Manrope({ subsets: ["latin"], variable: "--font-sans-loaded", display: "swap" });
const mono = JetBrains_Mono({ subsets: ["latin"], variable: "--font-mono-loaded", display: "swap" });

export const metadata: Metadata = {
  // Cada página pone su título; la plantilla añade la marca: «Continuidad · Mnemo».
  title: { default: "Mnemo · Memoria de QA", template: "%s · Mnemo" },
  description: "Memoria de QA: el conocimiento del proyecto se queda cuando el consultor rota. Actas firmadas, verificables sin cuenta.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html className={`${sans.variable} ${mono.variable} ${display.variable}`} lang="es">
      <body className="antialiased">
        <AppProviders>{children}</AppProviders>
      </body>
    </html>
  );
}
