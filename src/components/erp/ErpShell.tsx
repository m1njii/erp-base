"use client";

import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  ArrowLeftRight,
  BarChart3,
  BookOpen,
  ChevronDown,
  Coins,
  CreditCard,
  FilePlus2,
  FileSpreadsheet,
  FileX2,
  Grid2x2,
  KeyRound,
  LayoutGrid,
  LogOut,
  Menu,
  Package,
  PackageSearch,
  ScrollText,
  Settings,
  Ship,
  ShoppingCart,
  Store,
  Truck,
  Wrench,
  X,
} from "lucide-react";
import { CambiarPasswordModal } from "@/components/auth/CambiarPasswordModal";
import { RealtimeSync } from "@/components/providers/RealtimeSync";
import {
  cambiarTiendaActivaAction,
  cerrarSesionAction,
} from "@/features/auth/actions";
import { obtenerContextoOperativo } from "@/features/caja-tc/actions";
import { queryKeys } from "@/lib/query-keys";
import type { ContextoOperativoDTO, RolSistema } from "@/server/security/redact";
import { Badge } from "@/components/ui/badge";
import { Select } from "@/components/ui/select";
import { cn } from "@/components/ui/cn";
import { InactividadMonitor } from "./InactividadMonitor";

interface SubRutaNav {
  href: string;
  label: string;
  roles: RolSistema[];
  Icon: typeof ShoppingCart;
}

interface ModuloDirecto {
  id: string;
  label: string;
  href: string;
  roles: RolSistema[];
  Icon: typeof LayoutGrid;
}

const SUBRUTAS_VENTAS: SubRutaNav[] = [
  {
    href: "/ventas/bandeja",
    label: "Bandeja",
    roles: ["ADMIN", "VENDEDOR", "ALMACENERO", "CAJA_CREDITOS"],
    Icon: ShoppingCart,
  },
  {
    href: "/ventas/pedidos/nuevo",
    label: "Nuevo Pedido",
    roles: ["ADMIN", "VENDEDOR", "CAJA_CREDITOS"],
    Icon: FilePlus2,
  },
  {
    href: "/ventas/pedidos/nuevo?modo=separacion",
    label: "Separacion",
    roles: ["ADMIN", "VENDEDOR", "CAJA_CREDITOS"],
    Icon: Package,
  },
  {
    href: "/ventas/stock-global",
    label: "Stock Global",
    roles: ["ADMIN", "VENDEDOR", "ALMACENERO", "CAJA_CREDITOS"],
    Icon: PackageSearch,
  },
  {
    href: "/ventas/anular",
    label: "Anular",
    roles: ["ADMIN", "CAJA_CREDITOS"],
    Icon: FileX2,
  },
  {
    href: "/ventas/caja-inicial",
    label: "Caja Inicial / T.C.",
    roles: ["ADMIN", "VENDEDOR", "ALMACENERO", "CAJA_CREDITOS"],
    Icon: Coins,
  },
];

const SUBRUTAS_ALMACEN: SubRutaNav[] = [
  {
    href: "/almacen/productos",
    label: "Productos",
    roles: ["ADMIN", "VENDEDOR", "ALMACENERO", "CAJA_CREDITOS"],
    Icon: Package,
  },
  {
    href: "/almacen/kardex",
    label: "Kardex",
    roles: ["ADMIN", "ALMACENERO", "CAJA_CREDITOS"],
    Icon: FileSpreadsheet,
  },
  {
    href: "/almacen/movimientos",
    label: "Movimientos",
    roles: ["ADMIN", "VENDEDOR", "ALMACENERO", "CAJA_CREDITOS"],
    Icon: ArrowLeftRight,
  },
  {
    href: "/almacen/zonificacion",
    label: "Zonificacion",
    roles: ["ADMIN", "VENDEDOR", "ALMACENERO"],
    Icon: Grid2x2,
  },
  {
    href: "/almacen/despachos",
    label: "Despachos",
    roles: ["ADMIN", "VENDEDOR", "ALMACENERO", "CAJA_CREDITOS"],
    Icon: Truck,
  },
  {
    href: "/almacen/contenedores",
    label: "Control Contenedores",
    roles: ["ADMIN", "ALMACENERO", "VENDEDOR", "CAJA_CREDITOS"],
    Icon: Package,
  },
  {
    href: "/almacen/herramientas",
    label: "Herramientas",
    roles: ["ADMIN", "VENDEDOR", "ALMACENERO", "CAJA_CREDITOS"],
    Icon: Wrench,
  },
];

const MODULOS_DIRECTOS: ModuloDirecto[] = [
  {
    id: "creditos",
    label: "Creditos",
    href: "/creditos",
    roles: ["ADMIN", "VENDEDOR", "CAJA_CREDITOS"],
    Icon: CreditCard,
  },
  {
    id: "bitacora",
    label: "Bitacora",
    href: "/bitacora",
    roles: ["ADMIN", "VENDEDOR", "CAJA_CREDITOS"],
    Icon: BookOpen,
  },
  {
    id: "importaciones",
    label: "Importaciones",
    href: "/importaciones",
    roles: ["ADMIN", "VENDEDOR", "ALMACENERO", "CAJA_CREDITOS"],
    Icon: Ship,
  },
  {
    id: "reportes",
    label: "Reportes",
    href: "/reportes",
    roles: ["ADMIN", "VENDEDOR", "ALMACENERO", "CAJA_CREDITOS"],
    Icon: BarChart3,
  },
  {
    id: "auditoria",
    label: "Auditoria",
    href: "/auditoria",
    roles: ["ADMIN"],
    Icon: ScrollText,
  },
  {
    id: "configuracion",
    label: "Configuracion",
    href: "/configuracion",
    roles: ["ADMIN", "CAJA_CREDITOS"],
    Icon: Settings,
  },
];

const ETIQUETA_ROL: Record<RolSistema, string> = {
  ADMIN: "Admin",
  VENDEDOR: "Vendedor",
  ALMACENERO: "Almacenero",
  CAJA_CREDITOS: "Caja y Creditos",
  CLIENTE: "Cliente",
};

export function ErpShell({
  contextoInicial,
  children,
}: {
  contextoInicial: ContextoOperativoDTO;
  children: ReactNode;
}) {
  const pathname = usePathname();
  const router = useRouter();
  const queryClient = useQueryClient();

  const [menuMovilAbierto, setMenuMovilAbierto] = useState(false);
  const [cambiandoTienda, setCambiandoTienda] = useState(false);
  const [saliendo, setSaliendo] = useState(false);
  const [errorTienda, setErrorTienda] = useState<string | null>(null);
  const [modoQuery, setModoQuery] = useState<string | null>(null);
  const [ventasExpandido, setVentasExpandido] = useState(true);
  const [almacenExpandido, setAlmacenExpandido] = useState(true);
  const [modalPasswordAbierto, setModalPasswordAbierto] = useState(false);
  const prevPathnameRef = useRef(pathname);

  const { data: contexto } = useQuery({
    queryKey: queryKeys.contextoOperativo,
    queryFn: async () => {
      const res = await obtenerContextoOperativo();
      if (!res.ok) {
        throw new Error(res.error.mensajeUsuario);
      }
      return res.datos;
    },
    initialData: contextoInicial,
    staleTime: 60_000,
  });

  const subrutasVentasVisibles = useMemo(
    () =>
      SUBRUTAS_VENTAS.filter((sub) =>
        sub.roles.includes(contexto.perfil.rol)
      ),
    [contexto.perfil.rol]
  );

  const subrutasAlmacenVisibles = useMemo(
    () =>
      SUBRUTAS_ALMACEN.filter((sub) =>
        sub.roles.includes(contexto.perfil.rol)
      ),
    [contexto.perfil.rol]
  );

  const modulosDirectosVisibles = useMemo(
    () =>
      MODULOS_DIRECTOS.filter((item) =>
        item.roles.includes(contexto.perfil.rol)
      ),
    [contexto.perfil.rol]
  );

  // Sincronizar query string (ej. ?modo=separacion) y cerrar drawer movil al navegar
  useEffect(() => {
    setMenuMovilAbierto(false);
    if (typeof window !== "undefined") {
      setModoQuery(new URLSearchParams(window.location.search).get("modo"));
    }
    const prevPath = prevPathnameRef.current;
    prevPathnameRef.current = pathname;

    if (!prevPath.startsWith("/ventas") && pathname.startsWith("/ventas")) {
      setVentasExpandido(true);
    }
    if (!prevPath.startsWith("/almacen") && pathname.startsWith("/almacen")) {
      setAlmacenExpandido(true);
    }
  }, [pathname]);

  // Cerrar drawer movil con Escape
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setMenuMovilAbierto(false);
      }
    };
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("keydown", onKeyDown);
    };
  }, []);

  // Bloquear scroll del cuerpo cuando el drawer movil esta abierto
  useEffect(() => {
    if (!menuMovilAbierto) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = prev;
    };
  }, [menuMovilAbierto]);

  const manejarCambioTienda = async (almacenId: string) => {
    if (!almacenId || almacenId === contexto.almacenActivo?.id) return;
    setErrorTienda(null);
    setCambiandoTienda(true);

    try {
      const res = await cambiarTiendaActivaAction({ almacenId });
      if (!res.ok) {
        setErrorTienda(res.error.mensajeUsuario);
        return;
      }

      await Promise.all([
        queryClient.invalidateQueries({
          queryKey: queryKeys.contextoOperativo,
        }),
        queryClient.invalidateQueries({
          queryKey: queryKeys.bandejaVentas(),
        }),
        queryClient.invalidateQueries({
          queryKey: queryKeys.correlativos(),
        }),
        queryClient.invalidateQueries({
          queryKey: queryKeys.stockZonas(),
        }),
      ]);
      router.refresh();
    } finally {
      setCambiandoTienda(false);
    }
  };

  const manejarCerrarSesion = async () => {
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

  const cajaAbierta = contexto.aperturaCajaHoy?.estado === "ABIERTA";
  const puedeGestionarCaja =
    contexto.perfil.rol === "ADMIN" ||
    contexto.perfil.rol === "CAJA_CREDITOS";

  const esSubrutaVentasActiva = (href: string) => {
    if (href === "/ventas/bandeja") {
      return pathname === "/ventas/bandeja";
    }
    if (href === "/ventas/pedidos/nuevo?modo=separacion") {
      return (
        pathname === "/ventas/pedidos/nuevo" && modoQuery === "separacion"
      );
    }
    if (href === "/ventas/pedidos/nuevo") {
      return (
        (pathname === "/ventas/pedidos/nuevo" && modoQuery !== "separacion") ||
        (pathname.startsWith("/ventas/pedidos/") &&
          pathname !== "/ventas/pedidos/nuevo")
      );
    }
    return pathname === href || pathname.startsWith(`${href}/`);
  };

  const esRutaActiva = (href: string) => {
    if (href === "/menu") return pathname === "/menu";
    return pathname === href || pathname.startsWith(`${href}/`);
  };

  const renderContenidoSidebar = (esMovil: boolean) => (
    <div className="flex h-full flex-col bg-[var(--sidebar-bg)] text-[var(--sidebar-fg)]">
      {/* Cabecera de marca en Sidebar */}
      <div className="flex items-center justify-between gap-2 border-b border-[var(--sidebar-border)] px-4 py-4">
        <Link
          href="/menu"
          onClick={() => {
            if (esMovil) setMenuMovilAbierto(false);
          }}
          className="flex min-w-0 items-center gap-3 rounded-md py-0.5 focus-visible:outline-2 focus-visible:outline-[#2dd4bf]"
        >
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-[#0d9488] font-tabular text-xs font-bold tracking-wider text-white shadow-xs">
            FMX
          </span>
          <span className="min-w-0 leading-tight">
            <span className="block truncate text-sm font-bold tracking-tight text-white">
              FERREMAX ERP
            </span>
            <span className="block truncate text-[11px] font-medium text-teal-200">
              Ferreteria Industrial
            </span>
          </span>
        </Link>

        {esMovil ? (
          <button
            type="button"
            onClick={() => setMenuMovilAbierto(false)}
            aria-label="Cerrar menu lateral"
            className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-md text-slate-200 hover:bg-[var(--sidebar-hover)] hover:text-white cursor-pointer"
          >
            <X className="h-5 w-5" aria-hidden="true" />
          </button>
        ) : null}
      </div>

      {/* Arbol de navegacion */}
      <nav
        aria-label={esMovil ? "Navegacion movil ERP" : "Modulos del ERP"}
        className="scrollbar-sidebar flex-1 overflow-y-auto px-3 py-3.5 space-y-1"
      >
        {/* Menu principal */}
        <Link
          href="/menu"
          prefetch={true}
          aria-current={esRutaActiva("/menu") ? "page" : undefined}
          onClick={() => {
            if (esMovil) setMenuMovilAbierto(false);
          }}
          className={cn(
            "flex min-h-11 items-center gap-3 rounded-md px-3 py-2 text-sm font-semibold transition-colors",
            esRutaActiva("/menu")
              ? "border-l-[3px] border-[#0d9488] bg-[#0d9488]/20 text-white"
              : "text-[var(--sidebar-muted)] hover:bg-[var(--sidebar-hover)] hover:text-white"
          )}
        >
          <LayoutGrid
            className={cn(
              "h-4 w-4 shrink-0",
              esRutaActiva("/menu") ? "text-[#2dd4bf]" : "text-slate-400"
            )}
            aria-hidden="true"
          />
          <span>Menu</span>
        </Link>

        {/* Grupo Ventas */}
        {subrutasVentasVisibles.length > 0 ? (
          <div className="pt-1">
            <div
              className={cn(
                "flex min-h-11 w-full items-center justify-between rounded-md transition-colors",
                pathname.startsWith("/ventas")
                  ? "text-teal-200 bg-slate-800/70"
                  : "text-slate-300 hover:bg-[var(--sidebar-hover)] hover:text-white"
              )}
            >
              <Link
                href="/ventas"
                prefetch={true}
                aria-current={pathname === "/ventas" ? "page" : undefined}
                onClick={() => {
                  if (esMovil) setMenuMovilAbierto(false);
                }}
                className="flex min-h-11 flex-1 items-center gap-2.5 rounded-l-md px-3 py-2 text-left text-xs font-bold uppercase tracking-wider"
              >
                <ShoppingCart
                  className="h-4 w-4 shrink-0 text-[#0d9488]"
                  aria-hidden="true"
                />
                <span>Ventas</span>
              </Link>
              <button
                type="button"
                onClick={() => setVentasExpandido((prev) => !prev)}
                aria-expanded={ventasExpandido}
                aria-label="Desplegar o contraer submenus de Ventas"
                className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-r-md hover:bg-slate-700/60 cursor-pointer"
              >
                <ChevronDown
                  className={cn(
                    "h-4 w-4 shrink-0 transition-transform duration-150",
                    ventasExpandido ? "rotate-180" : "rotate-0"
                  )}
                  aria-hidden="true"
                />
              </button>
            </div>

            {ventasExpandido ? (
              <div className="mt-1 space-y-0.5 pl-2">
                {subrutasVentasVisibles.map((sub) => {
                  const SubIcon = sub.Icon;
                  const activo = esSubrutaVentasActiva(sub.href);
                  const mostrarBadgePortal =
                    sub.href === "/ventas/bandeja" &&
                    contexto.pedidosPortalPendientesCount > 0;
                  return (
                    <Link
                      key={sub.href}
                      href={sub.href}
                      prefetch={true}
                      aria-current={activo ? "page" : undefined}
                      onClick={() => {
                        if (esMovil) setMenuMovilAbierto(false);
                      }}
                      className={cn(
                        "flex min-h-10 items-center justify-between gap-2 rounded-md px-3 py-1.5 text-[13px] font-medium transition-colors",
                        activo
                          ? "border-l-[3px] border-[#0d9488] bg-[#0d9488]/20 font-semibold text-white"
                          : "text-[var(--sidebar-muted)] hover:bg-[var(--sidebar-hover)] hover:text-white"
                      )}
                    >
                      <span className="flex min-w-0 items-center gap-2.5">
                        <SubIcon
                          className={cn(
                            "h-4 w-4 shrink-0",
                            activo ? "text-[#2dd4bf]" : "text-slate-400"
                          )}
                          aria-hidden="true"
                        />
                        <span className="truncate">{sub.label}</span>
                      </span>
                      {mostrarBadgePortal ? (
                        <span
                          aria-label={`${contexto.pedidosPortalPendientesCount} solicitudes nuevas del portal`}
                          className="inline-flex min-w-5 shrink-0 items-center justify-center rounded-full bg-amber-500 px-1.5 py-0.5 font-tabular text-[11px] font-bold leading-none text-slate-950"
                        >
                          {contexto.pedidosPortalPendientesCount > 99
                            ? "99+"
                            : contexto.pedidosPortalPendientesCount}
                        </span>
                      ) : null}
                    </Link>
                  );
                })}
              </div>
            ) : null}
          </div>
        ) : null}

        {/* Grupo Almacen */}
        {subrutasAlmacenVisibles.length > 0 ? (
          <div className="pt-1">
            <div
              className={cn(
                "flex min-h-11 w-full items-center justify-between rounded-md transition-colors",
                pathname.startsWith("/almacen")
                  ? "text-teal-200 bg-slate-800/70"
                  : "text-slate-300 hover:bg-[var(--sidebar-hover)] hover:text-white"
              )}
            >
              <Link
                href="/almacen"
                prefetch={true}
                aria-current={pathname === "/almacen" ? "page" : undefined}
                onClick={() => {
                  if (esMovil) setMenuMovilAbierto(false);
                }}
                className="flex min-h-11 flex-1 items-center gap-2.5 rounded-l-md px-3 py-2 text-left text-xs font-bold uppercase tracking-wider"
              >
                <Package
                  className="h-4 w-4 shrink-0 text-[#0d9488]"
                  aria-hidden="true"
                />
                <span>Almacen</span>
              </Link>
              <button
                type="button"
                onClick={() => setAlmacenExpandido((prev) => !prev)}
                aria-expanded={almacenExpandido}
                aria-label="Desplegar o contraer submenus de Almacen"
                className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-r-md hover:bg-slate-700/60 cursor-pointer"
              >
                <ChevronDown
                  className={cn(
                    "h-4 w-4 shrink-0 transition-transform duration-150",
                    almacenExpandido ? "rotate-180" : "rotate-0"
                  )}
                  aria-hidden="true"
                />
              </button>
            </div>

            {almacenExpandido ? (
              <div className="mt-1 space-y-0.5 pl-2">
                {subrutasAlmacenVisibles.map((sub) => {
                  const SubIcon = sub.Icon;
                  const activo = esRutaActiva(sub.href);
                  return (
                    <Link
                      key={sub.href}
                      href={sub.href}
                      prefetch={true}
                      aria-current={activo ? "page" : undefined}
                      onClick={() => {
                        if (esMovil) setMenuMovilAbierto(false);
                      }}
                      className={cn(
                        "flex min-h-10 items-center gap-2.5 rounded-md px-3 py-1.5 text-[13px] font-medium transition-colors",
                        activo
                          ? "border-l-[3px] border-[#0d9488] bg-[#0d9488]/20 font-semibold text-white"
                          : "text-[var(--sidebar-muted)] hover:bg-[var(--sidebar-hover)] hover:text-white"
                      )}
                    >
                      <SubIcon
                        className={cn(
                          "h-4 w-4 shrink-0",
                          activo ? "text-[#2dd4bf]" : "text-slate-400"
                        )}
                        aria-hidden="true"
                      />
                      <span className="truncate">{sub.label}</span>
                    </Link>
                  );
                })}
              </div>
            ) : null}
          </div>
        ) : null}

        {/* Modulos operativos restantes */}
        <div className="pt-2 border-t border-[var(--sidebar-border)] space-y-1">
          {modulosDirectosVisibles.map((item) => {
            const Icon = item.Icon;
            const activo = esRutaActiva(item.href);
            return (
              <Link
                key={item.id}
                href={item.href}
                prefetch={true}
                aria-current={activo ? "page" : undefined}
                onClick={() => {
                  if (esMovil) setMenuMovilAbierto(false);
                }}
                className={cn(
                  "flex min-h-11 items-center gap-3 rounded-md px-3 py-2 text-sm font-medium transition-colors",
                  activo
                    ? "border-l-[3px] border-[#0d9488] bg-[#0d9488]/20 font-semibold text-white"
                    : "text-[var(--sidebar-muted)] hover:bg-[var(--sidebar-hover)] hover:text-white"
                )}
              >
                <Icon
                  className={cn(
                    "h-4 w-4 shrink-0",
                    activo ? "text-[#2dd4bf]" : "text-slate-400"
                  )}
                  aria-hidden="true"
                />
                <span className="truncate">{item.label}</span>
              </Link>
            );
          })}
        </div>
      </nav>

      {/* Perfil y Cerrar Sesion al pie del Sidebar */}
      <div className="border-t border-[var(--sidebar-border)] bg-slate-950/40 p-3 space-y-2.5">
        <div className="rounded-md border border-[var(--sidebar-border)] bg-slate-900/90 px-3 py-2.5">
          <div className="flex items-center justify-between gap-2">
            <span className="truncate text-xs font-bold text-white">
              {contexto.perfil.nombres_completos}
            </span>
            <span className="shrink-0 rounded border border-[#0d9488]/50 bg-[#0d9488]/20 px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wide text-teal-200">
              {ETIQUETA_ROL[contexto.perfil.rol]}
            </span>
          </div>
          <p className="mt-0.5 truncate font-tabular text-[11px] text-slate-300">
            {contexto.perfil.codigo_empleado
              ? `Cod. ${contexto.perfil.codigo_empleado} | `
              : ""}
            RUC {contexto.empresa.ruc}
          </p>
          <button
            type="button"
            onClick={() => {
              setMenuMovilAbierto(false);
              setModalPasswordAbierto(true);
            }}
            className="mt-2 flex min-h-9 w-full items-center justify-center gap-1.5 rounded border border-slate-700/80 bg-slate-800/80 px-2.5 py-1.5 text-xs font-semibold text-teal-200 transition-colors hover:bg-slate-700 hover:text-white cursor-pointer"
          >
            <KeyRound className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Cambiar contrasena</span>
          </button>
        </div>

        <button
          type="button"
          onClick={manejarCerrarSesion}
          disabled={saliendo}
          className="flex min-h-11 w-full items-center justify-center gap-2 rounded-[var(--radius-control)] border border-slate-700 bg-slate-800 px-3 py-2 text-sm font-semibold text-slate-100 transition-colors hover:bg-slate-700 hover:text-white disabled:opacity-55 cursor-pointer"
        >
          <LogOut className="h-4 w-4 text-amber-400" aria-hidden="true" />
          <span>{saliendo ? "Cerrando sesion..." : "Cerrar Sesion"}</span>
        </button>
      </div>
    </div>
  );

  return (
    <div className="min-h-[100dvh] flex bg-[var(--bg-canvas)]">
      {/* Sidebar fijo en escritorio (>= 1024px) */}
      <aside
        aria-label="Barra lateral de navegacion"
        className="no-print hidden lg:fixed lg:inset-y-0 lg:left-0 lg:z-40 lg:flex lg:w-64 lg:flex-col border-r border-[var(--sidebar-border)] shadow-sm"
      >
        {renderContenidoSidebar(false)}
      </aside>

      {/* Drawer Movil Deslizable (< 1024px) */}
      {menuMovilAbierto ? (
        <div
          className="no-print fixed inset-0 z-50 flex bg-slate-950/65 lg:hidden"
          role="presentation"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) {
              setMenuMovilAbierto(false);
            }
          }}
        >
          <aside
            role="dialog"
            aria-modal="true"
            aria-label="Navegacion principal"
            className="h-full w-[85vw] max-w-[300px] shadow-2xl"
          >
            {renderContenidoSidebar(true)}
          </aside>
        </div>
      ) : null}

      {/* Columna de contenido principal */}
      <div className="flex min-w-0 flex-1 flex-col lg:pl-64">
        {/* Barra Superior Compacta de Contexto Operativo */}
        <header className="no-print sticky top-0 z-40 border-b border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-xs">
          <div className="mx-auto flex max-w-[1440px] flex-col gap-2 px-3 py-2 sm:px-5 lg:flex-row lg:items-center lg:justify-between">
            {/* Movil: boton hamburguesa + marca + selector sede */}
            <div className="flex items-center justify-between gap-2 lg:justify-start">
              <div className="flex items-center gap-2 lg:hidden">
                <button
                  type="button"
                  onClick={() => setMenuMovilAbierto(true)}
                  aria-label="Abrir menu lateral"
                  aria-expanded={menuMovilAbierto}
                  className="inline-flex min-h-11 items-center gap-1.5 rounded-[var(--radius-control)] bg-[var(--sidebar-bg)] px-3 text-xs font-bold text-white hover:bg-[var(--sidebar-hover)] cursor-pointer"
                >
                  <Menu className="h-4 w-4 text-[#2dd4bf]" aria-hidden="true" />
                  <span>Menu</span>
                </button>
                <Link
                  href="/menu"
                  className="text-sm font-bold tracking-tight text-[var(--text-primary)]"
                >
                  FERREMAX ERP
                </Link>
              </div>

              {/* Selector interactivo Tienda/Sede */}
              <div className="flex items-center gap-2">
                <label
                  htmlFor="selector-tienda-activa"
                  className="hidden sm:inline-flex items-center gap-1 text-xs font-semibold text-[var(--text-secondary)] whitespace-nowrap"
                >
                  <Store
                    className="h-3.5 w-3.5 text-[var(--brand-primary)]"
                    aria-hidden="true"
                  />
                  <span>Sede:</span>
                </label>
                {contexto.almacenesAutorizados.length > 0 ? (
                  <div className="w-44 sm:w-60">
                    <Select
                      id="selector-tienda-activa"
                      value={contexto.almacenActivo?.id ?? ""}
                      disabled={
                        cambiandoTienda ||
                        contexto.almacenesAutorizados.length <= 1
                      }
                      onChange={(e) => manejarCambioTienda(e.target.value)}
                      aria-label="Seleccionar sede o almacen activo"
                      className="min-h-11 md:min-h-9 py-1 text-xs font-semibold"
                    >
                      {contexto.almacenesAutorizados.map((alm) => (
                        <option key={alm.id} value={alm.id}>
                          {alm.codigo_tienda}:{alm.nombre}
                          {alm.codigo_subalmacen
                            ? ` (${alm.codigo_subalmacen})`
                            : ""}
                        </option>
                      ))}
                    </Select>
                  </div>
                ) : (
                  <span className="text-xs font-medium text-[var(--status-warning-fg)]">
                    Sin sede asignada
                  </span>
                )}
              </div>
            </div>

            {/* Badges T.C. Tienda / T.C. SUNAT / Estado Caja */}
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <div className="inline-flex items-center gap-1.5 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-muted)] px-2.5 py-1.5">
                <span className="font-medium text-[var(--text-secondary)]">
                  T.C. Tienda:
                </span>
                <span className="font-tabular font-bold text-[var(--text-primary)]">
                  {contexto.tcVigente
                    ? `S/ ${contexto.tcVigente.tc_tienda_venta.toFixed(2)}`
                    : "No definido"}
                </span>
              </div>

              <div className="inline-flex items-center gap-1.5 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-muted)] px-2.5 py-1.5">
                <span className="font-medium text-[var(--text-secondary)]">
                  T.C. SUNAT:
                </span>
                <span className="font-tabular font-bold text-[var(--text-primary)]">
                  {contexto.tcVigente
                    ? `S/ ${contexto.tcVigente.tc_sunat_venta.toFixed(2)}`
                    : "No definido"}
                </span>
              </div>

              {puedeGestionarCaja ? (
                <Link
                  href="/ventas/caja-inicial"
                  className="inline-flex min-h-9 items-center"
                >
                  <Badge variant={cajaAbierta ? "success" : "warning"}>
                    {cajaAbierta
                      ? `Caja abierta: S/ ${contexto.aperturaCajaHoy?.monto_apertura_pen.toFixed(2)}`
                      : "Caja sin apertura"}
                  </Badge>
                </Link>
              ) : (
                <Badge variant={cajaAbierta ? "success" : "warning"}>
                  {cajaAbierta ? "Caja abierta" : "Caja sin apertura"}
                </Badge>
              )}
            </div>
          </div>

          {errorTienda ? (
            <div
              role="alert"
              className="border-t border-[var(--status-danger-border)] bg-[var(--status-danger-bg)] px-4 py-2 text-xs font-medium text-[var(--status-danger-fg)]"
            >
              {errorTienda}
            </div>
          ) : null}
        </header>

        {/* Area de contenido */}
        <main className="mx-auto w-full max-w-[1440px] flex-1 px-3 py-4 sm:px-5 md:py-6">
          {children}
        </main>
      </div>

      <CambiarPasswordModal
        open={modalPasswordAbierto}
        onClose={() => setModalPasswordAbierto(false)}
        usuarioLabel={`${contexto.perfil.nombres_completos} (${contexto.perfil.username})`}
      />
      <RealtimeSync modo="erp" />
      <InactividadMonitor />
    </div>
  );
}
