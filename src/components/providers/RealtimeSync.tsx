"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { usePathname } from "next/navigation";
import { useQueryClient } from "@tanstack/react-query";
import { RefreshCw } from "lucide-react";
import { obtenerClienteSupabaseBrowser } from "@/server/db/supabase-browser";

type ModoRealtime = "erp" | "portal";

const MAPA_TABLAS_ERP: Record<string, string[][]> = {
  pedidos: [
    ["bandeja-ventas"],
    ["contexto-operativo"],
    ["almacen-herramientas-liberar"],
    ["reportes-operativos"],
  ],
  comprobantes: [
    ["comprobantes-anular"],
    ["cobranzas-pendientes"],
    ["bandeja-ventas"],
    ["reportes-operativos"],
  ],
  pagos_cobranzas: [
    ["creditos-clientes"],
    ["cobranzas-pendientes"],
    ["cuenta-corriente"],
    ["cierre-caja"],
  ],
  guias_remision: [["despachos-flota"], ["bandeja-ventas"]],
  stock_almacen: [
    ["stock-global"],
    ["stock-zonas"],
    ["catalogo-productos"],
    ["reportes-operativos"],
  ],
  aperturas_caja: [["contexto-operativo"], ["cierre-caja"]],
  productos: [["catalogo-productos"], ["stock-global"]],
};

const MAPA_TABLAS_PORTAL: Record<string, string[][]> = {
  pedidos: [["portal-mis-pedidos"]],
  pagos_cobranzas: [["cuenta-corriente"]],
  productos: [["portal-catalogo"]],
  stock_almacen: [["portal-catalogo"]],
};

function hayEdicionActivaEnPantalla(pathname: string): boolean {
  if (typeof document === "undefined") return false;
  if (document.querySelector('[role="dialog"]') !== null) {
    return true;
  }
  const active = document.activeElement;
  if (
    active &&
    active.closest("main") &&
    ["INPUT", "TEXTAREA", "SELECT"].includes(active.tagName)
  ) {
    return true;
  }
  if (
    pathname.startsWith("/ventas/pedidos/") ||
    pathname.startsWith("/almacen/movimientos")
  ) {
    return true;
  }
  return false;
}

export function RealtimeSync({ modo }: { modo: ModoRealtime }) {
  const pathname = usePathname();
  const pathnameRef = useRef(pathname);
  pathnameRef.current = pathname;

  const queryClient = useQueryClient();
  const pendientesRef = useRef<Map<string, string[]>>(new Map());
  const debounceRef = useRef<number | null>(null);
  const [cantidadPendiente, setCantidadPendiente] = useState(0);

  const vaciarPendientes = useCallback(() => {
    if (pendientesRef.current.size === 0) return;
    const keys = Array.from(pendientesRef.current.values());
    pendientesRef.current.clear();
    setCantidadPendiente(0);
    for (const key of keys) {
      void queryClient.invalidateQueries({ queryKey: key });
    }
  }, [queryClient]);

  const intentarSincronizar = useCallback(() => {
    if (pendientesRef.current.size === 0) return;
    if (hayEdicionActivaEnPantalla(pathnameRef.current)) {
      setCantidadPendiente(pendientesRef.current.size);
      return;
    }
    vaciarPendientes();
  }, [vaciarPendientes]);

  useEffect(() => {
    const supabase = obtenerClienteSupabaseBrowser();
    if (!supabase) return;

    const mapa = modo === "portal" ? MAPA_TABLAS_PORTAL : MAPA_TABLAS_ERP;
    const channelName =
      modo === "portal" ? "portal-realtime-sync" : "erp-realtime-sync";
    const channel = supabase.channel(channelName);

    for (const [tabla, keys] of Object.entries(mapa)) {
      channel.on(
        "postgres_changes",
        { event: "*", schema: "public", table: tabla },
        () => {
          for (const k of keys) {
            pendientesRef.current.set(k.join("|"), k);
          }
          if (debounceRef.current) {
            window.clearTimeout(debounceRef.current);
          }
          debounceRef.current = window.setTimeout(() => {
            intentarSincronizar();
          }, 450);
        }
      );
    }

    channel.subscribe();

    return () => {
      if (debounceRef.current) {
        window.clearTimeout(debounceRef.current);
      }
      void supabase.removeChannel(channel);
    };
  }, [modo, intentarSincronizar]);

  // Al cerrar modales o cambiar de ruta, sincronizar cambios en cola automaticamente
  useEffect(() => {
    if (cantidadPendiente === 0) return;
    const timer = window.setInterval(() => {
      intentarSincronizar();
    }, 1500);
    return () => window.clearInterval(timer);
  }, [cantidadPendiente, intentarSincronizar]);

  useEffect(() => {
    intentarSincronizar();
  }, [pathname, intentarSincronizar]);

  if (cantidadPendiente === 0) return null;

  return (
    <div
      role="status"
      aria-live="polite"
      className="no-print fixed bottom-16 right-3 z-40 flex items-center gap-2.5 rounded-full border border-[var(--brand-steel)]/40 bg-slate-900 px-3.5 py-2 text-xs font-medium text-white shadow-lg md:bottom-4 md:right-4"
    >
      <span className="inline-block h-2 w-2 rounded-full bg-emerald-400" />
      <span>Hay actualizaciones en tiempo real</span>
      <button
        type="button"
        onClick={vaciarPendientes}
        className="inline-flex min-h-8 items-center gap-1 rounded-full bg-[var(--brand-primary)] px-2.5 py-1 text-xs font-semibold text-white hover:opacity-90 cursor-pointer"
      >
        <RefreshCw className="h-3 w-3" aria-hidden="true" />
        <span>Actualizar</span>
      </button>
    </div>
  );
}
