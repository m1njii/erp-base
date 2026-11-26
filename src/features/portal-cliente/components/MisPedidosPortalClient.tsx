"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import type { ColumnDef } from "@tanstack/react-table";
import {
  ClipboardList,
  ExternalLink,
  Eye,
  FileDown,
  FileText,
  MapPin,
  Plus,
  RefreshCw,
  Search,
  Truck,
  X,
} from "lucide-react";
import {
  listarMisPedidosPortalAction,
  type PedidoPortalDetalleItemDTO,
} from "@/features/portal-cliente/actions";
import type {
  ComprobanteDTO,
  GuiaRemisionDTO,
  PedidoClientePortalDTO,
} from "@/server/security/redact";
import { queryKeys } from "@/lib/query-keys";
import { ResponsiveDataGrid } from "@/components/data-display/ResponsiveDataGrid";
import { Badge, type BadgeVariant } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Dialog } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";

export interface PedidoPortalRegistro {
  pedido: PedidoClientePortalDTO;
  almacenNombre: string | null;
  items: PedidoPortalDetalleItemDTO[];
  comprobantes: ComprobanteDTO[];
  guias: GuiaRemisionDTO[];
}

type FiltroEstadoTab =
  | "TODOS"
  | "PROFORMAS"
  | "PENDIENTES"
  | "EN_PROCESO"
  | "FACTURADOS";

function formatearFecha(iso: string | null): string {
  if (!iso) return "-";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso.slice(0, 10);
  return new Intl.DateTimeFormat("es-PE", {
    timeZone: "America/Lima",
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  }).format(d);
}

function obtenerBadgeTipo(tipo: PedidoClientePortalDTO["tipo"]): {
  label: string;
  variant: BadgeVariant;
} {
  if (tipo === "PROFORMA") return { label: "Proforma", variant: "steel" };
  if (tipo === "SEPARACION") return { label: "Separacion", variant: "warning" };
  return { label: "Pedido", variant: "brand" };
}

function obtenerBadgeEstado(estado: string): {
  label: string;
  variant: BadgeVariant;
} {
  const norm = estado.toUpperCase();
  if (norm === "PROFORMA" || norm === "BORRADOR") {
    return { label: "Proforma emitida", variant: "steel" };
  }
  if (norm === "PENDIENTE_APROBACION" || norm === "PENDIENTE") {
    return { label: "Pendiente de aprobacion", variant: "warning" };
  }
  if (norm === "APROBADO" || norm === "SEPARADO") {
    return { label: "Aprobado", variant: "success" };
  }
  if (norm === "EN_DESPACHO" || norm === "DESPACHO_PARCIAL") {
    return { label: "En despacho", variant: "steel" };
  }
  if (norm === "FACTURADO" || norm === "ENTREGADO" || norm === "COMPLETADO") {
    return { label: norm === "ENTREGADO" ? "Entregado" : "Facturado", variant: "success" };
  }
  if (norm === "ANULADO" || norm === "RECHAZADO" || norm === "LIBERADO") {
    return {
      label:
        norm === "RECHAZADO"
          ? "Rechazado"
          : norm === "LIBERADO"
            ? "Liberado"
            : "Anulado",
      variant: "danger",
    };
  }
  return { label: estado.replace(/_/g, " "), variant: "neutral" };
}

function obtenerUrlPdfPedido(pedido: PedidoClientePortalDTO): string {
  const tipoRuta = pedido.tipo === "PROFORMA" ? "proforma" : "pedido";
  return `/api/documentos/${tipoRuta}/${pedido.id}/pdf?formato=a4`;
}

function obtenerUrlPdfComprobante(comp: ComprobanteDTO): string | null {
  if (
    comp.tipo === "FACTURA" ||
    comp.tipo === "BOLETA" ||
    comp.tipo === "NOTA_CREDITO"
  ) {
    return `/api/documentos/${comp.tipo.toLowerCase()}/${comp.id}/pdf?formato=a4`;
  }
  return comp.url_pdf ?? null;
}

export function MisPedidosPortalClient({
  inicial,
}: {
  inicial: PedidoPortalRegistro[];
}) {
  const [tab, setTab] = useState<FiltroEstadoTab>("TODOS");
  const [busqueda, setBusqueda] = useState("");
  const [detalleModal, setDetalleModal] =
    useState<PedidoPortalRegistro | null>(null);

  const { data, isLoading, isFetching, error, refetch } = useQuery({
    queryKey: queryKeys.portalMisPedidos,
    queryFn: async () => {
      const res = await listarMisPedidosPortalAction();
      if (!res.ok) {
        throw new Error(res.error.mensajeUsuario);
      }
      return res.datos;
    },
    initialData: inicial,
    staleTime: 20_000,
  });

  const registros = data ?? [];

  const conteos = useMemo(() => {
    let proformas = 0;
    let pendientes = 0;
    let enProceso = 0;
    let facturados = 0;

    for (const r of registros) {
      const est = r.pedido.estado.toUpperCase();
      if (r.pedido.tipo === "PROFORMA" || est === "PROFORMA") {
        proformas += 1;
      } else if (est === "PENDIENTE_APROBACION" || est === "PENDIENTE") {
        pendientes += 1;
      } else if (
        est === "APROBADO" ||
        est === "SEPARADO" ||
        est === "EN_DESPACHO" ||
        est === "DESPACHO_PARCIAL"
      ) {
        enProceso += 1;
      } else if (
        est === "FACTURADO" ||
        est === "ENTREGADO" ||
        est === "COMPLETADO"
      ) {
        facturados += 1;
      }
    }

    return {
      todos: registros.length,
      proformas,
      pendientes,
      enProceso,
      facturados,
    };
  }, [registros]);

  const filtrados = useMemo(() => {
    const q = busqueda.trim().toLowerCase();

    return registros.filter((reg) => {
      const est = reg.pedido.estado.toUpperCase();

      if (tab === "PROFORMAS") {
        if (reg.pedido.tipo !== "PROFORMA" && est !== "PROFORMA") return false;
      } else if (tab === "PENDIENTES") {
        if (est !== "PENDIENTE_APROBACION" && est !== "PENDIENTE") return false;
      } else if (tab === "EN_PROCESO") {
        if (
          est !== "APROBADO" &&
          est !== "SEPARADO" &&
          est !== "EN_DESPACHO" &&
          est !== "DESPACHO_PARCIAL"
        ) {
          return false;
        }
      } else if (tab === "FACTURADOS") {
        if (est !== "FACTURADO" && est !== "ENTREGADO" && est !== "COMPLETADO") {
          return false;
        }
      }

      if (!q) return true;

      const matchNumero = String(reg.pedido.numero_pedido).includes(q);
      const matchOc = (reg.pedido.orden_compra_cliente ?? "")
        .toLowerCase()
        .includes(q);
      const matchItem = reg.items.some(
        (it) =>
          it.codigo.toLowerCase().includes(q) ||
          it.descripcion.toLowerCase().includes(q)
      );
      const matchComp = reg.comprobantes.some((c) =>
        c.numero_formateado.toLowerCase().includes(q)
      );

      return matchNumero || matchOc || matchItem || matchComp;
    });
  }, [registros, tab, busqueda]);

  const columnas = useMemo<ColumnDef<PedidoPortalRegistro, unknown>[]>(
    () => [
      {
        id: "numero_pedido",
        accessorFn: (row) => row.pedido.numero_pedido,
        header: "N° / Tipo",
        cell: ({ row }) => {
          const p = row.original.pedido;
          const badgeTipo = obtenerBadgeTipo(p.tipo);
          return (
            <div className="space-y-1">
              <div className="flex items-center gap-2">
                <span className="font-tabular text-sm font-bold text-[var(--text-primary)]">
                  #{p.numero_pedido}
                </span>
                <Badge variant={badgeTipo.variant}>{badgeTipo.label}</Badge>
              </div>
              <p className="font-tabular text-xs text-[var(--text-secondary)]">
                {formatearFecha(p.fecha_emision)}
              </p>
            </div>
          );
        },
      },
      {
        id: "estado",
        accessorFn: (row) => row.pedido.estado,
        header: "Estado",
        cell: ({ row }) => {
          const p = row.original.pedido;
          const est = obtenerBadgeEstado(p.estado);
          return (
            <div className="space-y-1">
              <Badge variant={est.variant}>{est.label}</Badge>
              {p.orden_compra_cliente ? (
                <p className="font-tabular text-xs text-[var(--text-secondary)]">
                  OC: {p.orden_compra_cliente}
                </p>
              ) : null}
            </div>
          );
        },
      },
      {
        id: "entrega",
        header: "Sede / Entrega",
        enableSorting: false,
        cell: ({ row }) => {
          const { pedido, almacenNombre, items } = row.original;
          return (
            <div className="max-w-[260px] space-y-0.5 text-xs">
              <p className="font-semibold text-[var(--text-primary)]">
                {almacenNombre ?? "Sede asignada"}
              </p>
              {pedido.punto_entrega_direccion ? (
                <p className="line-clamp-1 text-[var(--text-secondary)]">
                  {pedido.punto_entrega_direccion}
                </p>
              ) : null}
              <p className="font-tabular text-[var(--text-secondary)]">
                {items.length} {items.length === 1 ? "linea" : "lineas"} ·{" "}
                {pedido.peso_total_kg.toFixed(2)} kg
              </p>
            </div>
          );
        },
      },
      {
        id: "total",
        accessorFn: (row) => row.pedido.total_usd,
        header: "Importe Total",
        cell: ({ row }) => {
          const p = row.original.pedido;
          const esPen = p.moneda_facturacion === "PEN";
          return (
            <div className="font-tabular whitespace-nowrap">
              <p className="text-sm font-bold text-[var(--brand-crimson)]">
                {esPen
                  ? `S/ ${p.total_pen.toFixed(2)}`
                  : `US$ ${p.total_usd.toFixed(2)}`}
              </p>
              <p className="text-xs text-[var(--text-secondary)]">
                {esPen
                  ? `Ref. US$ ${p.total_usd.toFixed(2)}`
                  : `Ref. S/ ${p.total_pen.toFixed(2)}`}
              </p>
            </div>
          );
        },
      },
      {
        id: "documentos",
        header: "Documentos y Acciones",
        enableSorting: false,
        cell: ({ row }) => {
          const reg = row.original;
          const pdfUrl = obtenerUrlPdfPedido(reg.pedido);

          return (
            <div className="flex flex-wrap items-center gap-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setDetalleModal(reg)}
              >
                <Eye className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Detalle</span>
              </Button>

              <a
                href={pdfUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex min-h-9 items-center gap-1.5 rounded-[var(--radius-control)] border border-[var(--brand-steel)] bg-[var(--brand-steel-soft)] px-2.5 py-1 text-xs font-semibold text-[var(--brand-steel)] hover:bg-[var(--bg-subtle)]"
              >
                <FileDown className="h-3.5 w-3.5" aria-hidden="true" />
                <span>
                  {reg.pedido.tipo === "PROFORMA" ? "Proforma PDF" : "PDF"}
                </span>
              </a>

              {reg.comprobantes.slice(0, 1).map((comp) => {
                const compPdf = obtenerUrlPdfComprobante(comp);
                if (!compPdf) return null;
                return (
                  <a
                    key={comp.id}
                    href={compPdf}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex min-h-9 items-center gap-1 rounded-[var(--radius-control)] border border-[var(--status-success-border)] bg-[var(--status-success-bg)] px-2.5 py-1 text-xs font-semibold text-[var(--status-success-fg)] hover:opacity-90"
                  >
                    <FileText className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>{comp.numero_formateado}</span>
                  </a>
                );
              })}
            </div>
          );
        },
      },
    ],
    []
  );

  return (
    <div className="space-y-5">
      {/* Cabecera */}
      <section className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-xl font-bold tracking-tight text-[var(--text-primary)] sm:text-2xl">
            Mis Pedidos y Proformas
          </h1>
          <p className="text-sm text-[var(--text-secondary)]">
            Seguimiento en linea de sus solicitudes, proformas comerciales,
            comprobantes emitidos y guias de remision.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            variant="outline"
            size="md"
            onClick={() => refetch()}
            disabled={isFetching}
          >
            <RefreshCw
              className={`h-4 w-4 ${isFetching ? "animate-spin" : ""}`}
              aria-hidden="true"
            />
            <span>Actualizar</span>
          </Button>
          <Link href="/portal/catalogo">
            <Button variant="brand" size="md">
              <Plus className="h-4 w-4" aria-hidden="true" />
              <span>Nuevo Pedido</span>
            </Button>
          </Link>
        </div>
      </section>

      {/* Filtros y tabs */}
      <Card>
        <CardContent className="space-y-3 p-3.5 sm:p-4">
          <Tabs
            value={tab}
            onValueChange={(v) => setTab(v as FiltroEstadoTab)}
          >
            <TabsList ariaLabel="Filtrar pedidos por estado">
              <TabsTrigger value="TODOS">
                Todos ({conteos.todos})
              </TabsTrigger>
              <TabsTrigger value="PROFORMAS">
                Proformas ({conteos.proformas})
              </TabsTrigger>
              <TabsTrigger value="PENDIENTES">
                Pendientes ({conteos.pendientes})
              </TabsTrigger>
              <TabsTrigger value="EN_PROCESO">
                En Proceso ({conteos.enProceso})
              </TabsTrigger>
              <TabsTrigger value="FACTURADOS">
                Facturados ({conteos.facturados})
              </TabsTrigger>
            </TabsList>
          </Tabs>

          <div className="relative">
            <Search
              className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--text-secondary)]"
              aria-hidden="true"
            />
            <Input
              type="search"
              aria-label="Buscar por numero de pedido, orden de compra, comprobante o producto"
              placeholder="Buscar por N° pedido, orden de compra, factura o codigo de producto..."
              value={busqueda}
              onChange={(e) => setBusqueda(e.target.value)}
              className="pl-9 pr-10"
            />
            {busqueda ? (
              <button
                type="button"
                aria-label="Limpiar filtro de busqueda"
                onClick={() => setBusqueda("")}
                className="absolute right-1 top-1/2 flex h-9 w-9 -translate-y-1/2 items-center justify-center rounded-md text-[var(--text-secondary)] hover:bg-[var(--bg-muted)] hover:text-[var(--text-primary)] cursor-pointer"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            ) : null}
          </div>
        </CardContent>
      </Card>

      {/* Tabla / Tarjetas */}
      <ResponsiveDataGrid
        data={filtrados}
        columns={columnas}
        getRowId={(r) => r.pedido.id}
        caption="Listado de solicitudes, proformas y pedidos del cliente"
        isLoading={isLoading}
        loadingLabel="Cargando historial de pedidos y proformas..."
        error={
          error
            ? {
                title: "No se pudieron cargar sus pedidos",
                message:
                  error instanceof Error
                    ? error.message
                    : "Ocurrio un problema al consultar sus pedidos.",
                onRetry: () => refetch(),
              }
            : null
        }
        empty={{
          icon: <ClipboardList className="h-6 w-6" aria-hidden="true" />,
          title:
            registros.length === 0
              ? "Aun no tiene pedidos ni proformas registradas"
              : "Sin resultados para este filtro",
          description:
            registros.length === 0
              ? "Explore nuestro catalogo de maquinaria, herramientas y suministros industriales para armar su primera proforma o solicitud de pedido."
              : "Pruebe cambiando la pestana de estado o limpiando el buscador.",
          actionLabel:
            registros.length === 0
              ? "Ir al Catalogo"
              : "Mostrar todos",
          onAction: () => {
            if (registros.length === 0) {
              window.location.href = "/portal/catalogo";
            } else {
              setTab("TODOS");
              setBusqueda("");
            }
          },
        }}
        renderMobileCard={(reg) => {
          const { pedido, almacenNombre, items, comprobantes } = reg;
          const badgeTipo = obtenerBadgeTipo(pedido.tipo);
          const badgeEst = obtenerBadgeEstado(pedido.estado);
          const pdfUrl = obtenerUrlPdfPedido(pedido);
          const esPen = pedido.moneda_facturacion === "PEN";

          return (
            <div className="space-y-3">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="font-tabular text-base font-bold text-[var(--text-primary)]">
                      #{pedido.numero_pedido}
                    </span>
                    <Badge variant={badgeTipo.variant}>
                      {badgeTipo.label}
                    </Badge>
                  </div>
                  <p className="mt-0.5 font-tabular text-xs text-[var(--text-secondary)]">
                    {formatearFecha(pedido.fecha_emision)}
                  </p>
                </div>
                <Badge variant={badgeEst.variant}>{badgeEst.label}</Badge>
              </div>

              <div className="space-y-1 rounded-[var(--radius-control)] bg-[var(--bg-canvas)] px-3 py-2 text-xs">
                <div className="flex items-center justify-between">
                  <span className="text-[var(--text-secondary)]">
                    {almacenNombre ?? "Sede asignada"}
                  </span>
                  <span className="font-tabular font-semibold text-[var(--text-primary)]">
                    {items.length} {items.length === 1 ? "item" : "items"} ·{" "}
                    {pedido.peso_total_kg.toFixed(2)} kg
                  </span>
                </div>
                {pedido.punto_entrega_direccion ? (
                  <p className="flex items-start gap-1 text-[var(--text-secondary)]">
                    <MapPin
                      className="mt-0.5 h-3.5 w-3.5 shrink-0"
                      aria-hidden="true"
                    />
                    <span>{pedido.punto_entrega_direccion}</span>
                  </p>
                ) : null}
                {pedido.orden_compra_cliente ? (
                  <p className="font-tabular font-medium text-[var(--text-primary)]">
                    Orden de Compra: {pedido.orden_compra_cliente}
                  </p>
                ) : null}
              </div>

              <div className="flex items-baseline justify-between font-tabular">
                <span className="text-xs font-medium text-[var(--text-secondary)]">
                  Total ({pedido.condicion_venta})
                </span>
                <div className="text-right">
                  <span className="text-base font-bold text-[var(--brand-crimson)]">
                    {esPen
                      ? `S/ ${pedido.total_pen.toFixed(2)}`
                      : `US$ ${pedido.total_usd.toFixed(2)}`}
                  </span>
                  <span className="ml-2 text-xs text-[var(--text-secondary)]">
                    (
                    {esPen
                      ? `US$ ${pedido.total_usd.toFixed(2)}`
                      : `S/ ${pedido.total_pen.toFixed(2)}`}
                    )
                  </span>
                </div>
              </div>

              <div className="flex flex-wrap gap-2 pt-1">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => setDetalleModal(reg)}
                  className="flex-1"
                >
                  <Eye className="h-4 w-4" aria-hidden="true" />
                  <span>Ver Detalle</span>
                </Button>

                <a
                  href={pdfUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex min-h-11 flex-1 items-center justify-center gap-1.5 rounded-[var(--radius-control)] border border-[var(--brand-steel)] bg-[var(--brand-steel-soft)] px-3 text-sm font-semibold text-[var(--brand-steel)] hover:bg-[var(--bg-subtle)]"
                >
                  <FileDown className="h-4 w-4" aria-hidden="true" />
                  <span>
                    {pedido.tipo === "PROFORMA" ? "Proforma PDF" : "PDF A4"}
                  </span>
                </a>
              </div>

              {comprobantes.length > 0 ? (
                <div className="flex flex-wrap gap-1.5 border-t border-[var(--border-subtle)] pt-2">
                  {comprobantes.map((comp) => {
                    const compPdf = obtenerUrlPdfComprobante(comp);
                    if (!compPdf) return null;
                    return (
                      <a
                        key={comp.id}
                        href={compPdf}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex min-h-9 items-center gap-1 rounded-[var(--radius-control)] border border-[var(--status-success-border)] bg-[var(--status-success-bg)] px-2.5 py-1 text-xs font-semibold text-[var(--status-success-fg)]"
                      >
                        <FileText className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>{comp.numero_formateado}</span>
                        <ExternalLink className="h-3 w-3" aria-hidden="true" />
                      </a>
                    );
                  })}
                </div>
              ) : null}
            </div>
          );
        }}
      />

      {/* Modal de detalle del pedido / proforma */}
      <Dialog
        open={Boolean(detalleModal)}
        onClose={() => setDetalleModal(null)}
        title={
          detalleModal
            ? `${obtenerBadgeTipo(detalleModal.pedido.tipo).label} #${detalleModal.pedido.numero_pedido}`
            : "Detalle del pedido"
        }
        description={
          detalleModal
            ? `Emitido el ${formatearFecha(detalleModal.pedido.fecha_emision)} · ${detalleModal.almacenNombre ?? "Sede asignada"}`
            : undefined
        }
        className="md:max-w-3xl"
        footer={
          detalleModal ? (
            <div className="flex w-full flex-wrap items-center justify-between gap-2">
              <div className="font-tabular text-sm font-bold text-[var(--brand-crimson)]">
                Total:{" "}
                {detalleModal.pedido.moneda_facturacion === "PEN"
                  ? `S/ ${detalleModal.pedido.total_pen.toFixed(2)}`
                  : `US$ ${detalleModal.pedido.total_usd.toFixed(2)}`}
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <a
                  href={obtenerUrlPdfPedido(detalleModal.pedido)}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex min-h-11 md:min-h-9 items-center gap-1.5 rounded-[var(--radius-control)] bg-[var(--brand-steel)] px-3.5 text-sm font-semibold text-white hover:bg-[var(--brand-steel-hover)]"
                >
                  <FileDown className="h-4 w-4" aria-hidden="true" />
                  <span>
                    {detalleModal.pedido.tipo === "PROFORMA"
                      ? "Descargar Proforma PDF"
                      : "Descargar PDF"}
                  </span>
                </a>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => setDetalleModal(null)}
                >
                  Cerrar
                </Button>
              </div>
            </div>
          ) : null
        }
      >
        {detalleModal ? (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center gap-2">
              <Badge
                variant={obtenerBadgeEstado(detalleModal.pedido.estado).variant}
              >
                {obtenerBadgeEstado(detalleModal.pedido.estado).label}
              </Badge>
              <Badge variant="neutral">
                {detalleModal.pedido.condicion_venta}
              </Badge>
              <Badge variant="neutral">
                {detalleModal.pedido.moneda_facturacion}
              </Badge>
              {detalleModal.pedido.orden_compra_cliente ? (
                <Badge variant="steel">
                  OC: {detalleModal.pedido.orden_compra_cliente}
                </Badge>
              ) : null}
            </div>

            <div className="rounded-[var(--radius-control)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-3 text-xs space-y-1">
              <p>
                <span className="font-semibold text-[var(--text-primary)]">
                  Direccion de entrega:{" "}
                </span>
                <span className="text-[var(--text-secondary)]">
                  {detalleModal.pedido.punto_entrega_direccion ?? "-"}
                  {detalleModal.pedido.punto_entrega_ubigeo
                    ? ` (Ubigeo ${detalleModal.pedido.punto_entrega_ubigeo})`
                    : ""}
                </span>
              </p>
              {detalleModal.pedido.observaciones_despacho_pago ? (
                <p>
                  <span className="font-semibold text-[var(--text-primary)]">
                    Observaciones:{" "}
                  </span>
                  <span className="text-[var(--text-secondary)]">
                    {detalleModal.pedido.observaciones_despacho_pago}
                  </span>
                </p>
              ) : null}
            </div>

            {/* Lineas del pedido */}
            <div className="space-y-2">
              <h3 className="text-sm font-bold text-[var(--text-primary)]">
                Detalle de Productos ({detalleModal.items.length})
              </h3>
              <div className="divide-y divide-[var(--border-subtle)] rounded-[var(--radius-control)] border border-[var(--border-subtle)]">
                {detalleModal.items.map((it) => {
                  const esPen =
                    detalleModal.pedido.moneda_facturacion === "PEN";
                  return (
                    <div
                      key={it.id}
                      className="flex flex-col gap-1 p-3 text-xs sm:flex-row sm:items-center sm:justify-between"
                    >
                      <div className="min-w-0">
                        <p className="font-tabular font-semibold text-[var(--text-secondary)]">
                          {it.codigo} · {it.marca}
                        </p>
                        <p className="font-semibold text-[var(--text-primary)]">
                          {it.descripcion}
                        </p>
                      </div>
                      <div className="flex items-center justify-between gap-4 font-tabular sm:text-right">
                        <span className="text-[var(--text-secondary)]">
                          {it.cantidad} x{" "}
                          {esPen
                            ? `S/ ${it.pu_pen_con_igv.toFixed(2)}`
                            : `US$ ${it.pu_usd_con_igv.toFixed(2)}`}
                        </span>
                        <span className="font-bold text-[var(--text-primary)]">
                          {esPen
                            ? `S/ ${it.total_linea_pen.toFixed(2)}`
                            : `US$ ${it.total_linea_usd.toFixed(2)}`}
                        </span>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Comprobantes y Guias emitidas */}
            {detalleModal.comprobantes.length > 0 ||
            detalleModal.guias.length > 0 ? (
              <div className="space-y-2">
                <h3 className="text-sm font-bold text-[var(--text-primary)]">
                  Documentos Emitidos
                </h3>
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  {detalleModal.comprobantes.map((comp) => {
                    const compPdf = obtenerUrlPdfComprobante(comp);
                    return (
                      <div
                        key={comp.id}
                        className="flex items-center justify-between gap-2 rounded-[var(--radius-control)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-2.5 text-xs"
                      >
                        <div>
                          <p className="font-tabular font-bold text-[var(--text-primary)]">
                            {comp.tipo} {comp.numero_formateado}
                          </p>
                          <p className="text-[var(--text-secondary)]">
                            SUNAT: {comp.estado_tributario}
                          </p>
                        </div>
                        {compPdf ? (
                          <a
                            href={compPdf}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex min-h-9 items-center gap-1 rounded-[var(--radius-control)] border border-[var(--border-control)] bg-[var(--bg-surface)] px-2.5 font-semibold text-[var(--brand-steel)] hover:bg-[var(--bg-muted)]"
                          >
                            <FileDown
                              className="h-3.5 w-3.5"
                              aria-hidden="true"
                            />
                            <span>PDF A4</span>
                          </a>
                        ) : null}
                      </div>
                    );
                  })}

                  {detalleModal.guias.map((guia) => (
                    <div
                      key={guia.id}
                      className="flex items-center justify-between gap-2 rounded-[var(--radius-control)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-2.5 text-xs"
                    >
                      <div className="flex items-center gap-2">
                        <Truck
                          className="h-4 w-4 text-[var(--brand-steel)]"
                          aria-hidden="true"
                        />
                        <div>
                          <p className="font-tabular font-bold text-[var(--text-primary)]">
                            Guia {guia.serie}-{guia.correlativo}
                          </p>
                          <p className="text-[var(--text-secondary)]">
                            {guia.estado_despacho}
                          </p>
                        </div>
                      </div>
                      <a
                        href={`/api/documentos/guia/${guia.id}/pdf?formato=a4`}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex min-h-9 items-center gap-1 rounded-[var(--radius-control)] border border-[var(--border-control)] bg-[var(--bg-surface)] px-2.5 font-semibold text-[var(--brand-steel)] hover:bg-[var(--bg-muted)]"
                      >
                        <FileDown className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>PDF</span>
                      </a>
                    </div>
                  ))}
                </div>
              </div>
            ) : null}
          </div>
        ) : null}
      </Dialog>
    </div>
  );
}
