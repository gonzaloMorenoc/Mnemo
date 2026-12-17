"use client";

import { useEffect, useRef } from "react";

import { SidebarNav } from "@/components/layout/sidebar-nav";
import { Topbar } from "@/components/layout/topbar";
import { OrgGate } from "@/components/org/OrgGate";
import { ServerWakingBanner } from "@/components/warmup/ServerWakingBanner";
import { OrgProvider } from "@/components/providers/org-provider";
import { ProjectProvider } from "@/components/providers/project-provider";

export function AppShell({ children }: { children: React.ReactNode }) {
  const drawer = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const wide = window.matchMedia("(min-width: 768px)");
    const close = () => { if (wide.matches) drawer.current?.close(); };
    wide.addEventListener("change", close);
    return () => wide.removeEventListener("change", close);
  }, []);

  return (
    <div className="relative min-h-screen bg-[color:var(--background)]">
      <div className="grid min-h-screen grid-cols-1 md:grid-cols-[236px_1fr]">
        {/* sticky: al hacer scroll en una página larga la columna se quedaba en blanco */}
        <aside className="sticky top-0 hidden h-screen overflow-y-auto border-r border-zinc-200 bg-white md:block">
          <SidebarNav />
        </aside>

        <main className="relative min-w-0">
          <OrgProvider>
            <ProjectProvider>
              <Topbar onOpenMobileMenu={() => drawer.current?.showModal()} />
              <div className="mx-auto w-full max-w-6xl px-4 py-6 md:px-8">
                <ServerWakingBanner />
                <OrgGate>{children}</OrgGate>
              </div>
            </ProjectProvider>
          </OrgProvider>
        </main>
      </div>

      <dialog ref={drawer} aria-label="Menú principal"
        className="fixed inset-y-0 left-0 m-0 h-dvh max-h-none w-72 max-w-[88vw] overflow-y-auto bg-white p-0 text-inherit backdrop:bg-slate-950/35"
        onClick={e => { if (e.target === e.currentTarget && e.clientX > e.currentTarget.clientWidth) drawer.current?.close(); }}>
        <SidebarNav mobile onClose={() => drawer.current?.close()} />
      </dialog>
    </div>
  );
}
