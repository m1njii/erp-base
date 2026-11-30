"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import type { ColumnDef } from "@tanstack/react-table";
import {
  AlertTriangle,
  BookmarkCheck,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  Download,
  Edit3,
  FilePlus2,
  FileText,
  FileX2,
  MapPin,
  PackageSearch,
  Printer,
  RotateCcw,
  Search,
  Trash2,
  XCircle,
} from "lucide-react";
import { obtenerContextoOperativo } from "@/features/caja-tc/actions";
import {
  limpiarBandejaPorEstadoAction,
  listarBandejaVentasAction,
  obtenerPedidoDetalleAction,
  type CorrelativoSerieDTO,
  type PedidoBandejaItemDTO,
  type PedidoDetalleDTO,
  type ResumenEstadoVentas,
} from "@/features/ventas-pedidos/actions";
import { queryKeys } from "@/lib/query-keys";
import type { ContextoOperativoDTO } from "@/server/security/redact";
import { ResponsiveDataGrid } from "@/components/data-display/ResponsiveDataGrid";
import { Badge, type BadgeVariant } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Dialog } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { cn } from "@/components/ui/cn";

export interface BandejaVentasData {
  pedidos: PedidoBandejaItemDTO[];
  cursorSiguiente: string | null;
  correlativosTienda: CorrelativoSerieDTO[];
  resumenEstado: ResumenEstadoVentas;
  almacenFiltroId: string | null;
}

const TARJETAS_CORRELATIVOS = [
  { tipo: "FACTURA", label: "Factura" },
  { tipo: "BOLETA", label: "Boleta" },
  { tipo: "GUIA_ELECTRONICA", label: "Guia Electronica" },
  { tipo: "GUIA_FISICA", label: "Guia Fisica" },
] as const;

const OPCIONES_ESTADO = [
  { value: "TODOS", label: "Todos" },
  { value: "PENDIENTE_APROBACION", label: "Pendientes" },
  { value: "SEPARADO", label: "Separados" },
  { value: "APROBADO", label: "Aprobados" },
  { value: "FACTURADO", label: "Facturados" },
  { value: "BORRADOR", label: "Borradores" },
  { value: "PROFORMA", label: "Proformas" },
  { value: "ANULADO", label: "Anulados" },
] as const;

function formatearFechaLima(iso: string): string {
  const fecha = new Date(iso);
  if (Number.isNaN(fecha.getTime())) return iso;
  return new Intl.DateTimeFormat("es-PE", {
    timeZone: "America/Lima",
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(fecha);
}

function obtenerConfigEstado(estado: string): {
  label: string;
  variant: BadgeVariant;
  esAprobadoOListo: boolean;
  esPendienteORechazado: boolean;
} {
  switch (estado) {
    case "APROBADO":
      return {
        label: "Aprobado",
        variant: "success",
        esAprobadoOListo: true,
        esPendienteORechazado: false,
      };
    case "FACTURADO":
    case "ENTREGADO":
      return {
        label: estado === "FACTURADO" ? "Facturado" : "Entregado",
        variant: "success",
        esAprobadoOListo: true,
        esPendienteORechazado: false,
      };
    case "EN_DESPACHO":
    case "DESPACHADO_PARCIAL":
      return {
        label:
          estado === "EN_DESPACHO" ? "En despacho" : "Despacho parcial",
        variant: "steel",
        esAprobadoOListo: true,
        esPendienteORechazado: false,
      };
    case "SEPARADO":
      return {
        label: "Separado",
        variant: "warning",
        esAprobadoOListo: false,
        esPendienteORechazado: false,
      };
    case "PENDIENTE_APROBACION":
      return {
        label: "Pendiente",
        variant: "danger",
        esAprobadoOListo: false,
        esPendienteORechazado: true,
      };
    case "RECHAZADO":
    case "ANULADO":
      return {
        label: estado === "RECHAZADO" ? "Rechazado" : "Anulado",
        variant: "danger",
        esAprobadoOListo: false,
        esPendienteORechazado: true,
      };
    case "PROFORMA":
      return {
        label: "Proforma",
        variant: "steel",
        esAprobadoOListo: false,
        esPendienteORechazado: false,
      };
    case "LIBERADO":
      return {
        label: "Liberado",
        variant: "neutral",
        esAprobadoOListo: false,
        esPendienteORechazado: false,
      };
    default:
      return {
        label: "Borrador",
        variant: "neutral",
        esAprobadoOListo: false,
        esPendienteORechazado: true,
      };
  }
}

export function BandejaVentasClient({
  contextoInicial,
  bandejaInicial,
  errorInicial,
}: {
  contextoInicial: ContextoOperativoDTO;
  bandejaInicial: BandejaVentasData;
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

  const habilitarBorradores =
    contexto.configuracionOperativa.habilitar_borradores_ventas;

  const opcionesEstadoVisibles = useMemo(
    () =>
      habilitarBorradores
        ? OPCIONES_ESTADO
        : OPCIONES_ESTADO.filter((opt) => opt.value !== "BORRADOR"),
    [habilitarBorradores]
  );

  const [almacenId, setAlmacenId] = useState<string>(
    bandejaInicial.almacenFiltroId ?? contexto.almacenActivo?.id ?? ""
  );
  const [estado, setEstado] = useState<string>("TODOS");
  const estadoEfectivo =
    !habilitarBorradores && estado === "BORRADOR" ? "TODOS" : estado;
  const [tipo, setTipo] = useState<"" | "PROFORMA" | "SEPARACION" | "PEDIDO">(
    ""
  );
  const [textoBusqueda, setTextoBusqueda] = useState("");
  const [busquedaDebounced, setBusquedaDebounced] = useState("");
  const [fechaDesde, setFechaDesde] = useState("");
  const [fechaHasta, setFechaHasta] = useState("");
  const [cursorPila, setCursorPila] = useState<(string | null)[]>([null]);

  const queryClient = useQueryClient();

  // Modal de Ver Zonas / Detalle
  const [pedidoZonasId, setPedidoZonasId] = useState<string | null>(null);

  // Modal Limpiar Bandeja por Estado (solo ADMIN)
  const [modalLimpiarAbierto, setModalLimpiarAbierto] = useState(false);
  const [estadosALimpiar, setEstadosALimpiar] = useState<string[]>([]);
  const [limpiandoBandeja, setLimpiandoBandeja] = useState(false);
  const [errorLimpiar, setErrorLimpiar] = useState<string | null>(null);
  const [mensajeLimpiar, setMensajeLimpiar] = useState<string | null>(null);

  const esAdmin = contexto.perfil.rol === "ADMIN";

  const ESTADOS_LIMPIABLES = [
    { value: "BORRADOR", label: "Borradores" },
    { value: "PROFORMA", label: "Proformas" },
    { value: "PENDIENTE_APROBACION", label: "Pendientes de Aprobacion" },
    { value: "SEPARADO", label: "Separados" },
    { value: "APROBADO", label: "Aprobados" },
    { value: "FACTURADO", label: "Facturados" },
    { value: "ANULADO", label: "Anulados" },
    { value: "RECHAZADO", label: "Rechazados" },
  ] as const;

  const toggleEstadoLimpiar = (val: string) => {
    setEstadosALimpiar((prev) =>
      prev.includes(val) ? prev.filter((e) => e !== val) : [...prev, val]
    );
  };

  const ejecutarLimpiezaBandeja = async () => {
    if (estadosALimpiar.length === 0) {
      setErrorLimpiar("Selecciona al menos un estado para limpiar.");
      return;
    }
    setErrorLimpiar(null);
    setLimpiandoBandeja(true);
    try {
      const res = await limpiarBandejaPorEstadoAction({
        estados: estadosALimpiar as Array<
          | "BORRADOR"
          | "PROFORMA"
          | "PENDIENTE_APROBACION"
          | "SEPARADO"
          | "APROBADO"
          | "FACTURADO"
          | "ANULADO"
          | "RECHAZADO"
        >,
        almacenId: almacenId || null,
      });
      if (!res.ok) {
        setErrorLimpiar(res.error.mensajeUsuario);
        return;
      }
      setModalLimpiarAbierto(false);
      setEstadosALimpiar([]);
      setMensajeLimpiar(
        `Bandeja limpiada: ${res.datos.limpiados} registro(s) archivado(s) fuera de la vista operativa.`
      );
      setCursorPila([null]);
      await queryClient.invalidateQueries({ queryKey: queryKeys.bandejaVentas() });
    } finally {
      setLimpiandoBandeja(false);
    }
  };

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setBusquedaDebounced(textoBusqueda.trim());
      setCursorPila([null]);
    }, 260);
    return () => window.clearTimeout(timer);
  }, [textoBusqueda]);

  const cursorActual = cursorPila[cursorPila.length - 1] ?? null;

  const esConsultaInicial =
    almacenId === (bandejaInicial.almacenFiltroId ?? "") &&
    estadoEfectivo === "TODOS" &&
    tipo === "" &&
    busquedaDebounced === "" &&
    fechaDesde === "" &&
    fechaHasta === "" &&
    cursorActual === null &&
    !errorInicial;

  const filtrosQuery = useMemo(
    () => ({
      almacenId: almacenId || null,
      estado: estadoEfectivo,
      tipo: tipo || undefined,
      q: busquedaDebounced || undefined,
      fechaDesde: fechaDesde || undefined,
      fechaHasta: fechaHasta || undefined,
      cursor: cursorActual,
      limit: 30,
    }),
    [
      almacenId,
      estadoEfectivo,
      tipo,
      busquedaDebounced,
      fechaDesde,
      fechaHasta,
      cursorActual,
    ]
  );

  const {
    data: bandeja,
    isLoading,
    isFetching,
    error,
    refetch,
  } = useQuery({
    queryKey: queryKeys.bandejaVentas(filtrosQuery),
    queryFn: async () => {
      const res = await listarBandejaVentasAction(filtrosQuery);
      if (!res.ok) {
        throw new Error(res.error.mensajeUsuario);
      }
      return res.datos;
    },
    initialData: esConsultaInicial ? bandejaInicial : undefined,
    placeholderData: (prev) => prev,
  });

  const detalleZonasQuery = useQuery<PedidoDetalleDTO>({
    queryKey: queryKeys.pedido(pedidoZonasId ?? "none"),
    queryFn: async () => {
      if (!pedidoZonasId) throw new Error("Pedido no seleccionado");
      const res = await obtenerPedidoDetalleAction(pedidoZonasId);
      if (!res.ok) throw new Error(res.error.mensajeUsuario);
      return res.datos;
    },
    enabled: Boolean(pedidoZonasId),
  });

  const puedeCrearPedidos =
    contexto.perfil.rol === "ADMIN" ||
    contexto.perfil.rol === "VENDEDOR" ||
    contexto.perfil.rol === "CAJA_CREDITOS";

  const puedeAnular =
    contexto.perfil.rol === "ADMIN" ||
    contexto.perfil.rol === "CAJA_CREDITOS";

  const correlativosPorTipo = useMemo(() => {
    const mapa = new Map<string, CorrelativoSerieDTO>();
    for (const c of bandeja?.correlativosTienda ?? []) {
      if (!mapa.has(c.tipo_documento)) {
        mapa.set(c.tipo_documento, c);
      }
    }
    return mapa;
  }, [bandeja?.correlativosTienda]);

  const limpiarFiltros = () => {
    setEstado("TODOS");
    setTipo("");
    setTextoBusqueda("");
    setBusquedaDebounced("");
    setFechaDesde("");
    setFechaHasta("");
    setAlmacenId(contexto.almacenActivo?.id ?? "");
    setCursorPila([null]);
  };

  const avanzarPagina = () => {
    if (!bandeja?.cursorSiguiente) return;
    setCursorPila((prev) => [...prev, bandeja.cursorSiguiente]);
  };

  const retrocederPagina = () => {
    setCursorPila((prev) => (prev.length > 1 ? prev.slice(0, -1) : prev));
  };

  const columnas = useMemo<ColumnDef<PedidoBandejaItemDTO, unknown>[]>(
    () => [
      {
        id: "documento",
        header: "Documento / Zonas",
        cell: ({ row }) => {
          const { pedido } = row.original;
          const tipoPdf =
            pedido.tipo === "PROFORMA" ? "proforma" : "pedido";
          return (
            <div className="flex items-center gap-1.5">
              <Button
                variant="outline"
                size="sm"
                onClick={() => setPedidoZonasId(pedido.id)}
                className="min-h-9 px-2.5 text-xs"
              >
                <MapPin className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Ver Zonas</span>
              </Button>
              <a
                href={`/api/documentos/${tipoPdf}/${pedido.id}/pdf?formato=a4`}
                target="_blank"
                rel="noopener noreferrer"
                title="Vista previa A4"
                className="inline-flex h-9 w-9 items-center justify-center rounded-[var(--radius-control)] border border-[var(--border-control)] bg-[var(--bg-surface)] text-[var(--text-primary)] hover:bg-[var(--bg-muted)]"
                aria-label={`Vista previa del pedido ${pedido.numero_pedido}`}
              >
                <Printer className="h-4 w-4" aria-hidden="true" />
              </a>
              <a
                href={`/api/documentos/${tipoPdf}/${pedido.id}/pdf?formato=a4&download=1`}
                download={`pedido-${pedido.numero_pedido}.pdf`}
                title="Descargar PDF"
                className="inline-flex h-9 w-9 items-center justify-center rounded-[var(--radius-control)] border border-[var(--border-control)] bg-[var(--bg-surface)] text-[var(--brand-primary)] hover:bg-[var(--bg-muted)]"
                aria-label={`Descargar PDF del pedido ${pedido.numero_pedido}`}
              >
                <Download className="h-4 w-4" aria-hidden="true" />
              </a>
            </div>
          );
        },
      },
      {
        id: "estado",
        header: "Estado",
        accessorFn: (row) => row.pedido.estado,
        cell: ({ row }) => {
          const cfg = obtenerConfigEstado(row.original.pedido.estado);
          return (
            <Badge variant={cfg.variant}>
              {cfg.esAprobadoOListo ? (
                <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
              ) : cfg.esPendienteORechazado ? (
                <XCircle className="h-3.5 w-3.5" aria-hidden="true" />
              ) : (
                <Clock className="h-3.5 w-3.5" aria-hidden="true" />
              )}
              <span>{cfg.label}</span>
            </Badge>
          );
        },
      },
      {
        id: "numero_pedido",
        header: "N° Pedido",
        accessorFn: (row) => row.pedido.numero_pedido,
        cell: ({ row }) => {
          const { pedido } = row.original;
          return (
            <div>
              <Link
                href={`/ventas/pedidos/${pedido.id}`}
                className="font-tabular font-bold text-[var(--brand-steel)] hover:underline"
              >
                #{pedido.numero_pedido}
              </Link>
              <div className="text-[11px] font-semibold uppercase tracking-wide text-[var(--text-secondary)]">
                {pedido.tipo}
                {pedido.origen_canal === "PORTAL_CLIENTE" ? " · PORTAL" : ""}
              </div>
            </div>
          );
        },
      },
      {
        id: "vendedor",
        header: "Vendedor",
        accessorFn: (row) => row.vendedorNombre ?? "Portal / Sistema",
        cell: ({ row }) => (
          <span className="text-xs font-medium text-[var(--text-primary)]">
            {row.original.vendedorNombre ?? "Portal Cliente"}
          </span>
        ),
      },
      {
        id: "fecha",
        header: "Fecha",
        accessorFn: (row) => row.pedido.fecha_emision,
        cell: ({ row }) => (
          <span className="font-tabular text-xs text-[var(--text-secondary)] whitespace-nowrap">
            {formatearFechaLima(row.original.pedido.fecha_emision)}
          </span>
        ),
      },
      {
        id: "cliente",
        header: "Nombre / Referencia",
        accessorFn: (row) => row.cliente?.razon_social ?? "",
        cell: ({ row }) => {
          const { cliente, pedido } = row.original;
          return (
            <div className="min-w-[200px]">
              <div className="flex flex-wrap items-center gap-1.5">
                {pedido.tipo === "SEPARACION" ? (
                  <Badge variant="warning" className="px-1.5 py-0 text-[10px]">
                    SEPARACION
                  </Badge>
                ) : null}
                <span className="font-semibold text-[var(--text-primary)]">
                  {cliente?.razon_social ?? "Cliente sin nombre"}
                </span>
              </div>
              <div className="mt-0.5 flex flex-wrap items-center gap-2 text-xs text-[var(--text-secondary)]">
                <span className="font-tabular">
                  {cliente?.tipo_documento} {cliente?.numero_documento}
                </span>
                {cliente?.es_moroso ? (
                  <span className="inline-flex items-center gap-1 font-semibold text-[var(--status-danger-fg)]">
                    <AlertTriangle className="h-3 w-3" aria-hidden="true" />
                    Moroso
                  </span>
                ) : null}
              </div>
            </div>
          );
        },
      },
      {
        id: "monto",
        header: "Monto US$ / S/",
        accessorFn: (row) => row.pedido.total_usd,
        cell: ({ row }) => {
          const { pedido } = row.original;
          return (
            <div className="text-right font-tabular whitespace-nowrap">
              <div className="font-bold text-[var(--text-primary)]">
                US$ {pedido.total_usd.toFixed(2)}
              </div>
              <div className="text-xs text-[var(--text-secondary)]">
                S/ {pedido.total_pen.toFixed(2)}
              </div>
            </div>
          );
        },
      },
      {
        id: "condicion",
        header: "Tipo Venta",
        accessorFn: (row) => row.pedido.condicion_venta,
        cell: ({ row }) => {
          const { pedido } = row.original;
          return (
            <Badge
              variant={
                pedido.condicion_venta === "CREDITO" ? "steel" : "neutral"
              }
            >
              {pedido.condicion_venta}
              {pedido.condicion_venta === "CREDITO" && pedido.dias_vencimiento > 0
                ? ` ${pedido.dias_vencimiento}d`
                : ""}
            </Badge>
          );
        },
      },
      {
        id: "tienda",
        header: "Tienda",
        accessorFn: (row) => row.almacen?.nombre ?? "",
        cell: ({ row }) => {
          const alm = row.original.almacen;
          return (
            <span className="text-xs font-semibold text-[var(--text-primary)] whitespace-nowrap">
              {alm ? `${alm.codigo_tienda}:${alm.nombre}` : "-"}
            </span>
          );
        },
      },
      {
        id: "acciones",
        header: "Acciones",
        cell: ({ row }) => {
          const { pedido } = row.original;
          const esPreAprobacion = [
            "BORRADOR",
            "PROFORMA",
            "SEPARADO",
            "PENDIENTE_APROBACION",
            "RECHAZADO",
          ].includes(pedido.estado);
          return (
            <Link
              href={`/ventas/pedidos/${pedido.id}`}
              className="inline-flex min-h-9 items-center gap-1.5 rounded-[var(--radius-control)] bg-[var(--brand-steel)] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[var(--brand-steel-hover)]"
            >
              <Edit3 className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{puedeCrearPedidos && esPreAprobacion ? "Editar" : "Ver"}</span>
            </Link>
          );
        },
      },
    ],
    [puedeCrearPedidos]
  );

  const resumen = bandeja?.resumenEstado ?? bandejaInicial.resumenEstado;

  return (
    <div className="space-y-5">
      {/* Encabezado y Botones Primarios */}
      <section className="flex flex-col gap-3 rounded-[var(--radius-surface)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4 shadow-xs lg:flex-row lg:items-center lg:justify-between">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wider text-[var(--brand-crimson)]">
            Proceso de Ventas
          </p>
          <h1 className="text-xl font-bold tracking-tight text-[var(--text-primary)] sm:text-2xl">
            Bandeja Comercial y Facturacion
          </h1>
          <p className="text-xs sm:text-sm text-[var(--text-secondary)]">
            Control de correlativos por sede, pedidos, separaciones, aprobaciones y emision de comprobantes.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {puedeCrearPedidos ? (
            <>
              <Link
                href="/ventas/pedidos/nuevo"
                className="inline-flex min-h-11 items-center justify-center gap-2 rounded-[var(--radius-control)] bg-[var(--brand-crimson)] px-4 text-sm font-semibold text-white shadow-xs hover:bg-[var(--brand-crimson-hover)]"
              >
                <FilePlus2 className="h-4 w-4" aria-hidden="true" />
                <span>Generar Nuevo Pedido</span>
              </Link>
              <Link
                href="/ventas/pedidos/nuevo?modo=separacion"
                className="inline-flex min-h-11 items-center justify-center gap-2 rounded-[var(--radius-control)] bg-[var(--brand-steel)] px-4 text-sm font-semibold text-white shadow-xs hover:bg-[var(--brand-steel-hover)]"
              >
                <BookmarkCheck className="h-4 w-4" aria-hidden="true" />
                <span>Generar Separacion</span>
              </Link>
            </>
          ) : null}

          <Link
            href="/ventas/stock-global"
            className="inline-flex min-h-11 items-center justify-center gap-2 rounded-[var(--radius-control)] border border-[var(--border-control)] bg-[var(--bg-surface)] px-3.5 text-sm font-semibold text-[var(--text-primary)] hover:bg-[var(--bg-muted)]"
          >
            <PackageSearch className="h-4 w-4" aria-hidden="true" />
            <span>Stock Global</span>
          </Link>

          {puedeAnular ? (
            <Link
              href="/ventas/anular"
              className="inline-flex min-h-11 items-center justify-center gap-2 rounded-[var(--radius-control)] border border-[var(--status-danger-border)] bg-[var(--status-danger-bg)] px-3.5 text-sm font-semibold text-[var(--status-danger-fg)] hover:opacity-90"
            >
              <FileX2 className="h-4 w-4" aria-hidden="true" />
              <span>Anular Venta</span>
            </Link>
          ) : null}

          {esAdmin ? (
            <Button
              type="button"
              variant="outline"
              onClick={() => {
                setErrorLimpiar(null);
                setEstadosALimpiar([]);
                setModalLimpiarAbierto(true);
              }}
              className="min-h-11"
            >
              <Trash2 className="h-4 w-4 text-[var(--brand-crimson)]" aria-hidden="true" />
              <span>Limpiar Bandeja</span>
            </Button>
          ) : null}
        </div>
      </section>

      {mensajeLimpiar ? (
        <div
          role="status"
          className="rounded-[var(--radius-control)] border border-[var(--status-success-border)] bg-[var(--status-success-bg)] px-4 py-2.5 text-sm font-medium text-[var(--status-success-fg)]"
        >
          {mensajeLimpiar}
        </div>
      ) : null}

      {/* 4 Tarjetas Superiores de Ultimos Correlativos */}
      <section
        aria-label="Ultimos correlativos por sede"
        className="grid grid-cols-2 gap-3 lg:grid-cols-4"
      >
        {TARJETAS_CORRELATIVOS.map((item) => {
          const serie = correlativosPorTipo.get(item.tipo);
          return (
            <Card key={item.tipo} className="border-[var(--border-subtle)]">
              <CardContent className="p-3.5 sm:p-4">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] font-bold uppercase tracking-wider text-[var(--text-secondary)]">
                    {item.label}
                  </span>
                  <FileText
                    className="h-4 w-4 text-[var(--brand-crimson)]"
                    aria-hidden="true"
                  />
                </div>
                {serie ? (
                  <>
                    <p className="mt-1.5 font-tabular text-lg font-bold text-[var(--text-primary)] sm:text-xl">
                      {serie.serie}-{serie.ultimo_correlativo}
                    </p>
                    <p className="mt-0.5 text-xs text-[var(--text-secondary)]">
                      Siguiente:{" "}
                      <span className="font-tabular font-semibold text-[var(--brand-steel)]">
                        {serie.serie}-{serie.siguiente_correlativo}
                      </span>
                    </p>
                  </>
                ) : (
                  <p className="mt-2 text-xs font-medium text-[var(--text-secondary)]">
                    Sin serie configurada
                  </p>
                )}
              </CardContent>
            </Card>
          );
        })}
      </section>

      {/* Resumen Rapido por Estado + Barra de Filtros */}
      <Card>
        <CardContent className="space-y-4 p-4">
          {/* Chips de estado */}
          <div className="flex flex-wrap items-center gap-1.5">
            {opcionesEstadoVisibles.map((opt) => {
              const count =
                opt.value in resumen
                  ? resumen[opt.value as keyof ResumenEstadoVentas]
                  : null;
              const activo = estadoEfectivo === opt.value;
              return (
                <button
                  key={opt.value}
                  type="button"
                  onClick={() => {
                    setEstado(opt.value);
                    setCursorPila([null]);
                  }}
                  className={cn(
                    "inline-flex min-h-9 items-center gap-1.5 rounded-md border px-3 py-1 text-xs font-semibold transition-colors cursor-pointer",
                    activo
                      ? "border-[var(--brand-crimson)] bg-[var(--brand-crimson)] text-white"
                      : "border-[var(--border-subtle)] bg-[var(--bg-muted)] text-[var(--text-primary)] hover:bg-[var(--bg-subtle)]"
                  )}
                >
                  <span>{opt.label}</span>
                  {count !== null ? (
                    <span
                      className={cn(
                        "font-tabular rounded px-1.5 py-0.2 text-[11px]",
                        activo
                          ? "bg-white/20 text-white"
                          : "bg-[var(--bg-surface)] text-[var(--text-secondary)]"
                      )}
                    >
                      {count}
                    </span>
                  ) : null}
                </button>
              );
            })}
          </div>

          {/* Controles de Busqueda y Filtros */}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-6">
            <div className="relative sm:col-span-2">
              <Search
                className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--text-secondary)]"
                aria-hidden="true"
              />
              <Input
                type="search"
                value={textoBusqueda}
                onChange={(e) => setTextoBusqueda(e.target.value)}
                placeholder="Buscar N° pedido, RUC/DNI o cliente..."
                aria-label="Buscar por numero de pedido, RUC o cliente"
                className="pl-9"
              />
            </div>

            <div>
              <Select
                value={almacenId}
                onChange={(e) => {
                  setAlmacenId(e.target.value);
                  setCursorPila([null]);
                }}
                aria-label="Filtrar por tienda"
              >
                {contexto.perfil.rol === "ADMIN" ? (
                  <option value="">Todas las tiendas</option>
                ) : null}
                {contexto.almacenesAutorizados.map((alm) => (
                  <option key={alm.id} value={alm.id}>
                    {alm.codigo_tienda}:{alm.nombre}
                  </option>
                ))}
              </Select>
            </div>

            <div>
              <Select
                value={tipo}
                onChange={(e) => {
                  setTipo(
                    e.target.value as
                      | ""
                      | "PROFORMA"
                      | "SEPARACION"
                      | "PEDIDO"
                  );
                  setCursorPila([null]);
                }}
                aria-label="Filtrar por tipo de documento"
              >
                <option value="">Todos los tipos</option>
                <option value="PEDIDO">Pedido</option>
                <option value="SEPARACION">Separacion</option>
                <option value="PROFORMA">Proforma</option>
              </Select>
            </div>

            <div>
              <Input
                type="date"
                value={fechaDesde}
                onChange={(e) => {
                  setFechaDesde(e.target.value);
                  setCursorPila([null]);
                }}
                aria-label="Fecha desde"
              />
            </div>

            <div className="flex items-center gap-2">
              <Input
                type="date"
                value={fechaHasta}
                onChange={(e) => {
                  setFechaHasta(e.target.value);
                  setCursorPila([null]);
                }}
                aria-label="Fecha hasta"
              />
              <Button
                variant="outline"
                size="md"
                onClick={limpiarFiltros}
                title="Limpiar filtros"
                aria-label="Limpiar filtros"
                className="shrink-0 px-3"
              >
                <RotateCcw className="h-4 w-4" aria-hidden="true" />
              </Button>
            </div>
          </div>
        </CardContent>
      </Card>

      {/* Tabla ResponsiveDataGrid */}
      <ResponsiveDataGrid
        data={bandeja?.pedidos ?? []}
        columns={columnas}
        getRowId={(row) => row.pedido.id}
        isLoading={isLoading && !bandeja}
        loadingLabel="Cargando bandeja de ventas..."
        error={
          error || errorInicial
            ? {
                title: "Error al cargar la bandeja de ventas",
                message:
                  error instanceof Error
                    ? error.message
                    : errorInicial ?? "Error desconocido",
                onRetry: () => {
                  void refetch();
                },
              }
            : null
        }
        empty={{
          title: "Sin pedidos registrados para este filtro",
          description:
            "Ajusta los filtros de busqueda o genera un nuevo pedido / separacion.",
        }}
        rowClassName={(row) => {
          const st = row.pedido.estado;
          if (st === "APROBADO") {
            return "bg-[var(--status-success-bg)]/55";
          }
          if (st === "PENDIENTE_APROBACION" || st === "RECHAZADO") {
            return "bg-[var(--status-danger-bg)]/35";
          }
          return undefined;
        }}
        renderMobileCard={(row) => {
          const { pedido, cliente, almacen, vendedorNombre } = row;
          const cfg = obtenerConfigEstado(pedido.estado);
          const tipoPdf = pedido.tipo === "PROFORMA" ? "proforma" : "pedido";

          return (
            <div className="space-y-3">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <div className="flex items-center gap-2">
                    <Link
                      href={`/ventas/pedidos/${pedido.id}`}
                      className="font-tabular text-base font-bold text-[var(--brand-steel)] underline"
                    >
                      #{pedido.numero_pedido}
                    </Link>
                    <Badge variant="neutral" className="text-[10px]">
                      {pedido.tipo}
                    </Badge>
                  </div>
                  <p className="mt-0.5 font-tabular text-xs text-[var(--text-secondary)]">
                    {formatearFechaLima(pedido.fecha_emision)}
                  </p>
                </div>
                <Badge variant={cfg.variant}>
                  {cfg.esAprobadoOListo ? (
                    <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                  ) : cfg.esPendienteORechazado ? (
                    <XCircle className="h-3.5 w-3.5" aria-hidden="true" />
                  ) : (
                    <Clock className="h-3.5 w-3.5" aria-hidden="true" />
                  )}
                  <span>{cfg.label}</span>
                </Badge>
              </div>

              <div>
                <p className="text-sm font-bold text-[var(--text-primary)]">
                  {cliente?.razon_social ?? "Cliente sin nombre"}
                </p>
                <p className="text-xs text-[var(--text-secondary)]">
                  {cliente?.tipo_documento} {cliente?.numero_documento} ·{" "}
                  {almacen ? `${almacen.codigo_tienda}:${almacen.nombre}` : "-"}
                </p>
                <p className="mt-0.5 text-xs text-[var(--text-secondary)]">
                  Vendedor: {vendedorNombre ?? "Portal Cliente"}
                </p>
              </div>

              <div className="flex items-center justify-between border-t border-[var(--border-subtle)] pt-2.5">
                <div className="font-tabular">
                  <span className="text-base font-bold text-[var(--text-primary)]">
                    US$ {pedido.total_usd.toFixed(2)}
                  </span>
                  <span className="ml-2 text-xs text-[var(--text-secondary)]">
                    S/ {pedido.total_pen.toFixed(2)}
                  </span>
                </div>
                <Badge
                  variant={
                    pedido.condicion_venta === "CREDITO" ? "steel" : "neutral"
                  }
                >
                  {pedido.condicion_venta}
                </Badge>
              </div>

              <div className="grid grid-cols-3 gap-2 pt-1">
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => setPedidoZonasId(pedido.id)}
                  className="w-full text-xs"
                >
                  <MapPin className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Zonas</span>
                </Button>
                <a
                  href={`/api/documentos/${tipoPdf}/${pedido.id}/pdf?formato=a4&download=1`}
                  download={`pedido-${pedido.numero_pedido}.pdf`}
                  className="inline-flex min-h-11 items-center justify-center gap-1 rounded-[var(--radius-control)] border border-[var(--border-control)] bg-[var(--bg-surface)] px-2 text-xs font-semibold text-[var(--brand-primary)]"
                >
                  <Download className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>PDF</span>
                </a>
                <Link
                  href={`/ventas/pedidos/${pedido.id}`}
                  className="inline-flex min-h-11 items-center justify-center gap-1 rounded-[var(--radius-control)] bg-[var(--brand-steel)] px-2 text-xs font-semibold text-white"
                >
                  <Edit3 className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Abrir</span>
                </Link>
              </div>
            </div>
          );
        }}
      />

      {/* Paginacion Cursor */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-[var(--radius-surface)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-4 py-3">
        <p className="text-xs text-[var(--text-secondary)]">
          Pagina <strong className="font-tabular">{cursorPila.length}</strong> ·{" "}
          {isFetching ? "Actualizando..." : `${bandeja?.pedidos.length ?? 0} registros en vista`}
        </p>

        <div className="flex items-center gap-2">
          <Button
            variant="outline"
            size="sm"
            onClick={retrocederPagina}
            disabled={cursorPila.length <= 1 || isFetching}
          >
            <ChevronLeft className="h-4 w-4" aria-hidden="true" />
            <span>Anterior</span>
          </Button>
          <Button
            variant="outline"
            size="sm"
            onClick={avanzarPagina}
            disabled={!bandeja?.cursorSiguiente || isFetching}
          >
            <span>Siguiente</span>
            <ChevronRight className="h-4 w-4" aria-hidden="true" />
          </Button>
        </div>
      </div>

      {/* Modal Ver Zonas y Detalle Rapido */}
      <Dialog
        open={Boolean(pedidoZonasId)}
        onClose={() => setPedidoZonasId(null)}
        title={
          detalleZonasQuery.data
            ? `Zonas y Detalle — Pedido #${detalleZonasQuery.data.pedido.numero_pedido}`
            : "Detalle de Zonas del Pedido"
        }
        description={
          detalleZonasQuery.data?.cliente
            ? `${detalleZonasQuery.data.cliente.razon_social} (${detalleZonasQuery.data.cliente.numero_documento})`
            : undefined
        }
        className="md:max-w-2xl"
        footer={
          detalleZonasQuery.data ? (
            <>
              <a
                href={`/api/documentos/${
                  detalleZonasQuery.data.pedido.tipo === "PROFORMA"
                    ? "proforma"
                    : "pedido"
                }/${detalleZonasQuery.data.pedido.id}/pdf?formato=a4&download=1`}
                download={`pedido-${detalleZonasQuery.data.pedido.numero_pedido}.pdf`}
                className="inline-flex min-h-10 items-center gap-1.5 rounded-[var(--radius-control)] border border-[var(--border-control)] bg-[var(--bg-surface)] px-3 text-xs font-semibold text-[var(--brand-primary)] hover:bg-[var(--bg-muted)]"
              >
                <Download className="h-4 w-4" aria-hidden="true" />
                <span>Descargar PDF</span>
              </a>
              <a
                href={`/api/documentos/${
                  detalleZonasQuery.data.pedido.tipo === "PROFORMA"
                    ? "proforma"
                    : "pedido"
                }/${detalleZonasQuery.data.pedido.id}/pdf?formato=a4`}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex min-h-10 items-center gap-1.5 rounded-[var(--radius-control)] border border-[var(--border-control)] bg-[var(--bg-surface)] px-3 text-xs font-semibold text-[var(--text-primary)] hover:bg-[var(--bg-muted)]"
              >
                <Printer className="h-4 w-4" aria-hidden="true" />
                <span>Imprimir A4</span>
              </a>
              <Link
                href={`/ventas/pedidos/${detalleZonasQuery.data.pedido.id}`}
                className="inline-flex min-h-10 items-center gap-1.5 rounded-[var(--radius-control)] bg-[var(--brand-steel)] px-4 text-xs font-semibold text-white hover:bg-[var(--brand-steel-hover)]"
              >
                <Edit3 className="h-4 w-4" aria-hidden="true" />
                <span>Abrir en Editor</span>
              </Link>
            </>
          ) : null
        }
      >
        {detalleZonasQuery.isLoading ? (
          <p className="py-6 text-center text-sm text-[var(--text-secondary)]">
            Cargando asignacion de zonas...
          </p>
        ) : detalleZonasQuery.error ? (
          <p className="rounded-md border border-[var(--status-danger-border)] bg-[var(--status-danger-bg)] p-3 text-sm text-[var(--status-danger-fg)]">
            {detalleZonasQuery.error instanceof Error
              ? detalleZonasQuery.error.message
              : "No se pudo cargar el detalle."}
          </p>
        ) : detalleZonasQuery.data ? (
          <div className="space-y-4">
            <div className="grid grid-cols-1 gap-2 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-muted)] p-3 text-xs sm:grid-cols-2">
              <div>
                <span className="text-[var(--text-secondary)]">Sede: </span>
                <strong className="text-[var(--text-primary)]">
                  {detalleZonasQuery.data.almacen
                    ? `${detalleZonasQuery.data.almacen.codigo_tienda}:${detalleZonasQuery.data.almacen.nombre}`
                    : "-"}
                </strong>
              </div>
              <div>
                <span className="text-[var(--text-secondary)]">Total: </span>
                <strong className="font-tabular text-[var(--text-primary)]">
                  US$ {detalleZonasQuery.data.pedido.total_usd.toFixed(2)} / S/{" "}
                  {detalleZonasQuery.data.pedido.total_pen.toFixed(2)}
                </strong>
              </div>
              <div className="sm:col-span-2">
                <span className="text-[var(--text-secondary)]">Entrega: </span>
                <span className="text-[var(--text-primary)]">
                  {detalleZonasQuery.data.pedido.punto_entrega_direccion ??
                    detalleZonasQuery.data.cliente?.direccion_fiscal ??
                    "Sin direccion"}
                </span>
              </div>
            </div>

            <div className="space-y-2.5">
              {detalleZonasQuery.data.items.map(({ item, producto, zonasAsignadas }) => (
                <div
                  key={item.id}
                  className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-3"
                >
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div>
                      <p className="font-tabular text-xs font-bold text-[var(--brand-crimson)]">
                        {producto?.codigo ?? item.producto_id}
                      </p>
                      <p className="text-sm font-semibold text-[var(--text-primary)]">
                        {producto?.descripcion ?? "Producto"}
                      </p>
                    </div>
                    <div className="text-right font-tabular">
                      <span className="text-sm font-bold text-[var(--text-primary)]">
                        Cant: {item.cantidad}
                      </span>
                      <p className="text-xs text-[var(--text-secondary)]">
                        US$ {item.total_linea_usd.toFixed(2)}
                      </p>
                    </div>
                  </div>

                  <div className="mt-2 flex flex-wrap items-center gap-1.5">
                    <span className="text-xs font-semibold text-[var(--text-secondary)]">
                      Zonas asignadas:
                    </span>
                    {zonasAsignadas.length > 0 ? (
                      zonasAsignadas.map((z) => (
                        <Badge key={z.id} variant="steel" className="font-tabular">
                          {z.codigo_zona}: {z.cantidad_asignada} unid.
                        </Badge>
                      ))
                    ) : (
                      <Badge variant="warning">
                        Sin zonas asignadas (auto-asignacion al aprobar)
                      </Badge>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </div>
        ) : null}
      </Dialog>

      {/* Modal Limpiar Bandeja por Estado (solo ADMIN) */}
      <Dialog
        open={modalLimpiarAbierto}
        onClose={() => {
          if (!limpiandoBandeja) setModalLimpiarAbierto(false);
        }}
        title="Limpiar Bandeja por Estado"
        description="Selecciona los estados que deseas retirar de la bandeja para liberar espacio. La trazabilidad en Kardex y Reportes se mantiene intacta."
        className="md:max-w-lg"
        footer={
          <>
            <Button
              type="button"
              variant="outline"
              disabled={limpiandoBandeja}
              onClick={() => setModalLimpiarAbierto(false)}
            >
              Cancelar
            </Button>
            <Button
              type="button"
              variant="brand"
              loading={limpiandoBandeja}
              disabled={limpiandoBandeja || estadosALimpiar.length === 0}
              onClick={ejecutarLimpiezaBandeja}
            >
              <Trash2 className="h-4 w-4" aria-hidden="true" />
              <span>Limpiar Seleccionados ({estadosALimpiar.length})</span>
            </Button>
          </>
        }
      >
        <div className="space-y-3">
          {errorLimpiar ? (
            <div
              role="alert"
              className="rounded-[var(--radius-control)] border border-[var(--status-danger-border)] bg-[var(--status-danger-bg)] px-3 py-2 text-xs font-medium text-[var(--status-danger-fg)]"
            >
              {errorLimpiar}
            </div>
          ) : null}

          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            {ESTADOS_LIMPIABLES.map((est) => {
              const checked = estadosALimpiar.includes(est.value);
              const count =
                est.value in resumen
                  ? resumen[est.value as keyof ResumenEstadoVentas]
                  : null;
              return (
                <label
                  key={est.value}
                  className={cn(
                    "flex min-h-11 cursor-pointer items-center justify-between gap-2 rounded-[var(--radius-control)] border px-3 py-2 text-xs font-semibold transition-colors",
                    checked
                      ? "border-[var(--brand-crimson)] bg-[var(--brand-crimson-soft)]/50 text-[var(--text-primary)]"
                      : "border-[var(--border-subtle)] bg-[var(--bg-surface)] hover:bg-[var(--bg-muted)]"
                  )}
                >
                  <span className="flex items-center gap-2">
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() => toggleEstadoLimpiar(est.value)}
                      className="h-4 w-4 accent-[var(--brand-crimson)]"
                    />
                    <span>{est.label}</span>
                  </span>
                  {count !== null ? (
                    <Badge variant="neutral" className="font-tabular">
                      {count}
                    </Badge>
                  ) : null}
                </label>
              );
            })}
          </div>
        </div>
      </Dialog>
    </div>
  );
}
