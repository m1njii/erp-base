"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  ArrowLeftRight,
  FileSpreadsheet,
  Grid2x2,
  Package,
  Truck,
  Wrench,
} from "lucide-react";
import { cn } from "@/components/ui/cn";

const RUTAS_ALMACEN = [
  {
    href: "/almacen/productos",
    label: "Productos",
    Icon: Package,
  },
  {
    href: "/almacen/kardex",
    label: "Kardex",
    Icon: FileSpreadsheet,
  },
  {
    href: "/almacen/movimientos",
    label: "Movimientos",
    Icon: ArrowLeftRight,
  },
  {
    href: "/almacen/zonificacion",
    label: "Zonificacion",
    Icon: Grid2x2,
  },
  {
    href: "/almacen/despachos",
    label: "Despachos",
    Icon: Truck,
  },
  {
    href: "/almacen/herramientas",
    label: "Herramientas",
    Icon: Wrench,
  },
] as const;

export function AlmacenSubnav() {
  const pathname = usePathname();

  return (
    <nav
      aria-label="Submodulos de Almacen"
      className="no-print flex w-full items-center gap-1.5 overflow-x-auto rounded-[var(--radius-surface)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-1.5 shadow-xs"
    >
      {RUTAS_ALMACEN.map((item) => {
        const Icon = item.Icon;
        const activo =
          pathname === item.href || pathname.startsWith(`${item.href}/`);
        return (
          <Link
            key={item.href}
            href={item.href}
            aria-current={activo ? "page" : undefined}
            className={cn(
              "inline-flex min-h-11 shrink-0 items-center gap-2 rounded-[var(--radius-control)] px-3.5 py-2 text-xs sm:text-sm font-semibold transition-colors whitespace-nowrap",
              activo
                ? "bg-[var(--brand-crimson)] text-[var(--text-inverse)] shadow-xs"
                : "text-[var(--text-secondary)] hover:bg-[var(--bg-muted)] hover:text-[var(--text-primary)]"
            )}
          >
            <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>{item.label}</span>
          </Link>
        );
      })}
    </nav>
  );
}
