import type { Metadata } from "next";
import { Newsreader } from "next/font/google";

import { AuthGuard } from "@/components/layout/auth-guard";
import { AppShell } from "@/components/layout/app-shell";

const display = Newsreader({ subsets: ["latin"], variable: "--font-editorial", display: "swap" });

// Título del Panel de control (/app); cada sección define el suyo en su layout.
export const metadata: Metadata = { title: "Panel de control" };

export default function AuthenticatedAppLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <AuthGuard>
      <div className={`mnemo-app ${display.variable}`}><AppShell>{children}</AppShell></div>
    </AuthGuard>
  );
}
