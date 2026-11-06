"use client";

import { Armchair } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { cn } from "../ui/cn";
import { NAV_ITEMS } from "./nav";
import { SensorStatusCard } from "./SensorStatusCard";

function isActive(pathname: string, href: string) {
  return href === "/" ? pathname === "/" : pathname === href || pathname.startsWith(`${href}/`);
}

export function Sidebar() {
  const pathname = usePathname();
  return (
    <aside className="fixed inset-y-0 left-0 z-20 flex w-[var(--width-sidebar)] flex-col border-r border-sidebar-border bg-surface px-4 py-6">
      <Link href="/" className="mb-8 flex items-center gap-2.5 px-2">
        <span className="inline-flex size-9 items-center justify-center rounded-[10px] bg-primary text-white">
          <Armchair size={20} strokeWidth={2.2} aria-hidden />
        </span>
        <span className="text-[19px] font-extrabold tracking-[-0.01em] text-heading">SitSense</span>
      </Link>

      <nav aria-label="주요 메뉴">
        <ul className="space-y-1">
          {NAV_ITEMS.map(({ href, label, icon: Icon }) => {
            const active = isActive(pathname, href);
            return (
              <li key={href}>
                <Link
                  href={href}
                  aria-current={active ? "page" : undefined}
                  className={cn(
                    "flex h-10 items-center gap-3 rounded-[10px] px-3 text-[14px] font-semibold transition-colors",
                    active ? "bg-primary text-white" : "text-body hover:bg-primary-soft hover:text-heading",
                  )}
                >
                  <Icon size={18} aria-hidden />
                  {label}
                </Link>
              </li>
            );
          })}
        </ul>
      </nav>

      <div className="mt-auto">
        <SensorStatusCard />
      </div>
    </aside>
  );
}
