"use client";

import { useState, type ReactNode } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useQueryClient } from "@tanstack/react-query";
import {
  Building2,
  ClipboardList,
  FileText,
  KeyRound,
  LogOut,
  PackageSearch,
  ShoppingCart,
  AlertTriangle,
} from "lucide-react";
import { CambiarPasswordModal } from "@/components/auth/CambiarPasswordModal";
import { RealtimeSync } from "@/components/providers/RealtimeSync";
import { cerrarSesionAction } from "@/features/auth/actions";
import { useCarritoPortal } from "@/features/portal-cliente/components/portal-carrito";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { cn } from "@/components/ui/cn";

export interface PortalClienteInfo {
  id: string;
  razon_social: string;
  condicion_habitual: string;
  es_moroso: boolean;
  bloqueado_venta: boolean;
}

interface NavItem {
  slug: "catalogo" | "nuevo-pedido" | "mis-pedidos" | "estado-cuenta";
  label: string;
  mobileLabel: string;
  Icon: typeof PackageSearch;
}

const NAV_ITEMS: NavItem[] = [
  {
    slug: "catalogo",
    label: "Catalogo",
    mobileLabel: "Catalogo",
    Icon: PackageSearch,
  },
  {
    slug: "nuevo-pedido",
    label: "Nuevo Pedido",
    mobileLabel: "Pedido",
    Icon: ShoppingCart,
  },
  {
    slug: "mis-pedidos",
    label: "Mis Pedidos",
    mobileLabel: "Pedidos",
    Icon: ClipboardList,
  },
  {
    slug: "estado-cuenta",
    label: "Estado de Cuenta",
    mobileLabel: "Cuenta",
    Icon: FileText,
  },
];

export function PortalShell({
  cliente,
  tcTiendaVenta,
  children,
}: {
  cliente: PortalClienteInfo;
  tcTiendaVenta: number;
  children: ReactNode;
}) {
  const pathname = usePathname();
  const router = useRouter();
  const queryClient = useQueryClient();
  const [saliendo, setSaliendo] = useState(false);
  const [modalPasswordAbierto, setModalPasswordAbierto] = useState(false);

  const { totalUnidades } = useCarritoPortal(cliente.id);
  const basePath = pathname.startsWith("/portal") ? "/portal" : "";

  const manejarSalir = async () => {
    setSaliendo(true);
    try {
      await cerrarSesionAction();
      queryClient.clear();
      router.replace("/login");
      router.refresh();
    } finally {
      setSaliendo(false);
    }
  };

  return (
    <div className="min-h-[100dvh] flex flex-col bg-[var(--bg-canvas)]">
      {/* Cabecera limpia enfocada exclusivamente al cliente B2B/B2C */}
      <header className="no-print sticky top-0 z-30 w-full bg-[var(--sidebar-bg)] text-[var(--sidebar-fg)] shadow-sm">
        <div className="mx-auto flex max-w-[1280px] items-center justify-between gap-3 px-3 py-2.5 sm:px-5">
          <Link
            href={`${basePath}/catalogo`}
            className="flex items-center gap-2.5 rounded-md px-1 py-0.5 hover:bg-white/10"
          >
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[#0d9488] font-tabular text-xs font-bold tracking-wider text-white">
              FMX
            </span>
            <span className="leading-tight">
              <span className="block text-sm font-bold tracking-tight text-white">
                FERREMAX INDUSTRIAL
              </span>
              <span className="block text-[11px] text-teal-200">
                Portal B2B de Clientes
              </span>
            </span>
          </Link>

          {/* Navegacion principal en tablet/escritorio */}
          <nav
            aria-label="Navegacion del portal de clientes"
            className="hidden md:flex md:items-center md:gap-1.5"
          >
            {NAV_ITEMS.map((item) => {
              const Icon = item.Icon;
              const href = `${basePath}/${item.slug}`;
              const activo =
                pathname === href ||
                pathname.endsWith(`/${item.slug}`) ||
                pathname.startsWith(`${href}/`);

              return (
                <Link
                  key={item.slug}
                  href={href}
                  className={cn(
                    "inline-flex min-h-10 items-center gap-2 rounded-[var(--radius-control)] px-3 py-1.5 text-sm font-semibold transition-colors",
                    activo
                      ? "bg-[#0f766e] text-white shadow-xs"
                      : "text-slate-200 hover:bg-white/10 hover:text-white"
                  )}
                >
                  <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
                  <span>{item.label}</span>
                  {item.slug === "nuevo-pedido" && totalUnidades > 0 ? (
                    <span
                      className={cn(
                        "inline-flex min-w-5 items-center justify-center rounded-full px-1.5 py-0.5 font-tabular text-xs font-bold leading-none",
                        activo
                          ? "bg-white text-[var(--brand-primary)]"
                          : "bg-[#0d9488] text-white"
                      )}
                    >
                      {totalUnidades}
                    </span>
                  ) : null}
                </Link>
              );
            })}
          </nav>

          <Button
            variant="ghost"
            size="sm"
            onClick={() => setModalPasswordAbierto(true)}
            className="min-h-11 md:min-h-9 border border-slate-700 bg-slate-800 text-teal-200 hover:bg-slate-700 hover:text-white"
            aria-label="Cambiar contrasena"
          >
            <KeyRound className="h-4 w-4" aria-hidden="true" />
            <span className="hidden sm:inline">Clave</span>
          </Button>
          <Button
            variant="ghost"
            size="sm"
            onClick={manejarSalir}
            disabled={saliendo}
            className="min-h-11 md:min-h-9 border border-slate-700 bg-slate-800 text-white hover:bg-slate-700 hover:text-white"
          >
            <LogOut className="h-4 w-4 text-amber-400" aria-hidden="true" />
            <span>{saliendo ? "Saliendo..." : "Salir"}</span>
          </Button>
        </div>

        {/* Barra de contexto del cliente: Razon Social + Condicion + T.C. Tienda Ref */}
        <div className="border-t border-black/10 bg-[var(--bg-surface)] text-[var(--text-primary)]">
          <div className="mx-auto flex max-w-[1280px] flex-wrap items-center justify-between gap-2 px-3 py-2 text-xs sm:px-5 sm:text-sm">
            <div className="flex min-w-0 flex-wrap items-center gap-2">
              <Building2
                className="h-4 w-4 shrink-0 text-[var(--brand-crimson)]"
                aria-hidden="true"
              />
              <span className="truncate font-semibold text-[var(--text-primary)]">
                {cliente.razon_social}
              </span>
              <Badge variant="steel">{cliente.condicion_habitual}</Badge>
              {cliente.bloqueado_venta ? (
                <Badge variant="danger">
                  <AlertTriangle className="h-3 w-3" aria-hidden="true" />
                  Cuenta con restriccion comercial
                </Badge>
              ) : cliente.es_moroso ? (
                <Badge variant="warning">
                  <AlertTriangle className="h-3 w-3" aria-hidden="true" />
                  Saldo vencido por regularizar
                </Badge>
              ) : null}
            </div>

            <div className="inline-flex items-center gap-1.5 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-muted)] px-2.5 py-1 text-xs">
              <span className="font-medium text-[var(--text-secondary)]">
                T.C. Tienda Ref.:
              </span>
              <span className="font-tabular font-bold text-[var(--text-primary)]">
                S/ {tcTiendaVenta.toFixed(2)}
              </span>
            </div>
          </div>
        </div>
      </header>

      {/* Contenido principal con espacio inferior reservado en movil para la barra fija */}
      <main className="mx-auto w-full max-w-[1280px] flex-1 px-3 pt-4 pb-24 sm:px-5 md:py-6">
        {children}
      </main>

      {/* Navegacion inferior fija en movil (< 768px) en zona del pulgar */}
      <nav
        aria-label="Navegacion movil del portal"
        className="no-print fixed inset-x-0 bottom-0 z-30 border-t border-[var(--border-subtle)] bg-[var(--bg-surface)] shadow-lg md:hidden"
        style={{ paddingBottom: "env(safe-area-inset-bottom, 0px)" }}
      >
        <div className="grid grid-cols-4">
          {NAV_ITEMS.map((item) => {
            const Icon = item.Icon;
            const href = `${basePath}/${item.slug}`;
            const activo =
              pathname === href ||
              pathname.endsWith(`/${item.slug}`) ||
              pathname.startsWith(`${href}/`);

            return (
              <Link
                key={item.slug}
                href={href}
                className={cn(
                  "relative flex min-h-14 flex-col items-center justify-center gap-0.5 px-1 py-1.5 text-[11px] font-semibold transition-colors",
                  activo
                    ? "text-[var(--brand-crimson)] bg-[var(--brand-crimson-soft)]/60"
                    : "text-[var(--text-secondary)] hover:bg-[var(--bg-muted)] hover:text-[var(--text-primary)]"
                )}
              >
                <span className="relative inline-flex">
                  <Icon className="h-5 w-5" aria-hidden="true" />
                  {item.slug === "nuevo-pedido" && totalUnidades > 0 ? (
                    <span className="absolute -right-2.5 -top-1.5 inline-flex min-w-4 items-center justify-center rounded-full bg-[var(--brand-crimson)] px-1 font-tabular text-[10px] font-bold leading-4 text-white">
                      {totalUnidades}
                    </span>
                  ) : null}
                </span>
                <span className="truncate">{item.mobileLabel}</span>
              </Link>
            );
          })}
        </div>
      </nav>
      <CambiarPasswordModal
        open={modalPasswordAbierto}
        onClose={() => setModalPasswordAbierto(false)}
        usuarioLabel={cliente.razon_social}
      />
      <RealtimeSync modo="portal" />
    </div>
  );
}
