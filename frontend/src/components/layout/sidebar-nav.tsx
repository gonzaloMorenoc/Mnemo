"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { X } from "lucide-react";

import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { NAV_SECTIONS } from "@/components/layout/nav";

interface SidebarNavProps {
  mobile?: boolean;
  onClose?: () => void;
}

export function SidebarNav({ mobile = false, onClose }: SidebarNavProps) {
  const pathname = usePathname();

  return (
    <div className="flex h-full flex-col">
      <div className="flex min-h-16 items-center justify-between px-6">
        <Link href="/app" className="flex items-center gap-2.5" onClick={onClose}>
          <svg width="32" height="32" viewBox="0 0 34 32" aria-hidden="true">
            <path fill="#142a89" d="M1 7 9 2v22l-8 5Zm12 0 8-5v22l-8 5Zm12 0 8-5v22l-8 5Z" />
            <path fill="#395cf3" d="m9 2 8 5v16l-8-5Zm12 0 8 5v16l-8-5Z" />
            <path fill="#8ca7ff" d="m9 2 8 5-4 2.5-8-5Zm12 0 8 5-4 2.5-8-5Z" />
          </svg>
          <span className="text-[22px] font-extrabold tracking-[-.055em] text-[#162343]">Mnemo</span>
        </Link>
        {mobile && (
          <Button variant="ghost" size="icon" onClick={onClose} aria-label="Cerrar menú">
            <X size={16} />
          </Button>
        )}
      </div>

      <nav aria-label="Principal" className="space-y-4 px-3.5 pt-4">
        {NAV_SECTIONS.map((section, i) => (
          <div key={section.title ?? `untitled-${i}`} className="space-y-0.5">
            {section.title && (
              <p className="px-3 pb-1.5 pt-1 font-mono text-[10px] font-semibold uppercase tracking-[.13em] text-slate-500">
                {section.title}
              </p>
            )}
            {section.items.map((item) => {
              const Icon = item.icon;
              const active = pathname === item.href;
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  onClick={onClose}
                  aria-current={active ? "page" : undefined}
                  className={cn(
                    "flex items-center gap-3 rounded-lg px-3 py-2 text-[13px] font-semibold transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/60 focus-visible:ring-offset-2",
                    active
                      ? "bg-[#e9eeff] text-[#2346c6]"
                      : "text-[#475369] hover:bg-slate-100 hover:text-slate-950",
                  )}
                >
                  <Icon size={17} strokeWidth={active ? 2 : 1.65} aria-hidden />
                  {item.label}
                </Link>
              );
            })}
          </div>
        ))}
      </nav>

      <p className="mt-auto px-6 py-6 text-xs text-slate-500">
        Mnemo · Memoria de QA
      </p>
    </div>
  );
}
