"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import {
  ArrowLeft,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Download,
  ExternalLink,
  FilePlus2,
  FileText,
  ImageOff,
  MapPin,
  Package,
  PlayCircle,
  RotateCcw,
  Search,
  Ship,
  Warehouse,
  ZoomIn,
} from "lucide-react";
import { descargarImagenComoJpg } from "@/lib/imagen-webp";
import { obtenerContextoOperativo } from "@/features/caja-tc/actions";
import {
  buscarStockGlobalAction,
  type ProductoStockGlobalDTO,
} from "@/features/stock-catalogo/actions";
import { redondear } from "@/lib/calculo-fiscal";
import { queryKeys } from "@/lib/query-keys";
import type { AlmacenDTO, ContextoOperativoDTO } from "@/server/security/redact";
import { EmptyState } from "@/components/feedback/EmptyState";
import { ErrorState } from "@/components/feedback/ErrorState";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Dialog } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import {
  Table,
  TableBody,
  TableCell,
  TableFooter,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { cn } from "@/components/ui/cn";

export interface StockGlobalPayload {
  almacenContextoId: string | null;
  almacenes: AlmacenDTO[];
  productos: ProductoStockGlobalDTO[];
}

function formatearEtiquetaSpec(clave: string): string {
  return clave
    .replace(/_/g, " ")
    .replace(/\b\w/g, (l) => l.toUpperCase());
}

function obtenerYoutubeEmbedUrl(url: string): string | null {
  try {
    const u = new URL(url);
    const host = u.hostname.replace(/^www\./, "").toLowerCase();
    let videoId: string | null = null;
    if (host === "youtu.be") {
      videoId = u.pathname.split("/").filter(Boolean)[0] ?? null;
    } else if (host === "youtube.com" || host === "m.youtube.com") {
      if (u.pathname.startsWith("/watch")) {
        videoId = u.searchParams.get("v");
      } else if (u.pathname.startsWith("/shorts/")) {
        videoId = u.pathname.split("/")[2] ?? null;
      } else if (u.pathname.startsWith("/embed/")) {
        videoId = u.pathname.split("/")[2] ?? null;
      }
    }
    return videoId ? `https://www.youtube.com/embed/${videoId}` : null;
  } catch {
    return null;
  }
}

export function StockGlobalClient({
  contextoInicial,
  datosIniciales,
  queryInicial,
  productoIdInicial,
  errorInicial,
}: {
  contextoInicial: ContextoOperativoDTO;
  datosIniciales: StockGlobalPayload;
  queryInicial: string;
  productoIdInicial: string | null;
  errorInicial: string | null;
}) {
  const { data: contexto } = useQuery({
    queryKey: queryKeys.contextoOperativo,
    queryFn: async () => {
      const res = await obtenerContextoOperativo();
      if (!res.ok) throw new Error(res.error.mensajeUsuario);
      return res.datos;
    },
    initialData: contextoInicial,
    staleTime: 60_000,
  });

  const [termino, setTermino] = useState(queryInicial);
  const [terminoDebounced, setTerminoDebounced] = useState(queryInicial);
  const [sugerenciasAbiertas, setSugerenciasAbiertas] = useState(false);
  const [productoSeleccionadoId, setProductoSeleccionadoId] = useState<
    string | null
  >(productoIdInicial ?? null);
  const [modalViajandoAbierto, setModalViajandoAbierto] = useState(false);
  const [modalFotoAbierto, setModalFotoAbierto] = useState(false);
  const [errorImagen, setErrorImagen] = useState(false);
  const [failedCardImgs, setFailedCardImgs] = useState<Record<string, boolean>>({});

  const [fichaPreview, setFichaPreview] = useState<{
    titulo: string;
    url: string;
    nombreDescarga: string;
  } | null>(null);
  const [videoPreview, setVideoPreview] = useState<{
    titulo: string;
    url: string;
  } | null>(null);
  const [descargandoJpg, setDescargandoJpg] = useState(false);
  const [errorDescargaJpg, setErrorDescargaJpg] = useState<string | null>(null);
  const [paginaCatalogo, setPaginaCatalogo] = useState(1);
  const buscadorRef = useRef<HTMLDivElement>(null);
  const inputBusquedaRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const t = window.setTimeout(() => {
      setTerminoDebounced(termino.trim());
    }, 200);
    return () => window.clearTimeout(t);
  }, [termino]);

  useEffect(() => {
    const onMouseDown = (e: MouseEvent) => {
      if (
        sugerenciasAbiertas &&
        buscadorRef.current &&
        !buscadorRef.current.contains(e.target as Node)
      ) {
        setSugerenciasAbiertas(false);
      }
    };
    document.addEventListener("mousedown", onMouseDown);
    return () => document.removeEventListener("mousedown", onMouseDown);
  }, [sugerenciasAbiertas]);

  const almacenActivoId = contexto.almacenActivo?.id ?? null;
  const esConsultaInicial =
    terminoDebounced === queryInicial &&
    almacenActivoId === datosIniciales.almacenContextoId &&
    !errorInicial;

  const {
    data: resultado,
    isLoading,
    isFetching,
    error,
    refetch,
  } = useQuery({
    queryKey: queryKeys.stockGlobal(
      `${terminoDebounced}::${almacenActivoId ?? "all"}`
    ),
    queryFn: async () => {
      const res = await buscarStockGlobalAction(
        terminoDebounced,
        almacenActivoId
      );
      if (!res.ok) throw new Error(res.error.mensajeUsuario);
      return res.datos;
    },
    initialData: esConsultaInicial ? datosIniciales : undefined,
    placeholderData: (prev) => prev,
  });

  const productos = useMemo(
    () => resultado?.productos ?? [],
    [resultado?.productos]
  );

  const CATALOGO_POR_PAGINA = 30; // 6 columnas x 5 filas
  const totalPaginasCatalogo = Math.max(
    1,
    Math.ceil(productos.length / CATALOGO_POR_PAGINA)
  );
  const paginaActualCatalogo = Math.min(paginaCatalogo, totalPaginasCatalogo);
  const productosPaginados = useMemo(() => {
    const inicio = (paginaActualCatalogo - 1) * CATALOGO_POR_PAGINA;
    return productos.slice(inicio, inicio + CATALOGO_POR_PAGINA);
  }, [productos, paginaActualCatalogo]);

  useEffect(() => {
    setPaginaCatalogo(1);
  }, [terminoDebounced]);
  const almacenes = useMemo(
    () => resultado?.almacenes ?? [],
    [resultado?.almacenes]
  );

  const productoActivo = useMemo(() => {
    if (productos.length === 0 || !productoSeleccionadoId) return null;
    return productos.find((p) => p.id === productoSeleccionadoId) ?? null;
  }, [productos, productoSeleccionadoId]);

  const seleccionarProducto = (prod: ProductoStockGlobalDTO | null) => {
    setProductoSeleccionadoId(prod ? prod.id : null);
    if (typeof window !== "undefined") {
      const url = new URL(window.location.href);
      if (prod) {
        url.searchParams.set("sku", prod.codigo);
      } else {
        url.searchParams.delete("sku");
      }
      window.history.replaceState({}, "", url.toString());
    }
  };

  useEffect(() => {
    if (typeof window === "undefined" || productos.length === 0) return;
    const skuParam = new URLSearchParams(window.location.search).get("sku");
    if (skuParam && !productoSeleccionadoId) {
      const match = productos.find(
        (p) => p.codigo.toUpperCase() === skuParam.trim().toUpperCase()
      );
      if (match) setProductoSeleccionadoId(match.id);
    }
  }, [productos, productoSeleccionadoId]);

  useEffect(() => {
    setErrorImagen(false);
  }, [productoActivo?.id]);

  const tcTienda = contexto.tcVigente?.tc_tienda_venta ?? 3.51;
  const esAdmin = contexto.perfil.rol === "ADMIN";
  const puedeCrearPedido =
    contexto.perfil.rol === "ADMIN" ||
    contexto.perfil.rol === "VENDEDOR" ||
    contexto.perfil.rol === "CAJA_CREDITOS";

  const mapaAlmacenes = useMemo(
    () => new Map(almacenes.map((a) => [a.id, a])),
    [almacenes]
  );

  // Stock por almacen normalizado sobre todas las sedes activas (10 sedes)
  const filasStockSedes = useMemo(() => {
    if (!productoActivo) return [];
    const mapStock = new Map(
      productoActivo.stockPorAlmacen
        .filter((s): s is Extract<typeof s, { almacen_id: string }> => "almacen_id" in s)
        .map((s) => [s.almacen_id, s])
    );
    const mapZonas = new Map<string, typeof productoActivo.zonasPorAlmacen>();
    for (const z of productoActivo.zonasPorAlmacen) {
      const arr = mapZonas.get(z.almacen_id) ?? [];
      arr.push(z);
      mapZonas.set(z.almacen_id, arr);
    }

    return almacenes.map((alm) => {
      const st = mapStock.get(alm.id);
      const fisico = st && "stock_fisico" in st ? Number(st.stock_fisico) : 0;
      const reservado =
        st && "stock_reservado" in st ? Number(st.stock_reservado) : 0;
      const disponible =
        st && "stock_disponible" in st ? Number(st.stock_disponible) : 0;
      const transito =
        st && "stock_transito_entrante" in st
          ? Number(st.stock_transito_entrante)
          : 0;
      const costoUsd =
        esAdmin && st && "costo_promedio_usd" in st
          ? Number(st.costo_promedio_usd)
          : null;
      const costoPen =
        esAdmin && st && "costo_promedio_pen" in st
          ? Number(st.costo_promedio_pen)
          : null;

      return {
        almacen: alm,
        fisico,
        reservado,
        disponible,
        transito,
        costoUsd,
        costoPen,
        zonas: mapZonas.get(alm.id) ?? [],
        esSedeActiva: alm.id === almacenActivoId,
      };
    });
  }, [productoActivo, almacenes, almacenActivoId, esAdmin]);

  const totalSeparaciones = useMemo(
    () => filasStockSedes.reduce((acc, f) => acc + f.reservado, 0),
    [filasStockSedes]
  );

  const totalViajando = useMemo(
    () =>
      (productoActivo?.viajando ?? []).reduce(
        (acc, v) => acc + Number(v.cantidad ?? 0),
        0
      ),
    [productoActivo?.viajando]
  );

  // Costo de referencia para ADMIN (prioriza sede activa, sino promedio con stock)
  const costoReferenciaAdmin = useMemo(() => {
    if (!esAdmin || !productoActivo) return null;
    const sedeActiva = filasStockSedes.find(
      (f) => f.esSedeActiva && f.costoUsd !== null && f.costoUsd > 0
    );
    if (sedeActiva && sedeActiva.costoUsd !== null) {
      return {
        costoUsd: sedeActiva.costoUsd,
        costoPen:
          sedeActiva.costoPen && sedeActiva.costoPen > 0
            ? sedeActiva.costoPen
            : redondear(sedeActiva.costoUsd * tcTienda, 2),
        sedeNombre: sedeActiva.almacen.nombre,
      };
    }
    const cualquiera = filasStockSedes.find(
      (f) => f.costoUsd !== null && f.costoUsd > 0
    );
    if (cualquiera && cualquiera.costoUsd !== null) {
      return {
        costoUsd: cualquiera.costoUsd,
        costoPen:
          cualquiera.costoPen && cualquiera.costoPen > 0
            ? cualquiera.costoPen
            : redondear(cualquiera.costoUsd * tcTienda, 2),
        sedeNombre: cualquiera.almacen.nombre,
      };
    }
    return null;
  }, [esAdmin, productoActivo, filasStockSedes, tcTienda]);

  const nuevaBusqueda = () => {
    setTermino("");
    setTerminoDebounced("");
    setSugerenciasAbiertas(true);
    inputBusquedaRef.current?.focus();
  };

  return (
    <div className="space-y-5">
      {/* Cabecera y Buscador Autocompletado Instantaneo */}
      <Card>
        <CardHeader className="pb-3">
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <p className="text-xs font-semibold uppercase tracking-wider text-[var(--brand-crimson)]">
                Consulta Multisede
              </p>
              <CardTitle className="text-xl sm:text-2xl">
                Stock Global, Precios y Ficha Tecnica
              </CardTitle>
              <CardDescription>
                Disponibilidad en las {almacenes.length || 10} sedes, separaciones activas, mercaderia viajando y ficha multimedia.
              </CardDescription>
            </div>
            <div className="flex items-center gap-2 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-muted)] px-3 py-1.5 text-xs">
              <span className="text-[var(--text-secondary)]">T.C. Tienda:</span>
              <strong className="font-tabular text-[var(--text-primary)]">
                S/ {tcTienda.toFixed(2)}
              </strong>
            </div>
          </div>
        </CardHeader>

        <CardContent className="space-y-3 pt-4">
          <div ref={buscadorRef} className="relative">
            <div className="flex flex-col gap-2 sm:flex-row">
              <div className="relative flex-1">
                <Search
                  className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--text-secondary)]"
                  aria-hidden="true"
                />
                <Input
                  ref={inputBusquedaRef}
                  type="search"
                  value={termino}
                  onFocus={() => setSugerenciasAbiertas(true)}
                  onChange={(e) => {
                    setTermino(e.target.value);
                    setSugerenciasAbiertas(true);
                  }}
                  placeholder="Buscar por codigo, especificacion (ej. 18V / 850W), marca o descripcion..."
                  aria-label="Buscar producto en stock global"
                  className="pl-9 pr-24"
                />
                {isFetching ? (
                  <span className="absolute right-3 top-1/2 -translate-y-1/2 text-xs text-[var(--text-secondary)]">
                    Buscando...
                  </span>
                ) : null}
              </div>

              <Button
                variant="outline"
                size="md"
                onClick={nuevaBusqueda}
                className="shrink-0"
              >
                <RotateCcw className="h-4 w-4" aria-hidden="true" />
                <span>Nueva busqueda</span>
              </Button>
            </div>

            {/* Desplegable de autocompletado instantaneo */}
            {sugerenciasAbiertas && productos.length > 0 ? (
              <div
                role="listbox"
                aria-label="Resultados de productos"
                className="absolute left-0 right-0 top-full z-30 mt-1.5 max-h-80 overflow-y-auto rounded-[var(--radius-surface)] border border-[var(--border-control)] bg-[var(--bg-surface)] shadow-xl divide-y divide-[var(--border-subtle)]"
              >
                {productos.map((prod) => {
                  const stTienda = prod.stockPorAlmacen.find(
                    (s) => "almacen_id" in s && s.almacen_id === almacenActivoId
                  );
                  const dispTienda =
                    stTienda && "stock_disponible" in stTienda
                      ? Number(stTienda.stock_disponible)
                      : 0;
                  const activo = prod.id === productoActivo?.id;
                  return (
                    <button
                      key={prod.id}
                      type="button"
                      role="option"
                      aria-selected={activo}
                      onClick={() => {
                        seleccionarProducto(prod);
                        setSugerenciasAbiertas(false);
                      }}
                      className={cn(
                        "flex w-full items-center justify-between gap-3 px-3.5 py-2.5 text-left transition-colors cursor-pointer",
                        activo
                          ? "bg-[var(--brand-crimson-soft)]/70"
                          : "hover:bg-[var(--bg-muted)]"
                      )}
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-tabular text-xs font-bold text-[var(--brand-crimson)]">
                            {prod.codigo}
                          </span>
                          {prod.medida_busqueda ? (
                            <Badge variant="steel" className="px-1.5 py-0 text-[10px]">
                              {prod.medida_busqueda}
                            </Badge>
                          ) : null}
                          <span className="text-xs font-semibold text-[var(--text-secondary)]">
                            {prod.marca}
                          </span>
                        </div>
                        <p className="mt-0.5 truncate text-sm font-medium text-[var(--text-primary)]">
                          {prod.descripcion}
                        </p>
                      </div>
                      <div className="shrink-0 text-right font-tabular text-xs">
                        <div className="font-bold text-[var(--text-primary)]">
                          Tienda: {dispTienda}
                        </div>
                        <div className="text-[var(--text-secondary)]">
                          Global: {prod.stockTotalDisponible}
                        </div>
                      </div>
                    </button>
                  );
                })}
              </div>
            ) : null}
          </div>
        </CardContent>
      </Card>

      {/* Estados de Carga / Error / Vacio */}
      {isLoading && !resultado ? (
        <Card>
          <CardContent className="py-12 text-center text-sm text-[var(--text-secondary)]">
            Consultando inventario global...
          </CardContent>
        </Card>
      ) : error || errorInicial ? (
        <ErrorState
          title="No se pudo consultar el Stock Global"
          message={
            error instanceof Error
              ? error.message
              : errorInicial ?? "Error desconocido"
          }
          onRetry={() => {
            void refetch();
          }}
        />
      ) : productos.length === 0 ? (
        <EmptyState
          title="Sin productos coincidentes"
          description="Prueba buscando por otro codigo, especificacion (ej. 18V / 850W), marca o descripcion."
        />
      ) : !productoActivo ? (
        <Card>
          <CardHeader>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <CardTitle className="text-base">
                  Catalogo de Productos ({productos.length})
                </CardTitle>
                <CardDescription>
                  Selecciona un producto para ver su ficha detallada, precios, stock por sede y ficha multimedia.
                </CardDescription>
              </div>
              <Badge variant="steel" className="font-tabular">
                {productos.length} en vista
              </Badge>
            </div>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
              {productosPaginados.map((prod) => {
                const precioListaUsd = prod.precios[0]?.precio_usd_con_igv ?? null;
                return (
                  <div
                    key={prod.id}
                    onClick={() => seleccionarProducto(prod)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" || e.key === " ") {
                        e.preventDefault();
                        seleccionarProducto(prod);
                      }
                    }}
                    role="button"
                    tabIndex={0}
                    className="group flex flex-col overflow-hidden rounded-[var(--radius-card)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-left transition-all hover:border-[var(--brand-steel)] hover:shadow-sm cursor-pointer"
                  >
                    <div className="aspect-square w-full overflow-hidden border-b border-[var(--border-subtle)] bg-white">
                      {prod.url_foto && !failedCardImgs[prod.id] ? (
                        /* eslint-disable-next-line @next/next/no-img-element */
                        <img
                          src={prod.url_foto}
                          alt={prod.descripcion}
                          onError={() =>
                            setFailedCardImgs((prev) => ({
                              ...prev,
                              [prod.id]: true,
                            }))
                          }
                          className="h-full w-full object-cover transition-transform group-hover:scale-105"
                        />
                      ) : (
                        <div className="flex h-full w-full flex-col items-center justify-center gap-1 bg-[var(--bg-muted)] text-[var(--text-secondary)]">
                          <Package className="h-7 w-7" aria-hidden="true" />
                          <span className="text-[10px]">Sin foto</span>
                        </div>
                      )}
                    </div>

                    <div className="flex flex-1 flex-col justify-between gap-2.5 p-2.5">
                      <div className="space-y-1">
                        <div className="flex items-center justify-between gap-1">
                          <span className="truncate text-[10px] font-bold uppercase tracking-wider text-[var(--text-secondary)]">
                            {prod.marca}
                          </span>
                          <Badge
                            variant={
                              prod.stockTotalDisponible > 0 ? "success" : "danger"
                            }
                            className="shrink-0 font-tabular text-[10px]"
                          >
                            Stock: {prod.stockTotalDisponible}
                          </Badge>
                        </div>
                        <p className="line-clamp-2 text-xs font-semibold leading-snug text-[var(--text-primary)]">
                          {prod.descripcion}
                        </p>
                      </div>

                      <div className="flex items-center justify-between gap-1.5 border-t border-[var(--border-subtle)] pt-2">
                        <div className="font-tabular">
                          <p className="text-xs font-bold text-[var(--brand-steel)]">
                            {precioListaUsd !== null
                              ? `US$ ${precioListaUsd.toFixed(2)}`
                              : "Sin precio"}
                          </p>
                          {precioListaUsd !== null ? (
                            <p className="text-[10px] text-[var(--text-secondary)]">
                              S/ {redondear(precioListaUsd * tcTienda, 2).toFixed(2)}
                            </p>
                          ) : null}
                        </div>

                        {puedeCrearPedido ? (
                          <Link
                            href={`/ventas/pedidos/nuevo?productoId=${prod.id}`}
                            onClick={(e) => e.stopPropagation()}
                            className="inline-flex min-h-8 items-center gap-1 rounded-[var(--radius-control)] bg-[var(--brand-crimson)] px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-[var(--brand-crimson-hover)]"
                          >
                            <FilePlus2 className="h-3 w-3" aria-hidden="true" />
                            <span>Vender</span>
                          </Link>
                        ) : null}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>

            {totalPaginasCatalogo > 1 ? (
              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--border-subtle)] pt-3">
                <p className="font-tabular text-xs text-[var(--text-secondary)]">
                  Pagina <strong>{paginaActualCatalogo}</strong> de{" "}
                  <strong>{totalPaginasCatalogo}</strong> ({productos.length} productos)
                </p>
                <div className="flex items-center gap-2">
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={paginaActualCatalogo <= 1}
                    onClick={() =>
                      setPaginaCatalogo((p) => Math.max(1, p - 1))
                    }
                  >
                    <ChevronLeft className="h-4 w-4" aria-hidden="true" />
                    <span>Anterior</span>
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={paginaActualCatalogo >= totalPaginasCatalogo}
                    onClick={() =>
                      setPaginaCatalogo((p) =>
                        Math.min(totalPaginasCatalogo, p + 1)
                      )
                    }
                  >
                    <span>Siguiente</span>
                    <ChevronRight className="h-4 w-4" aria-hidden="true" />
                  </Button>
                </div>
              </div>
            ) : null}
          </CardContent>
        </Card>
      ) : (
        <div className="space-y-5">
          <div>
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => seleccionarProducto(null)}
            >
              <ArrowLeft className="h-4 w-4" aria-hidden="true" />
              <span>Volver al catalogo ({productos.length})</span>
            </Button>
          </div>
          {/* Ficha Principal del Producto Seleccionado */}
          <Card className="border-[var(--brand-crimson)]/25">
            <CardContent className="p-4 sm:p-5">
              <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
                <div className="space-y-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge variant="brand" className="font-tabular text-xs">
                      COD. {productoActivo.codigo}
                    </Badge>
                    <Badge variant="steel">
                      {productoActivo.categoria_nombre}
                    </Badge>
                    <Badge variant="neutral">{productoActivo.marca}</Badge>
                    {productoActivo.medida_busqueda ? (
                      <Badge variant="neutral" className="font-tabular">
                        {productoActivo.medida_busqueda}
                      </Badge>
                    ) : null}
                  </div>
                  <h2 className="text-lg font-bold tracking-tight text-[var(--text-primary)] sm:text-xl">
                    {productoActivo.descripcion}
                  </h2>
                  <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-[var(--text-secondary)]">
                    {productoActivo.codigo_proveedor ? (
                      <span>
                        Cod. Prov:{" "}
                        <strong className="font-tabular text-[var(--text-primary)]">
                          {productoActivo.codigo_proveedor}
                        </strong>
                      </span>
                    ) : null}
                    {productoActivo.modelo ? (
                      <span>
                        Modelo:{" "}
                        <strong className="text-[var(--text-primary)]">
                          {productoActivo.modelo}
                        </strong>
                      </span>
                    ) : null}
                    <span>
                      Peso:{" "}
                      <strong className="font-tabular text-[var(--text-primary)]">
                        {productoActivo.peso_kg.toFixed(2)} kg
                      </strong>
                    </span>
                    <span>
                      Cubicaje:{" "}
                      <strong className="font-tabular text-[var(--text-primary)]">
                        {productoActivo.cubicaje.toFixed(2)}
                      </strong>
                    </span>
                  </div>
                </div>

                {/* KPIs Rapidos + Viajando + CTA Pedido */}
                <div className="flex flex-wrap items-center gap-2.5">
                  <div className="rounded-lg border border-[var(--status-success-border)] bg-[var(--status-success-bg)] px-3.5 py-2 text-center">
                    <p className="text-[10px] font-bold uppercase tracking-wider text-[var(--status-success-fg)]">
                      Stock Global
                    </p>
                    <p className="font-tabular text-xl font-bold text-[var(--status-success-fg)]">
                      {productoActivo.stockTotalDisponible} unid.
                    </p>
                  </div>

                  <div className="rounded-lg border border-[var(--status-warning-border)] bg-[var(--status-warning-bg)] px-3.5 py-2 text-center">
                    <p className="text-[10px] font-bold uppercase tracking-wider text-[var(--status-warning-fg)]">
                      Separaciones
                    </p>
                    <p className="font-tabular text-xl font-bold text-[var(--status-warning-fg)]">
                      {totalSeparaciones} unid.
                    </p>
                  </div>

                  <Button
                    variant={totalViajando > 0 ? "brand" : "outline"}
                    size="md"
                    onClick={() => setModalViajandoAbierto(true)}
                  >
                    <Ship className="h-4 w-4" aria-hidden="true" />
                    <span>Viajando ({totalViajando})</span>
                  </Button>

                  {puedeCrearPedido ? (
                    <Link
                      href={`/ventas/pedidos/nuevo?productoId=${productoActivo.id}`}
                      className="inline-flex min-h-11 items-center gap-2 rounded-[var(--radius-control)] bg-[var(--brand-steel)] px-4 text-sm font-semibold text-white hover:bg-[var(--brand-steel-hover)]"
                    >
                      <FilePlus2 className="h-4 w-4" aria-hidden="true" />
                      <span>Vender</span>
                    </Link>
                  ) : null}
                </div>
              </div>
            </CardContent>
          </Card>

          {/* Grid Principal: Stock por Almacen + Precios/Costos + Multimedia */}
          <div className="grid grid-cols-1 gap-5 xl:grid-cols-12">
            {/* Columna Izquierda: Stock por Almacen (10 sedes) */}
            <Card className="xl:col-span-7">
              <CardHeader>
                <CardTitle className="flex items-center gap-2 text-base">
                  <Warehouse
                    className="h-4 w-4 text-[var(--brand-crimson)]"
                    aria-hidden="true"
                  />
                  <span>Stock por Almacen ({filasStockSedes.length} sedes)</span>
                </CardTitle>
                <CardDescription>
                  Desglose fisico, separaciones reservadas, disponible comercial y ubicacion por zonas/racks.
                </CardDescription>
              </CardHeader>
              <CardContent className="p-0 sm:p-4">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Sede / Almacen</TableHead>
                      <TableHead className="text-right">Fisico</TableHead>
                      <TableHead className="text-right">Separaciones</TableHead>
                      <TableHead className="text-right">Disponible</TableHead>
                      <TableHead>Zonas / Racks</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {filasStockSedes.map((fila) => (
                      <TableRow
                        key={fila.almacen.id}
                        className={
                          fila.esSedeActiva
                            ? "bg-[var(--brand-steel-soft)]/60"
                            : undefined
                        }
                      >
                        <TableCell>
                          <div className="flex items-center gap-2">
                            <span className="font-tabular text-xs font-bold text-[var(--text-secondary)]">
                              {fila.almacen.codigo_tienda}
                            </span>
                            <span className="font-semibold text-[var(--text-primary)]">
                              {fila.almacen.nombre}
                            </span>
                            {fila.esSedeActiva ? (
                              <Badge variant="steel" className="px-1.5 py-0 text-[10px]">
                                Activa
                              </Badge>
                            ) : null}
                          </div>
                        </TableCell>
                        <TableCell className="text-right font-tabular">
                          {fila.fisico}
                        </TableCell>
                        <TableCell className="text-right font-tabular text-[var(--status-warning-fg)]">
                          {fila.reservado}
                        </TableCell>
                        <TableCell className="text-right font-tabular font-bold">
                          <span
                            className={
                              fila.disponible > 0
                                ? "text-[var(--status-success-fg)]"
                                : "text-[var(--text-secondary)]"
                            }
                          >
                            {fila.disponible} UNID.
                          </span>
                        </TableCell>
                        <TableCell>
                          {fila.zonas.length > 0 ? (
                            <div className="flex flex-wrap gap-1">
                              {fila.zonas.map((z) => (
                                <Badge
                                  key={z.zona_id}
                                  variant="neutral"
                                  className="font-tabular px-1.5 py-0 text-[11px]"
                                >
                                  <MapPin className="h-3 w-3" aria-hidden="true" />
                                  {z.codigo_zona}: {z.cantidad_disponible}
                                </Badge>
                              ))}
                            </div>
                          ) : (
                            <span className="text-xs text-[var(--text-secondary)]">
                              -
                            </span>
                          )}
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                  <TableFooter>
                    <TableRow>
                      <TableCell>STOCK GLOBAL</TableCell>
                      <TableCell className="text-right font-tabular">
                        {productoActivo.stockTotalFisico}
                      </TableCell>
                      <TableCell className="text-right font-tabular text-[var(--status-warning-fg)]">
                        {totalSeparaciones}
                      </TableCell>
                      <TableCell className="text-right font-tabular text-[var(--status-success-fg)]">
                        {productoActivo.stockTotalDisponible} UNID.
                      </TableCell>
                      <TableCell className="text-xs text-[var(--text-secondary)]">
                        Viajando: {totalViajando} unid.
                      </TableCell>
                    </TableRow>
                  </TableFooter>
                </Table>
              </CardContent>
            </Card>

            {/* Columna Derecha: Precios / Costos + Multimedia */}
            <div className="space-y-5 xl:col-span-5">
              {/* Tabla Precios y Costos */}
              <Card>
                <CardHeader>
                  <CardTitle className="text-base">
                    {esAdmin ? "Precios y Costos (IGV 18% Incluido)" : "Matriz de Precios Comerciales"}
                  </CardTitle>
                  <CardDescription>
                    Conversion en vivo usando T.C. Tienda S/ {tcTienda.toFixed(2)}.
                  </CardDescription>
                </CardHeader>
                <CardContent className="space-y-4">
                  {contexto.perfil.rol === "ALMACENERO" ? (
                    <p className="rounded-md border border-[var(--border-subtle)] bg-[var(--bg-muted)] p-3 text-xs text-[var(--text-secondary)]">
                      El perfil Almacenero consulta disponibilidad fisica y zonas sin exposicion de tarifas comerciales ni costos.
                    </p>
                  ) : productoActivo.precios.length === 0 ? (
                    <p className="text-xs text-[var(--text-secondary)]">
                      Sin listas de precios configuradas para este producto.
                    </p>
                  ) : (
                    <Table>
                      <TableHeader>
                        <TableRow>
                          <TableHead>Lista / Canal</TableHead>
                          <TableHead className="text-right">Precio US$</TableHead>
                          <TableHead className="text-right">Precio S/</TableHead>
                          <TableHead className="text-right">Min. US$</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {productoActivo.precios.map((pr) => {
                          const precioPen = redondear(
                            pr.precio_usd_con_igv * tcTienda,
                            2
                          );
                          return (
                            <TableRow key={pr.lista_precio_id}>
                              <TableCell className="font-semibold text-xs">
                                {pr.lista_nombre}
                                <span className="ml-1 text-[11px] font-normal text-[var(--text-secondary)]">
                                  ({pr.lista_codigo})
                                </span>
                              </TableCell>
                              <TableCell className="text-right font-tabular font-bold">
                                US$ {pr.precio_usd_con_igv.toFixed(2)}
                              </TableCell>
                              <TableCell className="text-right font-tabular font-semibold text-[var(--brand-steel)]">
                                S/ {precioPen.toFixed(2)}
                              </TableCell>
                              <TableCell className="text-right font-tabular text-xs text-[var(--text-secondary)]">
                                US$ {pr.precio_minimo_usd_con_igv.toFixed(2)}
                              </TableCell>
                            </TableRow>
                          );
                        })}
                      </TableBody>
                    </Table>
                  )}

                  {/* Bloque de Costos: ESTRICTAMENTE SOLO ADMIN */}
                  {esAdmin && costoReferenciaAdmin ? (
                    <div className="rounded-lg border border-[var(--brand-crimson)]/35 bg-[var(--brand-crimson-soft)]/50 p-3">
                      <div className="flex items-center justify-between text-xs font-bold uppercase tracking-wider text-[var(--brand-crimson)]">
                        <span>Costo Promedio Interno (Solo Admin)</span>
                        <span>Sede: {costoReferenciaAdmin.sedeNombre}</span>
                      </div>
                      <div className="mt-2 grid grid-cols-2 gap-3 font-tabular">
                        <div className="rounded bg-[var(--bg-surface)] p-2.5 border border-[var(--border-subtle)]">
                          <span className="block text-[11px] text-[var(--text-secondary)]">
                            COSTO US$ (sin IGV)
                          </span>
                          <span className="text-base font-bold text-[var(--text-primary)]">
                            US$ {costoReferenciaAdmin.costoUsd.toFixed(4)}
                          </span>
                        </div>
                        <div className="rounded bg-[var(--bg-surface)] p-2.5 border border-[var(--border-subtle)]">
                          <span className="block text-[11px] text-[var(--text-secondary)]">
                            COSTO S/ (ref. T.C.)
                          </span>
                          <span className="text-base font-bold text-[var(--text-primary)]">
                            S/ {costoReferenciaAdmin.costoPen.toFixed(2)}
                          </span>
                        </div>
                      </div>
                    </div>
                  ) : null}
                </CardContent>
              </Card>

              {/* Ficha Multimedia: Foto, Ficha Tecnica, Video y Especificaciones */}
              <Card>
                <CardHeader>
                  <CardTitle className="flex items-center gap-2 text-base">
                    <Package
                      className="h-4 w-4 text-[var(--brand-steel)]"
                      aria-hidden="true"
                    />
                    <span>Ficha Multimedia y Especificaciones</span>
                  </CardTitle>
                </CardHeader>
                <CardContent className="space-y-4">
                  {/* Fotografia real */}
                  <div className="overflow-hidden rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-muted)]">
                    {productoActivo.url_foto && !errorImagen ? (
                      <div className="relative">
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img
                          src={productoActivo.url_foto}
                          alt={productoActivo.descripcion}
                          onError={() => setErrorImagen(true)}
                          className="h-56 w-full object-contain bg-white p-2"
                        />
                        <button
                          type="button"
                          onClick={() => setModalFotoAbierto(true)}
                          className="absolute bottom-2 right-2 inline-flex min-h-9 items-center gap-1.5 rounded-md bg-slate-900/80 px-2.5 py-1 text-xs font-semibold text-white hover:bg-slate-900 cursor-pointer"
                        >
                          <ZoomIn className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>Ampliar</span>
                        </button>
                      </div>
                    ) : (
                      <div className="flex h-40 flex-col items-center justify-center gap-1.5 text-xs text-[var(--text-secondary)]">
                        <ImageOff className="h-6 w-6" aria-hidden="true" />
                        <span>Sin fotografia registrada</span>
                      </div>
                    )}
                  </div>

                  {/* Ficha tecnica (Con Logo / Sin Logo) + Video tecnico */}
                  <div className="flex flex-wrap gap-2">
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      disabled={!productoActivo.url_ficha_tecnica}
                      onClick={() =>
                        productoActivo.url_ficha_tecnica &&
                        setFichaPreview({
                          titulo: `Ficha Tecnica Con Logo — ${productoActivo.codigo}`,
                          url: productoActivo.url_ficha_tecnica,
                          nombreDescarga: `${productoActivo.codigo}-ficha-con-logo.jpg`,
                        })
                      }
                    >
                      <FileText className="h-4 w-4 text-[var(--brand-steel)]" aria-hidden="true" />
                      <span>Ver ficha tecnica con logo</span>
                    </Button>

                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      disabled={!productoActivo.url_ficha_tecnica_sin_logo}
                      onClick={() =>
                        productoActivo.url_ficha_tecnica_sin_logo &&
                        setFichaPreview({
                          titulo: `Ficha Tecnica Sin Logo — ${productoActivo.codigo}`,
                          url: productoActivo.url_ficha_tecnica_sin_logo,
                          nombreDescarga: `${productoActivo.codigo}-ficha-sin-logo.jpg`,
                        })
                      }
                    >
                      <FileText className="h-4 w-4 text-[var(--text-secondary)]" aria-hidden="true" />
                      <span>Ver ficha tecnica sin logo</span>
                    </Button>

                    {productoActivo.urls_video.map((url, idx) => (
                      <Button
                        key={`${url}-${idx}`}
                        type="button"
                        size="sm"
                        variant="outline"
                        className="border-[var(--brand-crimson)]/40 bg-[var(--brand-crimson-soft)] text-[var(--brand-crimson)] hover:opacity-90"
                        onClick={() =>
                          setVideoPreview({
                            titulo: `Video Tecnico ${
                              productoActivo.urls_video.length > 1 ? idx + 1 : ""
                            } — ${productoActivo.codigo}`.trim(),
                            url,
                          })
                        }
                      >
                        <PlayCircle className="h-4 w-4" aria-hidden="true" />
                        <span>
                          Video tecnico
                          {productoActivo.urls_video.length > 1 ? ` ${idx + 1}` : ""}
                        </span>
                      </Button>
                    ))}
                  </div>

                  {/* Especificaciones tecnicas JSONB */}
                  {Object.keys(productoActivo.especificaciones).length > 0 ? (
                    <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-muted)] p-3">
                      <p className="mb-2 text-xs font-bold uppercase tracking-wider text-[var(--text-secondary)]">
                        Especificaciones Tecnicas
                      </p>
                      <dl className="grid grid-cols-2 gap-2 text-xs">
                        {Object.entries(productoActivo.especificaciones).map(
                          ([k, v]) => (
                            <div
                              key={k}
                              className="rounded bg-[var(--bg-surface)] px-2.5 py-1.5 border border-[var(--border-subtle)]"
                            >
                              <dt className="text-[10px] font-semibold uppercase text-[var(--text-secondary)]">
                                {formatearEtiquetaSpec(k)}
                              </dt>
                              <dd className="mt-0.5 font-tabular font-semibold text-[var(--text-primary)]">
                                {typeof v === "boolean"
                                  ? v
                                    ? "Si"
                                    : "No"
                                  : String(v ?? "-")}
                              </dd>
                            </div>
                          )
                        )}
                      </dl>
                    </div>
                  ) : null}
                </CardContent>
              </Card>
            </div>
          </div>
        </div>
      )}

      {/* Modal Mercaderia Viajando */}
      <Dialog
        open={modalViajandoAbierto}
        onClose={() => setModalViajandoAbierto(false)}
        title="Mercaderia Viajando en Transito"
        description={
          productoActivo
            ? `${productoActivo.codigo} — ${productoActivo.descripcion}`
            : undefined
        }
        className="md:max-w-2xl"
      >
        {!productoActivo || productoActivo.viajando.length === 0 ? (
          <div className="py-6 text-center text-sm text-[var(--text-secondary)]">
            No hay embarques de importacion en transito para este producto.
          </div>
        ) : (
          <div className="space-y-3">
            {productoActivo.viajando.map((v) => {
              const destino = mapaAlmacenes.get(v.almacen_destino_id);
              return (
                <div
                  key={`${v.importacion_id}-${v.codigo_carpeta}`}
                  className="flex flex-col gap-2 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-muted)] p-3 sm:flex-row sm:items-center sm:justify-between"
                >
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-tabular text-sm font-bold text-[var(--brand-steel)]">
                        Carpeta {v.codigo_carpeta}
                      </span>
                      <Badge variant="steel">{v.estado}</Badge>
                    </div>
                    <p className="mt-1 text-xs text-[var(--text-secondary)]">
                      Destino:{" "}
                      <strong className="text-[var(--text-primary)]">
                        {destino
                          ? `${destino.codigo_tienda}:${destino.nombre}`
                          : v.almacen_destino_id}
                      </strong>{" "}
                      · Arribo estimado:{" "}
                      <strong className="font-tabular text-[var(--text-primary)]">
                        {v.fecha_arribo_estimada}
                      </strong>
                    </p>
                    {v.certificado_homologacion_nro ? (
                      <p className="mt-0.5 inline-flex items-center gap-1 text-xs text-[var(--status-success-fg)]">
                        <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Homologacion: {v.certificado_homologacion_nro}</span>
                      </p>
                    ) : null}
                  </div>
                  <div className="font-tabular text-right">
                    <span className="text-lg font-bold text-[var(--text-primary)]">
                      {v.cantidad} UNID.
                    </span>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </Dialog>

      {/* Modal Ampliar Fotografia */}
      <Dialog
        open={modalFotoAbierto}
        onClose={() => setModalFotoAbierto(false)}
        title={productoActivo?.descripcion ?? "Fotografia de Producto"}
        className="md:max-w-3xl"
      >
        {productoActivo?.url_foto ? (
          <div className="flex flex-col items-center gap-3">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={productoActivo.url_foto}
              alt={productoActivo.descripcion}
              className="max-h-[70dvh] w-auto rounded-lg object-contain"
            />
            {productoActivo.url_ficha_tecnica ? (
              <button
                type="button"
                onClick={() => {
                  setModalFotoAbierto(false);
                  setFichaPreview({
                    titulo: `Ficha Tecnica Con Logo — ${productoActivo.codigo}`,
                    url: productoActivo.url_ficha_tecnica!,
                    nombreDescarga: `${productoActivo.codigo}-ficha-con-logo.jpg`,
                  });
                }}
                className="inline-flex items-center gap-1.5 text-sm font-semibold text-[var(--brand-steel)] underline cursor-pointer"
              >
                <span>Abrir ficha tecnica completa</span>
                <ExternalLink className="h-4 w-4" aria-hidden="true" />
              </button>
            ) : null}
          </div>
        ) : null}
      </Dialog>

      {/* Modal Vista Previa Ficha Tecnica + Descarga JPG */}
      <Dialog
        open={Boolean(fichaPreview)}
        onClose={() => {
          setFichaPreview(null);
          setErrorDescargaJpg(null);
        }}
        title={fichaPreview?.titulo ?? "Vista Previa Ficha Tecnica"}
        className="md:max-w-3xl"
        footer={
          fichaPreview ? (
            <>
              <Button
                type="button"
                variant="outline"
                onClick={() => setFichaPreview(null)}
              >
                Cerrar
              </Button>
              {!fichaPreview.url.toLowerCase().endsWith(".pdf") ? (
                <Button
                  type="button"
                  variant="brand"
                  loading={descargandoJpg}
                  onClick={async () => {
                    setErrorDescargaJpg(null);
                    setDescargandoJpg(true);
                    try {
                      await descargarImagenComoJpg(
                        fichaPreview.url,
                        fichaPreview.nombreDescarga
                      );
                    } catch (err) {
                      setErrorDescargaJpg(
                        err instanceof Error
                          ? err.message
                          : "No se pudo convertir la ficha a JPG."
                      );
                    } finally {
                      setDescargandoJpg(false);
                    }
                  }}
                >
                  <Download className="h-4 w-4" aria-hidden="true" />
                  <span>Descargar JPG</span>
                </Button>
              ) : (
                <a
                  href={fichaPreview.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex min-h-10 items-center gap-2 rounded-[var(--radius-control)] bg-[var(--brand-crimson)] px-4 text-xs font-semibold text-white"
                >
                  <ExternalLink className="h-4 w-4" aria-hidden="true" />
                  <span>Abrir PDF</span>
                </a>
              )}
            </>
          ) : null
        }
      >
        {fichaPreview ? (
          <div className="space-y-3">
            {errorDescargaJpg ? (
              <div
                role="alert"
                className="rounded-[var(--radius-control)] border border-[var(--status-danger-border)] bg-[var(--status-danger-bg)] px-3 py-2 text-xs text-[var(--status-danger-fg)]"
              >
                {errorDescargaJpg}
              </div>
            ) : null}
            <div className="flex justify-center overflow-hidden rounded-[var(--radius-control)] border border-[var(--border-subtle)] bg-[var(--bg-muted)] p-2">
              {fichaPreview.url.toLowerCase().endsWith(".pdf") ? (
                <iframe
                  src={fichaPreview.url}
                  title={fichaPreview.titulo}
                  className="h-[65dvh] w-full rounded bg-white"
                />
              ) : (
                /* eslint-disable-next-line @next/next/no-img-element */
                <img
                  src={fichaPreview.url}
                  alt={fichaPreview.titulo}
                  className="max-h-[68dvh] w-auto rounded object-contain bg-white"
                />
              )}
            </div>
          </div>
        ) : null}
      </Dialog>

      {/* Modal Vista Previa Video Tecnico (YouTube) */}
      <Dialog
        open={Boolean(videoPreview)}
        onClose={() => setVideoPreview(null)}
        title={videoPreview?.titulo ?? "Video Tecnico"}
        className="md:max-w-3xl"
        footer={
          videoPreview ? (
            <>
              <Button
                type="button"
                variant="outline"
                onClick={() => setVideoPreview(null)}
              >
                Cerrar
              </Button>
              <a
                href={videoPreview.url}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex min-h-10 items-center gap-2 rounded-[var(--radius-control)] bg-[var(--brand-crimson)] px-4 text-xs font-semibold text-white hover:bg-[var(--brand-crimson-hover)]"
              >
                <ExternalLink className="h-4 w-4" aria-hidden="true" />
                <span>Abrir en YouTube</span>
              </a>
            </>
          ) : null
        }
      >
        {videoPreview ? (
          <div className="space-y-3">
            {obtenerYoutubeEmbedUrl(videoPreview.url) ? (
              <div className="aspect-video w-full overflow-hidden rounded-[var(--radius-control)] border border-[var(--border-subtle)] bg-black">
                <iframe
                  src={obtenerYoutubeEmbedUrl(videoPreview.url)!}
                  title={videoPreview.titulo}
                  className="h-full w-full"
                  allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
                  allowFullScreen
                />
              </div>
            ) : (
              <div className="rounded-[var(--radius-control)] border border-[var(--border-subtle)] bg-[var(--bg-muted)] p-4 text-center text-xs text-[var(--text-secondary)]">
                Vista previa embebida no disponible para este enlace. Usa el boton
                &quot;Abrir en YouTube&quot; para verlo en nueva pestana.
              </div>
            )}
          </div>
        ) : null}
      </Dialog>
    </div>
  );
}
