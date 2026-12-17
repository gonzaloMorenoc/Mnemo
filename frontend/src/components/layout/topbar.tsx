"use client";

import { ChevronRight, Menu, LogOut } from "lucide-react";
import { usePathname, useRouter } from "next/navigation";

import { useAuth } from "@/components/providers/auth-provider";
import { OrgSwitcher } from "@/components/layout/org-switcher";
import { ProjectSwitcher } from "@/components/layout/project-switcher";
import { crumbForPath } from "@/components/layout/nav";
import { Button } from "@/components/ui/button";
import { truncate } from "@/lib/utils";

interface TopbarProps {
  onOpenMobileMenu: () => void;
}

export function Topbar({ onOpenMobileMenu }: TopbarProps) {
  const pathname = usePathname();
  const router = useRouter();
  const { signOut, user } = useAuth();

  // El header ya no repite el h1 de la página: es contexto (org) + ruta.
  const crumb = crumbForPath(pathname);

  return (
    <header className="sticky top-0 z-20 flex h-16 items-center justify-between border-b gap-2 border-[#dfe3e9] bg-white px-2 sm:px-4 md:px-6">
      <div className="flex min-w-0 items-center gap-1 sm:gap-2">
        <Button
          variant="ghost"
          size="icon"
          className="shrink-0 md:hidden"
          onClick={onOpenMobileMenu}
          aria-label="Abrir menú"
        >
          <Menu size={16} />
        </Button>
        <OrgSwitcher />
        <ProjectSwitcher />
        {crumb && (
          <nav
            aria-label="Ruta de navegación"
            className="hidden min-w-0 items-center gap-1.5 text-sm xl:flex"
          >
            <ChevronRight size={14} className="shrink-0 text-zinc-300" />
            {crumb.section && (
              <>
                <span className="hidden text-zinc-500 sm:inline">{crumb.section}</span>
                <ChevronRight size={14} className="hidden shrink-0 text-zinc-300 sm:inline" />
              </>
            )}
            <span className="truncate font-medium text-zinc-900">{crumb.label}</span>
          </nav>
        )}
      </div>

      <div className="flex shrink-0 items-center gap-2">
        <span className="hidden items-center gap-2 text-xs font-medium text-slate-600 lg:inline-flex">
          <span aria-hidden className="grid size-8 place-items-center rounded-full bg-[#e6ecff] text-sm font-bold text-[#2645bb]">
            {user?.email?.charAt(0).toUpperCase()}
          </span>
          {truncate(user?.email ?? "sesión sin email")}
        </span>
        <Button
          variant="ghost"
          size="icon"
          title="Cerrar sesión"
          aria-label="Cerrar sesión"
          onClick={async () => {
            await signOut();
            router.replace("/login");
          }}
        >
          <LogOut size={17} />
        </Button>
      </div>
    </header>
  );
}
