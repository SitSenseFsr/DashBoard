import { Crosshair, History, LayoutDashboard, Settings, type LucideIcon } from "lucide-react";

export interface NavItem {
  href: string;
  label: string;
  icon: LucideIcon;
}

export const NAV_ITEMS: readonly NavItem[] = [
  { href: "/", label: "실시간", icon: LayoutDashboard },
  { href: "/history", label: "기록", icon: History },
  { href: "/calibration", label: "Calibration", icon: Crosshair },
  { href: "/settings", label: "설정", icon: Settings },
];
