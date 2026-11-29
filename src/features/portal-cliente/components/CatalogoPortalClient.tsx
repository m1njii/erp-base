"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useQuery } from "@tanstack/react-query";
import type { ColumnDef } from "@tanstack/react-table";
import {
  CheckCircle2,
  ExternalLink,
  FileText,
  ImageOff,
  LayoutGrid,
  List,
  MapPin,
  Minus,
  PlayCircle,
  Plus,
  Search,
  ShoppingCart,
  SlidersHorizontal,
  X,
} from "lucide-react";
import {
  listarCatalogoPortalAction,
  type ProductoPortalDTO,
} from "@/features/portal-cliente/actions";
import { useCarritoPortal } from "@/features/portal-cliente/components/portal-carrito";
import { queryKeys } from "@/lib/query-keys";
import { ResponsiveDataGrid } from "@/components/data-display/ResponsiveDataGrid";
import { EmptyState } from "@/components/feedback/EmptyState";
import { ErrorState } from "@/components/feedback/ErrorState";
import { SkeletonTable } from "@/components/feedback/SkeletonTable";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Dialog } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { cn } from "@/components/ui/cn";

export interface CatalogoPortalInicial {
  empresaId: string;
  tcTiendaVenta: number;
  cliente: {
    id: string;
    razon_social: string;
    lista_precio_id: string;
    condicion_habitual: string;
    es_moroso: boolean;
    bloqueado_venta: boolean;
  };
  sedesVisibles: Array<{
    id: string;
    nombre: string;
    direccion: string;
  }>;
  categorias: Array<{
    id: string;
    codigo: string;
    nombre: string;
    esquema_atributos: string;
  }>;
  productos: ProductoPortalDTO[];
  total: number;
  page: number;
  pageSize: number;
}

type EstadoDisponibilidadUI = {
  etiqueta: "Disponible" | "Stock limitado" | "Agotado";
  variante: "success" | "warning" | "danger";
  puedeComprar: boolean;
};

function obtenerEstadoDisponibilidad(
  disponibilidad: ProductoPortalDTO["disponibilidad"]
): EstadoDisponibilidadUI {
  if (!disponibilidad || disponibilidad.stock_disponible_total <= 0) {
    return {
      etiqueta: "Agotado",
      variante: "danger",
      puedeComprar: false,
    };
  }
  if (disponibilidad.estado_disponibilidad === "DISPONIBLE") {
    return {
      etiqueta: "Disponible",
      variante: "success",
      puedeComprar: true,
    };
  }
  if (disponibilidad.estado_disponibilidad === "ULTIMAS_UNIDADES") {
    return {
      etiqueta: "Stock limitado",
      variante: "warning",
      puedeComprar: true,
    };
  }
  return {
    etiqueta: "Stock limitado",
    variante: "warning",
    puedeComprar: true,
  };
}

function obtenerEmbedYoutube(url: string): string | null {
  try {
    const parsed = new URL(url);
    const host = parsed.hostname.replace(/^www\./, "");
    let videoId: string | null = null;

    if (host === "youtu.be") {
      videoId = parsed.pathname.slice(1).split("/")[0] || null;
    } else if (host === "youtube.com" || host === "m.youtube.com") {
      if (parsed.pathname === "/watch") {
        videoId = parsed.searchParams.get("v");
      } else if (parsed.pathname.startsWith("/shorts/")) {
        videoId = parsed.pathname.split("/")[2] || null;
      } else if (parsed.pathname.startsWith("/embed/")) {
        videoId = parsed.pathname.split("/")[2] || null;
      }
    }

    if (!videoId || !/^[A-Za-z0-9_-]{6,20}$/.test(videoId)) {
      return null;
    }
    return `https://www.youtube.com/embed/${videoId}`;
  } catch {
    return null;
  }
}

const ETIQUETAS_ESPECIFICACION: Record<string, string> = {
  atributo_primario: "Especificacion Primaria",
  atributo_secundario: "Especificacion Secundaria",
  atributo_terciario: "Especificacion Terciaria",
  voltaje: "Voltaje / Tension",
  potencia: "Potencia",
  amperaje: "Amperaje",
  rpm: "Velocidad (RPM)",
  motor: "Tipo de Motor",
  eje: "Eje / Montaje",
  mandril: "Mandril / Capacidad",
  diametro: "Diametro",
  diametro_disco: "Diametro de Corte",
  caudal: "Caudal",
  caudal_max: "Caudal Maximo",
  presion_max: "Presion Maxima",
  capacidad_tanque: "Capacidad",
  altura_max: "Altura Maxima",
  combustible: "Alimentacion / Combustible",
  ciclo_trabajo: "Ciclo de Trabajo",
  procesos: "Procesos",
  autonomia_h: "Autonomia (h)",
  aplicacion: "Aplicacion",
  color: "Color",
  material: "Material",
  acabado: "Acabado",
  capacidad_carga_kg: "Capacidad Carga (kg)",
};

function formatearClaveSpec(clave: string): string {
  if (ETIQUETAS_ESPECIFICACION[clave]) return ETIQUETAS_ESPECIFICACION[clave];
  return clave.replace(/_/g, " ").replace(/\b\w/g, (l) => l.toUpperCase());
}

function formatearValorSpec(val: unknown): string {
  if (typeof val === "boolean") return val ? "Si" : "No";
  if (val === null || val === undefined || val === "") return "-";
  return String(val);
}

export function CatalogoPortalClient({
  inicial,
}: {
  inicial: CatalogoPortalInicial;
}) {
  const pathname = usePathname();
  const basePath = pathname.startsWith("/portal") ? "/portal" : "";

  const [busquedaInput, setBusquedaInput] = useState("");
  const [busquedaAplicada, setBusquedaAplicada] = useState("");
  const [categoria, setCategoria] = useState("");
  const [atributoPrimario, setAtributoPrimario] = useState("");
  const [marca, setMarca] = useState("");
  const [page, setPage] = useState(1);
  const pageSize = 24;

  const [vistaDesktop, setVistaDesktop] = useState<"tarjetas" | "tabla">(
    "tarjetas"
  );
  const [monedaPrincipal, setMonedaPrincipal] = useState<"USD" | "PEN">("USD");
  const [mostrarFiltrosAvanzados, setMostrarFiltrosAvanzados] = useState(false);
  const [cantidadesDraft, setCantidadesDraft] = useState<
    Record<string, number>
  >({});
  const [ultimoAgregadoId, setUltimoAgregadoId] = useState<string | null>(null);
  const [productoModal, setProductoModal] = useState<ProductoPortalDTO | null>(
    null
  );
  const [videoActivoIdx, setVideoActivoIdx] = useState(0);
  const [fotosConError, setFotosConError] = useState<Record<string, boolean>>(
    {}
  );

  const { items: carritoItems, totalUnidades, agregarItem } = useCarritoPortal(
    inicial.cliente.id
  );

  const mapEnCarrito = useMemo(
    () => new Map(carritoItems.map((i) => [i.productoId, i.cantidad])),
    [carritoItems]
  );

  // Debounce de busqueda para evitar rafagas mientras escribe medida (ej. 265/50 R20)
  useEffect(() => {
    const timer = window.setTimeout(() => {
      setBusquedaAplicada(busquedaInput.trim());
      setPage(1);
    }, 300);
    return () => window.clearTimeout(timer);
  }, [busquedaInput]);

  const filtrosQuery = useMemo(
    () => ({
      q: busquedaAplicada || undefined,
      categoria: categoria || undefined,
      atributoPrimario: atributoPrimario.trim() || undefined,
      marca: marca.trim() || undefined,
      page,
      pageSize,
    }),
    [busquedaAplicada, categoria, atributoPrimario, marca, page]
  );

  const esEstadoInicial =
    !busquedaAplicada &&
    !categoria &&
    !atributoPrimario.trim() &&
    !marca.trim() &&
    page === 1;

  const { data, isLoading, isFetching, error, refetch } = useQuery({
    queryKey: queryKeys.portalCatalogo(filtrosQuery),
    queryFn: async () => {
      const res = await listarCatalogoPortalAction(filtrosQuery);
      if (!res.ok) {
        throw new Error(res.error.mensajeUsuario);
      }
      return res.datos;
    },
    initialData: esEstadoInicial ? inicial : undefined,
    staleTime: 30_000,
  });

  const productos = data?.productos ?? [];
  const totalResultados = data?.total ?? 0;
  const totalPaginas = Math.max(1, Math.ceil(totalResultados / pageSize));
  const categorias = data?.categorias ?? inicial.categorias;
  const clienteInfo = data?.cliente ?? inicial.cliente;

  const obtenerCantidadDraft = (prodId: string) => cantidadesDraft[prodId] ?? 1;

  const cambiarCantidadDraft = (
    prodId: string,
    siguiente: number,
    maxDisponible: number
  ) => {
    const acotado =
      maxDisponible > 0
        ? Math.min(Math.max(1, siguiente), maxDisponible)
        : Math.max(1, siguiente);
    setCantidadesDraft((prev) => ({ ...prev, [prodId]: acotado }));
  };

  const manejarAgregarCarrito = (prod: ProductoPortalDTO) => {
    const estado = obtenerEstadoDisponibilidad(prod.disponibilidad);
    if (!estado.puedeComprar || clienteInfo.bloqueado_venta) return;

    const maxDisp = prod.disponibilidad?.stock_disponible_total ?? 0;
    const qty = obtenerCantidadDraft(prod.id);

    agregarItem(
      {
        productoId: prod.id,
        codigo: prod.codigo,
        descripcion: prod.descripcion,
        marca: prod.marca,
        modelo: prod.modelo,
        medida: prod.medida_busqueda,
        atributoPrimario: prod.atributo_primario,
        pesoKg: prod.peso_kg,
        puUsdConIgv: prod.precio_usd_con_igv,
        puPenConIgv: prod.precio_pen_con_igv,
        maxDisponible: maxDisp,
        urlFoto: prod.url_foto,
      },
      qty
    );

    setUltimoAgregadoId(prod.id);
    window.setTimeout(() => {
      setUltimoAgregadoId((actual) => (actual === prod.id ? null : actual));
    }, 2200);
  };

  const limpiarFiltros = () => {
    setBusquedaInput("");
    setBusquedaAplicada("");
    setCategoria("");
    setAtributoPrimario("");
    setMarca("");
    setPage(1);
  };

  const hayFiltrosActivos = Boolean(
    busquedaAplicada || categoria || atributoPrimario.trim() || marca.trim()
  );

  const columnasTabla = useMemo<ColumnDef<ProductoPortalDTO, unknown>[]>(
    () => [
      {
        accessorKey: "codigo",
        header: "Codigo",
        cell: ({ row }) => (
          <span className="font-tabular text-xs font-semibold text-[var(--text-secondary)]">
            {row.original.codigo}
          </span>
        ),
      },
      {
        accessorKey: "descripcion",
        header: "Producto / Especificacion",
        cell: ({ row }) => {
          const p = row.original;
          return (
            <div className="min-w-[220px] space-y-0.5">
              <button
                type="button"
                onClick={() => {
                  setVideoActivoIdx(0);
                  setProductoModal(p);
                }}
                className="text-left font-semibold text-[var(--text-primary)] hover:text-[var(--brand-primary)] hover:underline cursor-pointer"
              >
                {p.descripcion}
              </button>
              <div className="flex flex-wrap items-center gap-2 text-xs text-[var(--text-secondary)]">
                <span>{p.marca}</span>
                {p.atributo_primario ? <span>{p.atributo_primario}</span> : null}
                {p.aplicacion ? <span>{p.aplicacion}</span> : null}
              </div>
            </div>
          );
        },
      },
      {
        accessorKey: "disponibilidad",
        header: "Disponibilidad",
        enableSorting: false,
        cell: ({ row }) => {
          const disp = row.original.disponibilidad;
          const est = obtenerEstadoDisponibilidad(disp);
          const sedesActivas = (disp?.sedes_disponibilidad ?? []).filter(
            (s) => s.disponibilidad !== "POR_CONFIRMAR"
          );
          return (
            <div className="space-y-1">
              <Badge variant={est.variante}>{est.etiqueta}</Badge>
              {sedesActivas.length > 0 ? (
                <p className="text-[11px] text-[var(--text-secondary)]">
                  {sedesActivas.map((s) => s.nombre).join(", ")}
                </p>
              ) : null}
            </div>
          );
        },
      },
      {
        accessorKey: "precio_usd_con_igv",
        header: "Precio Tarifa (IGV inc.)",
        cell: ({ row }) => {
          const p = row.original;
          return (
            <div className="font-tabular whitespace-nowrap">
              <p
                className={cn(
                  "font-bold",
                  monedaPrincipal === "USD"
                    ? "text-sm text-[var(--brand-crimson)]"
                    : "text-xs text-[var(--text-secondary)]"
                )}
              >
                US$ {p.precio_usd_con_igv.toFixed(2)}
              </p>
              <p
                className={cn(
                  "font-semibold",
                  monedaPrincipal === "PEN"
                    ? "text-sm text-[var(--brand-crimson)]"
                    : "text-xs text-[var(--text-secondary)]"
                )}
              >
                S/ {p.precio_pen_con_igv.toFixed(2)}
              </p>
            </div>
          );
        },
      },
      {
        id: "acciones",
        header: "Acciones",
        enableSorting: false,
        cell: ({ row }) => {
          const p = row.original;
          const est = obtenerEstadoDisponibilidad(p.disponibilidad);
          const qty = obtenerCantidadDraft(p.id);
          const enCarrito = mapEnCarrito.get(p.id) ?? 0;

          return (
            <div className="flex items-center gap-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => {
                  setVideoActivoIdx(0);
                  setProductoModal(p);
                }}
              >
                Ficha / Foto
              </Button>
              <div className="flex items-center rounded-[var(--radius-control)] border border-[var(--border-control)] bg-[var(--bg-surface)]">
                <button
                  type="button"
                  aria-label={`Disminuir cantidad de ${p.descripcion}`}
                  onClick={() =>
                    cambiarCantidadDraft(
                      p.id,
                      qty - 1,
                      p.disponibilidad?.stock_disponible_total ?? 0
                    )
                  }
                  className="inline-flex h-9 w-8 items-center justify-center text-[var(--text-primary)] hover:bg-[var(--bg-muted)] cursor-pointer"
                >
                  <Minus className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
                <span className="w-8 text-center font-tabular text-xs font-bold">
                  {qty}
                </span>
                <button
                  type="button"
                  aria-label={`Aumentar cantidad de ${p.descripcion}`}
                  onClick={() =>
                    cambiarCantidadDraft(
                      p.id,
                      qty + 1,
                      p.disponibilidad?.stock_disponible_total ?? 0
                    )
                  }
                  className="inline-flex h-9 w-8 items-center justify-center text-[var(--text-primary)] hover:bg-[var(--bg-muted)] cursor-pointer"
                >
                  <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              </div>
              <Button
                type="button"
                variant="brand"
                size="sm"
                disabled={!est.puedeComprar || clienteInfo.bloqueado_venta}
                onClick={() => manejarAgregarCarrito(p)}
              >
                <ShoppingCart className="h-3.5 w-3.5" aria-hidden="true" />
                <span>
                  {ultimoAgregadoId === p.id
                    ? "Agregado"
                    : enCarrito > 0
                      ? `En carrito (${enCarrito})`
                      : "Agregar"}
                </span>
              </Button>
            </div>
          );
        },
      },
    ],
    [
      monedaPrincipal,
      cantidadesDraft,
      mapEnCarrito,
      ultimoAgregadoId,
      clienteInfo.bloqueado_venta,
    ]
  );

  return (
    <div className="space-y-5">
      {/* Encabezado y acceso rapido al carrito */}
      <section className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-xl font-bold tracking-tight text-[var(--text-primary)] sm:text-2xl">
            Catalogo de Productos y Disponibilidad
          </h1>
          <p className="text-sm text-[var(--text-secondary)]">
            Precios exclusivos asignados a su cuenta (IGV 18% incluido). Busque
            por especificacion (ej. 18V, 850W), capacidad, marca o codigo.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div
            role="group"
            aria-label="Moneda principal visualizada"
            className="inline-flex rounded-[var(--radius-control)] border border-[var(--border-control)] bg-[var(--bg-surface)] p-0.5"
          >
            <button
              type="button"
              onClick={() => setMonedaPrincipal("USD")}
              className={cn(
                "min-h-10 rounded-md px-3 text-xs font-bold transition-colors cursor-pointer",
                monedaPrincipal === "USD"
                  ? "bg-[var(--brand-steel)] text-white"
                  : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
              )}
            >
              USD ($)
            </button>
            <button
              type="button"
              onClick={() => setMonedaPrincipal("PEN")}
              className={cn(
                "min-h-10 rounded-md px-3 text-xs font-bold transition-colors cursor-pointer",
                monedaPrincipal === "PEN"
                  ? "bg-[var(--brand-steel)] text-white"
                  : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
              )}
            >
              PEN (S/)
            </button>
          </div>

          <Link href={`${basePath}/nuevo-pedido`}>
            <Button variant="brand" size="md">
              <ShoppingCart className="h-4 w-4" aria-hidden="true" />
              <span>Ver Carrito ({totalUnidades})</span>
            </Button>
          </Link>
        </div>
      </section>

      {/* Barra de busqueda agil y filtros */}
      <Card>
        <CardContent className="space-y-3.5 p-3.5 sm:p-4">
          <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center">
            <div className="relative flex-1">
              <Search
                className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--text-secondary)]"
                aria-hidden="true"
              />
              <Input
                type="search"
                aria-label="Buscar por especificacion, capacidad, marca, codigo o descripcion"
                placeholder='Buscar especificacion (18V, 1/2", 2200W), marca (BOSCH, MAKITA) o codigo...'
                value={busquedaInput}
                onChange={(e) => setBusquedaInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    setBusquedaAplicada(busquedaInput.trim());
                    setPage(1);
                  }
                }}
                className="pl-9 pr-10"
              />
              {busquedaInput ? (
                <button
                  type="button"
                  aria-label="Limpiar busqueda"
                  onClick={() => {
                    setBusquedaInput("");
                    setBusquedaAplicada("");
                    setPage(1);
                  }}
                  className="absolute right-1 top-1/2 flex h-9 w-9 -translate-y-1/2 items-center justify-center rounded-md text-[var(--text-secondary)] hover:bg-[var(--bg-muted)] hover:text-[var(--text-primary)] cursor-pointer"
                >
                  <X className="h-4 w-4" aria-hidden="true" />
                </button>
              ) : null}
            </div>

            <div className="flex items-center gap-2">
              <Button
                type="button"
                variant={mostrarFiltrosAvanzados ? "secondary" : "outline"}
                size="md"
                onClick={() => setMostrarFiltrosAvanzados((prev) => !prev)}
                aria-expanded={mostrarFiltrosAvanzados}
                className="flex-1 sm:flex-initial"
              >
                <SlidersHorizontal className="h-4 w-4" aria-hidden="true" />
                <span>Filtros (Capacidad / Marca)</span>
              </Button>

              <div className="hidden md:inline-flex rounded-[var(--radius-control)] border border-[var(--border-control)] bg-[var(--bg-surface)] p-0.5">
                <button
                  type="button"
                  onClick={() => setVistaDesktop("tarjetas")}
                  aria-label="Vista en tarjetas"
                  aria-pressed={vistaDesktop === "tarjetas"}
                  className={cn(
                    "inline-flex h-10 w-10 items-center justify-center rounded-md cursor-pointer",
                    vistaDesktop === "tarjetas"
                      ? "bg-[var(--bg-muted)] text-[var(--brand-crimson)]"
                      : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                  )}
                >
                  <LayoutGrid className="h-4 w-4" aria-hidden="true" />
                </button>
                <button
                  type="button"
                  onClick={() => setVistaDesktop("tabla")}
                  aria-label="Vista en tabla"
                  aria-pressed={vistaDesktop === "tabla"}
                  className={cn(
                    "inline-flex h-10 w-10 items-center justify-center rounded-md cursor-pointer",
                    vistaDesktop === "tabla"
                      ? "bg-[var(--bg-muted)] text-[var(--brand-crimson)]"
                      : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                  )}
                >
                  <List className="h-4 w-4" aria-hidden="true" />
                </button>
              </div>
            </div>
          </div>

          {/* Categorias rapidas */}
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => {
                setCategoria("");
                setPage(1);
              }}
              className={cn(
                "min-h-10 rounded-[var(--radius-control)] border px-3 py-1.5 text-xs font-semibold transition-colors cursor-pointer",
                categoria === ""
                  ? "border-[var(--brand-crimson)] bg-[var(--brand-crimson)] text-white"
                  : "border-[var(--border-subtle)] bg-[var(--bg-muted)] text-[var(--text-primary)] hover:bg-[var(--bg-subtle)]"
              )}
            >
              Todas las categorias
            </button>
            {categorias.map((cat) => (
              <button
                key={cat.id}
                type="button"
                onClick={() => {
                  setCategoria(cat.codigo);
                  setPage(1);
                }}
                className={cn(
                  "min-h-10 rounded-[var(--radius-control)] border px-3 py-1.5 text-xs font-semibold transition-colors cursor-pointer",
                  categoria === cat.codigo
                    ? "border-[var(--brand-crimson)] bg-[var(--brand-crimson)] text-white"
                    : "border-[var(--border-subtle)] bg-[var(--bg-muted)] text-[var(--text-primary)] hover:bg-[var(--bg-subtle)]"
                )}
              >
                {cat.nombre}
              </button>
            ))}
          </div>

          {/* Filtros secundarios colapsables */}
          {mostrarFiltrosAvanzados ? (
            <div className="grid grid-cols-1 gap-3 border-t border-[var(--border-subtle)] pt-3 sm:grid-cols-3">
              <div className="space-y-1">
                <label
                  htmlFor="filtro-atributo-portal"
                  className="block text-xs font-semibold text-[var(--text-secondary)]"
                >
                  Capacidad / Diametro / Medida
                </label>
                <Input
                  id="filtro-atributo-portal"
                  placeholder='Ej. 18V, 1/2", 220V...'
                  value={atributoPrimario}
                  onChange={(e) => {
                    setAtributoPrimario(e.target.value);
                    setPage(1);
                  }}
                />
              </div>

              <div className="space-y-1">
                <label
                  htmlFor="filtro-marca-portal"
                  className="block text-xs font-semibold text-[var(--text-secondary)]"
                >
                  Marca
                </label>
                <Input
                  id="filtro-marca-portal"
                  placeholder="Ej. BOSCH, MAKITA, DEWALT..."
                  value={marca}
                  onChange={(e) => {
                    setMarca(e.target.value);
                    setPage(1);
                  }}
                />
              </div>

              <div className="flex items-end">
                <Button
                  type="button"
                  variant="ghost"
                  size="md"
                  onClick={limpiarFiltros}
                  disabled={!hayFiltrosActivos}
                  className="w-full sm:w-auto"
                >
                  Limpiar filtros
                </Button>
              </div>
            </div>
          ) : null}

          <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[var(--text-secondary)]">
            <span>
              {isFetching && !isLoading
                ? "Actualizando catalogo..."
                : `${totalResultados} ${totalResultados === 1 ? "producto encontrado" : "productos encontrados"}`}
            </span>
            {hayFiltrosActivos ? (
              <button
                type="button"
                onClick={limpiarFiltros}
                className="font-semibold text-[var(--brand-steel)] hover:underline cursor-pointer"
              >
                Restablecer busqueda
              </button>
            ) : null}
          </div>
        </CardContent>
      </Card>

      {/* Estados de carga, error, vacio y listado */}
      {isLoading ? (
        <SkeletonTable
          rows={6}
          columns={5}
          label="Cargando catalogo y tarifas asignadas..."
        />
      ) : error ? (
        <ErrorState
          title="No se pudo cargar el catalogo"
          message={
            error instanceof Error
              ? error.message
              : "Ocurrio un problema al consultar el catalogo."
          }
          onRetry={() => refetch()}
        />
      ) : productos.length === 0 ? (
        <EmptyState
          title="Sin productos para los filtros actuales"
          description="No encontramos maquinaria, herramientas o accesorios con esa especificacion o marca. Pruebe limpiando los filtros."
          actionLabel={hayFiltrosActivos ? "Mostrar todo el catalogo" : undefined}
          onAction={hayFiltrosActivos ? limpiarFiltros : undefined}
        />
      ) : vistaDesktop === "tabla" ? (
        <ResponsiveDataGrid
          data={productos}
          columns={columnasTabla}
          getRowId={(r) => r.id}
          caption="Catalogo de productos del portal cliente"
          renderMobileCard={(p) => {
            const est = obtenerEstadoDisponibilidad(p.disponibilidad);
            const qty = obtenerCantidadDraft(p.id);
            const enCarrito = mapEnCarrito.get(p.id) ?? 0;

            return (
              <div className="space-y-3">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="font-tabular text-xs font-semibold text-[var(--text-secondary)]">
                      {p.codigo} | {p.marca}
                    </p>
                    <h2 className="text-sm font-bold text-[var(--text-primary)]">
                      {p.descripcion}
                    </h2>
                  </div>
                  <Badge variant={est.variante}>{est.etiqueta}</Badge>
                </div>

                <div className="flex items-baseline justify-between rounded-md bg-[var(--bg-muted)] px-3 py-2 font-tabular">
                  <span className="text-base font-bold text-[var(--brand-crimson)]">
                    US$ {p.precio_usd_con_igv.toFixed(2)}
                  </span>
                  <span className="text-xs font-semibold text-[var(--text-secondary)]">
                    S/ {p.precio_pen_con_igv.toFixed(2)}
                  </span>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => {
                      setVideoActivoIdx(0);
                      setProductoModal(p);
                    }}
                  >
                    Ficha / Foto
                  </Button>
                  <div className="ml-auto flex items-center gap-2">
                    <div className="flex items-center rounded-[var(--radius-control)] border border-[var(--border-control)]">
                      <button
                        type="button"
                        aria-label={`Disminuir cantidad de ${p.descripcion}`}
                        onClick={() =>
                          cambiarCantidadDraft(
                            p.id,
                            qty - 1,
                            p.disponibilidad?.stock_disponible_total ?? 0
                          )
                        }
                        className="inline-flex h-11 w-10 items-center justify-center cursor-pointer"
                      >
                        <Minus className="h-4 w-4" aria-hidden="true" />
                      </button>
                      <span className="w-8 text-center font-tabular text-sm font-bold">
                        {qty}
                      </span>
                      <button
                        type="button"
                        aria-label={`Aumentar cantidad de ${p.descripcion}`}
                        onClick={() =>
                          cambiarCantidadDraft(
                            p.id,
                            qty + 1,
                            p.disponibilidad?.stock_disponible_total ?? 0
                          )
                        }
                        className="inline-flex h-11 w-10 items-center justify-center cursor-pointer"
                      >
                        <Plus className="h-4 w-4" aria-hidden="true" />
                      </button>
                    </div>
                    <Button
                      type="button"
                      variant="brand"
                      size="sm"
                      disabled={!est.puedeComprar || clienteInfo.bloqueado_venta}
                      onClick={() => manejarAgregarCarrito(p)}
                    >
                      {enCarrito > 0 ? `En carrito (${enCarrito})` : "Agregar"}
                    </Button>
                  </div>
                </div>
              </div>
            );
          }}
        />
      ) : (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {productos.map((prod) => {
            const estado = obtenerEstadoDisponibilidad(prod.disponibilidad);
            const qty = obtenerCantidadDraft(prod.id);
            const enCarrito = mapEnCarrito.get(prod.id) ?? 0;
            const sedesConStock = (
              prod.disponibilidad?.sedes_disponibilidad ?? []
            ).filter((s) => s.disponibilidad !== "POR_CONFIRMAR");
            const fotoRota = Boolean(fotosConError[prod.id]);

            return (
              <Card
                key={prod.id}
                className="flex flex-col justify-between overflow-hidden"
              >
                <div>
                  {/* Cabecera visual: foto real o marcador limpio */}
                  <button
                    type="button"
                    onClick={() => {
                      setVideoActivoIdx(0);
                      setProductoModal(prod);
                    }}
                    className="group relative flex h-44 w-full items-center justify-center overflow-hidden border-b border-[var(--border-subtle)] bg-[var(--bg-muted)] cursor-pointer"
                  >
                    {prod.url_foto && !fotoRota ? (
                      <img
                        src={prod.url_foto}
                        alt={prod.descripcion}
                        loading="lazy"
                        onError={() =>
                          setFotosConError((prev) => ({
                            ...prev,
                            [prod.id]: true,
                          }))
                        }
                        className="h-full w-full object-contain p-2 transition-transform duration-200 group-hover:scale-[1.03]"
                      />
                    ) : (
                      <div className="flex flex-col items-center gap-1.5 text-xs text-[var(--text-secondary)]">
                        <ImageOff className="h-7 w-7 opacity-60" aria-hidden="true" />
                        <span>Sin fotografia cargada</span>
                      </div>
                    )}

                    <span className="absolute left-2.5 top-2.5">
                      <Badge variant={estado.variante}>{estado.etiqueta}</Badge>
                    </span>
                    {prod.urls_video.length > 0 ? (
                      <span className="absolute bottom-2.5 right-2.5 inline-flex items-center gap-1 rounded-md bg-slate-900/85 px-2 py-1 text-[11px] font-semibold text-white">
                        <PlayCircle className="h-3.5 w-3.5" aria-hidden="true" />
                        Video
                      </span>
                    ) : null}
                  </button>

                  <div className="space-y-3 p-4">
                    <div className="space-y-1">
                      <div className="flex items-center justify-between gap-2 text-xs text-[var(--text-secondary)]">
                        <span className="font-tabular font-semibold">
                          COD. {prod.codigo}
                        </span>
                        <span className="font-semibold text-[var(--brand-steel)]">
                          {prod.marca}
                        </span>
                      </div>
                      <h2 className="line-clamp-2 text-sm font-bold leading-snug text-[var(--text-primary)]">
                        {prod.descripcion}
                      </h2>
                      <div className="flex flex-wrap gap-1.5 pt-0.5 text-[11px] text-[var(--text-secondary)]">
                        {prod.atributo_primario ? (
                          <span className="rounded bg-[var(--bg-muted)] px-1.5 py-0.5 font-medium">
                            {prod.atributo_primario}
                          </span>
                        ) : null}
                        {prod.aplicacion ? (
                          <span className="rounded bg-[var(--bg-muted)] px-1.5 py-0.5 font-medium">
                            {prod.aplicacion}
                          </span>
                        ) : null}
                        {prod.peso_kg > 0 ? (
                          <span className="rounded bg-[var(--bg-muted)] px-1.5 py-0.5 font-tabular">
                            {prod.peso_kg.toFixed(2)} kg
                          </span>
                        ) : null}
                      </div>
                    </div>

                    {/* Precio exclusivo bimoneda (IGV incluido) */}
                    <div className="rounded-[var(--radius-control)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 py-2">
                      <div className="flex items-baseline justify-between gap-2 font-tabular">
                        <span
                          className={cn(
                            "font-bold",
                            monedaPrincipal === "USD"
                              ? "text-lg text-[var(--brand-crimson)]"
                              : "text-sm text-[var(--text-secondary)]"
                          )}
                        >
                          US$ {prod.precio_usd_con_igv.toFixed(2)}
                        </span>
                        <span
                          className={cn(
                            "font-bold",
                            monedaPrincipal === "PEN"
                              ? "text-lg text-[var(--brand-crimson)]"
                              : "text-sm text-[var(--text-primary)]"
                          )}
                        >
                          S/ {prod.precio_pen_con_igv.toFixed(2)}
                        </span>
                      </div>
                      <p className="mt-0.5 text-[11px] text-[var(--text-secondary)]">
                        Precio exclusivo cliente (IGV incluido)
                      </p>
                    </div>

                    {/* Disponibilidad por sedes visibles */}
                    <div className="space-y-1">
                      <p className="flex items-center gap-1 text-[11px] font-semibold text-[var(--text-secondary)]">
                        <MapPin className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                        <span>Sedes con stock:</span>
                      </p>
                      {sedesConStock.length > 0 ? (
                        <div className="flex flex-wrap gap-1">
                          {sedesConStock.slice(0, 4).map((sede) => (
                            <span
                              key={sede.almacen_id}
                              className={cn(
                                "rounded border px-1.5 py-0.5 text-[11px] font-medium",
                                sede.disponibilidad === "DISPONIBLE"
                                  ? "border-[var(--status-success-border)] bg-[var(--status-success-bg)] text-[var(--status-success-fg)]"
                                  : "border-[var(--status-warning-border)] bg-[var(--status-warning-bg)] text-[var(--status-warning-fg)]"
                              )}
                            >
                              {sede.nombre}
                            </span>
                          ))}
                          {sedesConStock.length > 4 ? (
                            <span className="text-[11px] text-[var(--text-secondary)]">
                              +{sedesConStock.length - 4} mas
                            </span>
                          ) : null}
                        </div>
                      ) : (
                        <p className="text-xs text-[var(--text-secondary)]">
                          Sin disponibilidad inmediata en sedes habilitadas.
                        </p>
                      )}
                    </div>
                  </div>
                </div>

                {/* Acciones inferiores de la tarjeta */}
                <div className="space-y-2 border-t border-[var(--border-subtle)] bg-[var(--bg-muted)]/40 p-3">
                  <div className="flex items-center justify-between gap-2">
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => {
                        setVideoActivoIdx(0);
                        setProductoModal(prod);
                      }}
                      className="flex-1"
                    >
                      <FileText className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Ficha y multimedia</span>
                    </Button>

                    {prod.url_ficha_tecnica ? (
                      <a
                        href={prod.url_ficha_tecnica}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex min-h-11 md:min-h-9 items-center gap-1 rounded-[var(--radius-control)] border border-[var(--border-control)] bg-[var(--bg-surface)] px-2.5 text-xs font-semibold text-[var(--brand-steel)] hover:bg-[var(--bg-muted)]"
                      >
                        <span>PDF</span>
                        <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                      </a>
                    ) : null}
                  </div>

                  <div className="flex items-center gap-2">
                    <div className="flex items-center rounded-[var(--radius-control)] border border-[var(--border-control)] bg-[var(--bg-surface)]">
                      <button
                        type="button"
                        aria-label={`Disminuir cantidad de ${prod.descripcion}`}
                        onClick={() =>
                          cambiarCantidadDraft(
                            prod.id,
                            qty - 1,
                            prod.disponibilidad?.stock_disponible_total ?? 0
                          )
                        }
                        className="inline-flex h-11 w-10 items-center justify-center text-[var(--text-primary)] hover:bg-[var(--bg-muted)] cursor-pointer"
                      >
                        <Minus className="h-4 w-4" aria-hidden="true" />
                      </button>
                      <input
                        type="number"
                        min={1}
                        aria-label={`Cantidad para ${prod.descripcion}`}
                        value={qty}
                        onChange={(e) =>
                          cambiarCantidadDraft(
                            prod.id,
                            Number(e.target.value) || 1,
                            prod.disponibilidad?.stock_disponible_total ?? 0
                          )
                        }
                        className="h-11 w-12 bg-transparent text-center font-tabular text-sm font-bold text-[var(--text-primary)] focus:outline-none"
                      />
                      <button
                        type="button"
                        aria-label={`Aumentar cantidad de ${prod.descripcion}`}
                        onClick={() =>
                          cambiarCantidadDraft(
                            prod.id,
                            qty + 1,
                            prod.disponibilidad?.stock_disponible_total ?? 0
                          )
                        }
                        className="inline-flex h-11 w-10 items-center justify-center text-[var(--text-primary)] hover:bg-[var(--bg-muted)] cursor-pointer"
                      >
                        <Plus className="h-4 w-4" aria-hidden="true" />
                      </button>
                    </div>

                    <Button
                      type="button"
                      variant={ultimoAgregadoId === prod.id ? "primary" : "brand"}
                      size="md"
                      disabled={
                        !estado.puedeComprar || clienteInfo.bloqueado_venta
                      }
                      onClick={() => manejarAgregarCarrito(prod)}
                      className="flex-1"
                    >
                      {ultimoAgregadoId === prod.id ? (
                        <>
                          <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                          <span>Agregado</span>
                        </>
                      ) : (
                        <>
                          <ShoppingCart className="h-4 w-4" aria-hidden="true" />
                          <span>Agregar al Carrito</span>
                        </>
                      )}
                    </Button>
                  </div>

                  {enCarrito > 0 ? (
                    <p className="text-center text-xs font-semibold text-[var(--brand-steel)]">
                      {enCarrito}{" "}
                      {enCarrito === 1 ? "unidad" : "unidades"} en su carrito
                    </p>
                  ) : null}
                </div>
              </Card>
            );
          })}
        </div>
      )}

      {/* Paginacion */}
      {totalPaginas > 1 ? (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-[var(--radius-surface)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-4 py-3 text-sm">
          <span className="text-xs text-[var(--text-secondary)]">
            Pagina <strong className="font-tabular">{page}</strong> de{" "}
            <strong className="font-tabular">{totalPaginas}</strong>
          </span>
          <div className="flex items-center gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={page <= 1}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
            >
              Anterior
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={page >= totalPaginas}
              onClick={() => setPage((p) => Math.min(totalPaginas, p + 1))}
            >
              Siguiente
            </Button>
          </div>
        </div>
      ) : null}

      {/* Modal / Bottom Sheet: Foto real, Ficha tecnica y Video tecnico */}
      <Dialog
        open={Boolean(productoModal)}
        onClose={() => setProductoModal(null)}
        title={productoModal?.descripcion ?? "Detalle del producto"}
        description={
          productoModal
            ? `Codigo ${productoModal.codigo} | Marca ${productoModal.marca}${productoModal.modelo ? ` | Modelo ${productoModal.modelo}` : ""}`
            : undefined
        }
        className="md:max-w-3xl"
        footer={
          productoModal ? (
            <div className="flex w-full flex-wrap items-center justify-between gap-2">
              <div className="font-tabular text-sm font-bold text-[var(--brand-crimson)]">
                US$ {productoModal.precio_usd_con_igv.toFixed(2)}{" "}
                <span className="text-xs font-medium text-[var(--text-secondary)]">
                  (S/ {productoModal.precio_pen_con_igv.toFixed(2)})
                </span>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => setProductoModal(null)}
                >
                  Cerrar
                </Button>
                <Button
                  type="button"
                  variant="brand"
                  size="sm"
                  disabled={
                    !obtenerEstadoDisponibilidad(productoModal.disponibilidad)
                      .puedeComprar || clienteInfo.bloqueado_venta
                  }
                  onClick={() => {
                    manejarAgregarCarrito(productoModal);
                    setProductoModal(null);
                  }}
                >
                  <ShoppingCart className="h-4 w-4" aria-hidden="true" />
                  <span>Agregar al Carrito</span>
                </Button>
              </div>
            </div>
          ) : null
        }
      >
        {productoModal ? (
          <div className="space-y-5">
            {/* Foto real + Resumen de sedes */}
            <div className="grid gap-4 md:grid-cols-2">
              <div className="flex h-56 items-center justify-center overflow-hidden rounded-[var(--radius-control)] border border-[var(--border-subtle)] bg-[var(--bg-muted)]">
                {productoModal.url_foto && !fotosConError[productoModal.id] ? (
                  <img
                    src={productoModal.url_foto}
                    alt={productoModal.descripcion}
                    className="h-full w-full object-contain p-2"
                    onError={() =>
                      setFotosConError((prev) => ({
                        ...prev,
                        [productoModal.id]: true,
                      }))
                    }
                  />
                ) : (
                  <div className="flex flex-col items-center gap-1.5 text-xs text-[var(--text-secondary)]">
                    <ImageOff className="h-8 w-8 opacity-60" aria-hidden="true" />
                    <span>Sin foto disponible</span>
                  </div>
                )}
              </div>

              <div className="space-y-3">
                <div className="flex flex-wrap items-center gap-2">
                  <Badge
                    variant={
                      obtenerEstadoDisponibilidad(productoModal.disponibilidad)
                        .variante
                    }
                  >
                    {
                      obtenerEstadoDisponibilidad(productoModal.disponibilidad)
                        .etiqueta
                    }
                  </Badge>
                  <Badge variant="neutral">
                    {productoModal.categoria_nombre}
                  </Badge>
                </div>

                <div className="space-y-1.5 text-xs">
                  <p className="font-semibold text-[var(--text-primary)]">
                    Disponibilidad en sedes habilitadas:
                  </p>
                  <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
                    {(
                      productoModal.disponibilidad?.sedes_disponibilidad ?? []
                    ).map((sede) => {
                      const esDisp = sede.disponibilidad === "DISPONIBLE";
                      const esLim = sede.disponibilidad === "ULTIMAS_UNIDADES";
                      return (
                        <div
                          key={sede.almacen_id}
                          className="flex items-center justify-between rounded border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-2.5 py-1.5"
                        >
                          <span className="font-medium text-[var(--text-primary)]">
                            {sede.nombre}
                          </span>
                          <span
                            className={cn(
                              "font-semibold",
                              esDisp
                                ? "text-[var(--status-success-fg)]"
                                : esLim
                                  ? "text-[var(--status-warning-fg)]"
                                  : "text-[var(--text-secondary)]"
                            )}
                          >
                            {esDisp
                              ? "Disponible"
                              : esLim
                                ? "Stock limitado"
                                : "Agotado"}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                </div>

                {productoModal.url_ficha_tecnica ? (
                  <a
                    href={productoModal.url_ficha_tecnica}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex min-h-11 items-center gap-2 rounded-[var(--radius-control)] border border-[var(--border-control)] bg-[var(--bg-surface)] px-3 py-2 text-xs font-semibold text-[var(--brand-steel)] hover:bg-[var(--bg-muted)]"
                  >
                    <FileText className="h-4 w-4" aria-hidden="true" />
                    <span>Abrir Ficha Tecnica Completa</span>
                    <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                  </a>
                ) : null}
              </div>
            </div>

            {/* Especificaciones tecnicas */}
            <div className="space-y-2">
              <h3 className="text-sm font-bold text-[var(--text-primary)]">
                Especificaciones Tecnicas
              </h3>
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                <div className="rounded border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-2.5 text-xs">
                  <p className="text-[var(--text-secondary)]">Especificacion / Linea</p>
                  <p className="font-semibold text-[var(--text-primary)]">
                    {[
                      productoModal.atributo_primario,
                      productoModal.atributo_secundario,
                      productoModal.atributo_terciario,
                    ]
                      .filter(Boolean)
                      .join(" / ") || "-"}
                  </p>
                </div>
                <div className="rounded border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-2.5 text-xs">
                  <p className="text-[var(--text-secondary)]">Aplicacion</p>
                  <p className="font-semibold text-[var(--text-primary)]">
                    {productoModal.aplicacion ?? "-"}
                  </p>
                </div>
                <div className="rounded border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-2.5 text-xs">
                  <p className="text-[var(--text-secondary)]">Peso Unitario</p>
                  <p className="font-tabular font-semibold text-[var(--text-primary)]">
                    {productoModal.peso_kg.toFixed(2)} kg
                  </p>
                </div>
                {Object.entries(productoModal.especificaciones ?? {}).map(
                  ([clave, valor]) => (
                    <div
                      key={clave}
                      className="rounded border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-2.5 text-xs"
                    >
                      <p className="text-[var(--text-secondary)]">
                        {formatearClaveSpec(clave)}
                      </p>
                      <p className="font-semibold text-[var(--text-primary)]">
                        {formatearValorSpec(valor)}
                      </p>
                    </div>
                  )
                )}
              </div>
            </div>

            {/* Video tecnico embebido */}
            {productoModal.urls_video.length > 0 ? (
              <div className="space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="text-sm font-bold text-[var(--text-primary)]">
                    Video Tecnico y Comercial
                  </h3>
                  {productoModal.urls_video.length > 1 ? (
                    <div className="flex flex-wrap gap-1.5">
                      {productoModal.urls_video.map((_, idx) => (
                        <button
                          key={idx}
                          type="button"
                          onClick={() => setVideoActivoIdx(idx)}
                          className={cn(
                            "rounded border px-2.5 py-1 text-xs font-semibold cursor-pointer",
                            videoActivoIdx === idx
                              ? "border-[var(--brand-crimson)] bg-[var(--brand-crimson)] text-white"
                              : "border-[var(--border-subtle)] bg-[var(--bg-muted)] text-[var(--text-primary)]"
                          )}
                        >
                          Video {idx + 1}
                        </button>
                      ))}
                    </div>
                  ) : null}
                </div>

                {(() => {
                  const urlActiva =
                    productoModal.urls_video[videoActivoIdx] ??
                    productoModal.urls_video[0];
                  const embedUrl = urlActiva
                    ? obtenerEmbedYoutube(urlActiva)
                    : null;

                  if (embedUrl) {
                    return (
                      <div className="space-y-2">
                        <div className="aspect-video w-full overflow-hidden rounded-[var(--radius-control)] border border-[var(--border-subtle)] bg-black">
                          <iframe
                            src={embedUrl}
                            title={`Video tecnico de ${productoModal.descripcion}`}
                            className="h-full w-full"
                            allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
                            allowFullScreen
                          />
                        </div>
                        <a
                          href={urlActiva}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1.5 text-xs font-semibold text-[var(--brand-steel)] hover:underline"
                        >
                          <span>Abrir video en YouTube</span>
                          <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                        </a>
                      </div>
                    );
                  }

                  return (
                    <a
                      href={urlActiva}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex min-h-11 items-center gap-2 rounded-[var(--radius-control)] border border-[var(--border-control)] bg-[var(--bg-surface)] px-3 py-2 text-xs font-semibold text-[var(--brand-steel)] hover:bg-[var(--bg-muted)]"
                    >
                      <PlayCircle className="h-4 w-4" aria-hidden="true" />
                      <span>Ver video externo</span>
                      <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                    </a>
                  );
                })()}
              </div>
            ) : null}
          </div>
        ) : null}
      </Dialog>
    </div>
  );
}
