"use client";

import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import type { ColumnDef } from "@tanstack/react-table";
import {
  AlertTriangle,
  Building2,
  CheckCircle2,
  CreditCard,
  FileDown,
  FileText,
  MapPin,
  RefreshCw,
  Search,
  ShieldAlert,
  Wallet,
  X,
} from "lucide-react";
import { listarEstadoCuentaPortalAction } from "@/features/portal-cliente/actions";
import type { ComprobanteDTO } from "@/server/security/redact";
import { queryKeys } from "@/lib/query-keys";
import { ResponsiveDataGrid } from "@/components/data-display/ResponsiveDataGrid";
import { Badge, type BadgeVariant } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { cn } from "@/components/ui/cn";

export interface EstadoCuentaPortalData {
  cliente: {
    id: string;
    tipo_documento: string;
    numero_documento: string;
    razon_social: string;
    direccion_fiscal: string;
    condicion_habitual: string;
    dias_credito_autorizados: number;
    linea_credito_usd: number;
    deuda_actual_usd: number;
    credito_disponible_usd: number;
    es_moroso: boolean;
    bloqueado_venta: boolean;
  };
  comprobantes: ComprobanteDTO[];
  direcciones: Array<{
    id: string;
    etiqueta: string;
    direccion_entrega: string;
    ubigeo: string;
    es_principal: boolean;
  }>;
  agencias: Array<{
    id: string;
    ruc: string;
    razon_social: string;
    direccion_agencia: string;
  }>;
  pagos?: Array<{
    id: string;
    comprobante_id: string;
    comprobante_numero: string;
    fecha_pago: string;
    metodo_pago: string;
    moneda: string;
    monto_original: number;
    monto_usd_equivalente: number;
    numero_operacion: string | null;
    numero_letra: string | null;
    estado_letra: string | null;
  }>;
}

type FiltroComprobanteTab = "TODOS" | "PENDIENTES" | "VENCIDOS" | "CANCELADOS";

function formatearFechaCorta(fecha: string | null): string {
  if (!fecha) return "-";
  const soloFecha = fecha.slice(0, 10);
  const [anio, mes, dia] = soloFecha.split("-");
  if (!anio || !mes || !dia) return soloFecha;
  return `${dia}/${mes}/${anio}`;
}

function esComprobanteAnulado(comp: ComprobanteDTO): boolean {
  const est = comp.estado_tributario.toUpperCase();
  return est === "ANULADO" || est === "RECHAZADO";
}

function calcularDiasAtraso(
  fechaVencimiento: string,
  fechaHoyLima: string
): number {
  const venc = new Date(`${fechaVencimiento.slice(0, 10)}T00:00:00Z`).getTime();
  const hoy = new Date(`${fechaHoyLima.slice(0, 10)}T00:00:00Z`).getTime();
  if (Number.isNaN(venc) || Number.isNaN(hoy)) return 0;
  return Math.floor((hoy - venc) / (1000 * 60 * 60 * 24));
}

function obtenerBadgeTipoComp(tipo: ComprobanteDTO["tipo"]): {
  label: string;
  variant: BadgeVariant;
} {
  if (tipo === "FACTURA") return { label: "Factura", variant: "steel" };
  if (tipo === "BOLETA") return { label: "Boleta", variant: "neutral" };
  if (tipo === "NOTA_CREDITO")
    return { label: "Nota de Credito", variant: "warning" };
  return { label: "Nota de Debito", variant: "brand" };
}

function obtenerBadgeSunat(estado: string): {
  label: string;
  variant: BadgeVariant;
} {
  const norm = estado.toUpperCase();
  if (norm === "ACEPTADO" || norm === "EMITIDO") {
    return { label: norm === "ACEPTADO" ? "Aceptado SUNAT" : "Emitido", variant: "success" };
  }
  if (norm === "PENDIENTE" || norm === "ENVIADO") {
    return { label: "En proceso", variant: "warning" };
  }
  if (norm === "ANULADO" || norm === "RECHAZADO") {
    return {
      label: norm === "ANULADO" ? "Anulado" : "Rechazado",
      variant: "danger",
    };
  }
  return { label: estado.replace(/_/g, " "), variant: "neutral" };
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

export function EstadoCuentaPortalClient({
  inicial,
  fechaHoyLima,
}: {
  inicial: EstadoCuentaPortalData;
  fechaHoyLima: string;
}) {
  const [tab, setTab] = useState<FiltroComprobanteTab>("TODOS");
  const [busqueda, setBusqueda] = useState("");

  const { data, isLoading, isFetching, error, refetch } = useQuery({
    queryKey: queryKeys.cuentaCorriente(inicial.cliente.id),
    queryFn: async () => {
      const res = await listarEstadoCuentaPortalAction();
      if (!res.ok) {
        throw new Error(res.error.mensajeUsuario);
      }
      return res.datos;
    },
    initialData: inicial,
    staleTime: 0,
    refetchInterval: 15_000,
    refetchOnWindowFocus: true,
  });

  const cuenta = data ?? inicial;
  const { cliente, comprobantes, direcciones } = cuenta;
  const pagos = cuenta.pagos ?? [];

  const usoCreditoPct =
    cliente.linea_credito_usd > 0
      ? Math.min(
          100,
          Math.round((cliente.deuda_actual_usd / cliente.linea_credito_usd) * 100)
        )
      : 0;

  const metricas = useMemo(() => {
    let pendientes = 0;
    let vencidos = 0;
    let cancelados = 0;

    for (const c of comprobantes) {
      if (esComprobanteAnulado(c)) continue;
      if (c.saldo_pendiente_usd > 0.005) {
        pendientes += 1;
        if (calcularDiasAtraso(c.fecha_vencimiento, fechaHoyLima) > 0) {
          vencidos += 1;
        }
      } else {
        cancelados += 1;
      }
    }

    return {
      todos: comprobantes.length,
      pendientes,
      vencidos,
      cancelados,
    };
  }, [comprobantes, fechaHoyLima]);

  const filtrados = useMemo(() => {
    const q = busqueda.trim().toLowerCase();

    return comprobantes.filter((c) => {
      const anulado = esComprobanteAnulado(c);
      const conSaldo = !anulado && c.saldo_pendiente_usd > 0.005;
      const vencido =
        conSaldo && calcularDiasAtraso(c.fecha_vencimiento, fechaHoyLima) > 0;

      if (tab === "PENDIENTES" && !conSaldo) return false;
      if (tab === "VENCIDOS" && !vencido) return false;
      if (tab === "CANCELADOS" && (conSaldo || anulado)) return false;

      if (!q) return true;
      return (
        c.numero_formateado.toLowerCase().includes(q) ||
        c.tipo.toLowerCase().includes(q)
      );
    });
  }, [comprobantes, tab, busqueda, fechaHoyLima]);

  const columnas = useMemo<ColumnDef<ComprobanteDTO, unknown>[]>(
    () => [
      {
        accessorKey: "numero_formateado",
        header: "Comprobante",
        cell: ({ row }) => {
          const c = row.original;
          const badgeTipo = obtenerBadgeTipoComp(c.tipo);
          return (
            <div className="space-y-1">
              <div className="flex items-center gap-2">
                <span className="font-tabular text-sm font-bold text-[var(--text-primary)]">
                  {c.numero_formateado}
                </span>
                <Badge variant={badgeTipo.variant}>{badgeTipo.label}</Badge>
              </div>
              <p className="text-xs text-[var(--text-secondary)]">
                Condicion: {c.condicion_venta}
              </p>
            </div>
          );
        },
      },
      {
        accessorKey: "fecha_vencimiento",
        header: "Emision / Vencimiento",
        cell: ({ row }) => {
          const c = row.original;
          const anulado = esComprobanteAnulado(c);
          const conSaldo = !anulado && c.saldo_pendiente_usd > 0.005;
          const diasAtraso = conSaldo
            ? calcularDiasAtraso(c.fecha_vencimiento, fechaHoyLima)
            : 0;

          return (
            <div className="space-y-1 text-xs">
              <p className="font-tabular text-[var(--text-secondary)]">
                Emision: {formatearFechaCorta(c.fecha_emision)}
              </p>
              <div className="flex flex-wrap items-center gap-1.5">
                <span
                  className={cn(
                    "font-tabular font-semibold",
                    diasAtraso > 0
                      ? "text-[var(--status-danger-fg)]"
                      : "text-[var(--text-primary)]"
                  )}
                >
                  Vence: {formatearFechaCorta(c.fecha_vencimiento)}
                </span>
                {diasAtraso > 0 ? (
                  <Badge variant="danger">Vencido ({diasAtraso}d)</Badge>
                ) : null}
              </div>
            </div>
          );
        },
      },
      {
        accessorKey: "total_usd",
        header: "Importe Total",
        cell: ({ row }) => {
          const c = row.original;
          const esPen = c.moneda === "PEN";
          return (
            <div className="font-tabular whitespace-nowrap">
              <p className="text-sm font-bold text-[var(--text-primary)]">
                {esPen
                  ? `S/ ${c.total_pen.toFixed(2)}`
                  : `US$ ${c.total_usd.toFixed(2)}`}
              </p>
              <p className="text-xs text-[var(--text-secondary)]">
                {esPen
                  ? `US$ ${c.total_usd.toFixed(2)}`
                  : `S/ ${c.total_pen.toFixed(2)}`}
              </p>
            </div>
          );
        },
      },
      {
        accessorKey: "saldo_pendiente_usd",
        header: "Saldo Pendiente",
        cell: ({ row }) => {
          const c = row.original;
          if (esComprobanteAnulado(c)) {
            return (
              <span className="text-xs text-[var(--text-secondary)]">
                Sin saldo (anulado)
              </span>
            );
          }
          if (c.saldo_pendiente_usd <= 0.005) {
            return <Badge variant="success">Cancelado</Badge>;
          }
          const vencido =
            calcularDiasAtraso(c.fecha_vencimiento, fechaHoyLima) > 0;
          return (
            <span
              className={cn(
                "font-tabular text-sm font-bold",
                vencido
                  ? "text-[var(--status-danger-fg)]"
                  : "text-[var(--brand-crimson)]"
              )}
            >
              US$ {c.saldo_pendiente_usd.toFixed(2)}
            </span>
          );
        },
      },
      {
        accessorKey: "estado_tributario",
        header: "Estado SUNAT",
        cell: ({ row }) => {
          const b = obtenerBadgeSunat(row.original.estado_tributario);
          return <Badge variant={b.variant}>{b.label}</Badge>;
        },
      },
      {
        id: "pdf",
        header: "PDF A4",
        enableSorting: false,
        cell: ({ row }) => {
          const pdfUrl = obtenerUrlPdfComprobante(row.original);
          if (!pdfUrl) {
            return (
              <span className="text-xs text-[var(--text-secondary)]">-</span>
            );
          }
          return (
            <a
              href={pdfUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex min-h-9 items-center gap-1.5 rounded-[var(--radius-control)] border border-[var(--brand-steel)] bg-[var(--brand-steel-soft)] px-3 py-1 text-xs font-semibold text-[var(--brand-steel)] hover:bg-[var(--bg-subtle)]"
            >
              <FileDown className="h-3.5 w-3.5" aria-hidden="true" />
              <span>PDF A4</span>
            </a>
          );
        },
      },
    ],
    [fechaHoyLima]
  );

  return (
    <div className="space-y-5">
      {/* Encabezado */}
      <section className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-xl font-bold tracking-tight text-[var(--text-primary)] sm:text-2xl">
            Estado de Cuenta y Comprobantes
          </h1>
          <p className="text-sm text-[var(--text-secondary)]">
            Resumen de linea de credito, saldos pendientes, fechas de
            vencimiento y descarga directa de comprobantes en formato A4.
          </p>
        </div>

        <Button
          type="button"
          variant="outline"
          size="md"
          onClick={() => refetch()}
          disabled={isFetching}
          className="self-start sm:self-auto"
        >
          <RefreshCw
            className={`h-4 w-4 ${isFetching ? "animate-spin" : ""}`}
            aria-hidden="true"
          />
          <span>Actualizar</span>
        </Button>
      </section>

      {/* Resumen de Deuda y Linea de Credito */}
      <section className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 lg:grid-cols-4">
        <Card>
          <CardContent className="space-y-2 p-4">
            <div className="flex items-center justify-between text-xs font-semibold text-[var(--text-secondary)]">
              <span>Deuda Pendiente</span>
              <Wallet
                className={cn(
                  "h-4 w-4",
                  cliente.es_moroso
                    ? "text-[var(--status-danger-fg)]"
                    : "text-[var(--brand-crimson)]"
                )}
                aria-hidden="true"
              />
            </div>
            <p
              className={cn(
                "font-tabular text-2xl font-bold",
                cliente.es_moroso
                  ? "text-[var(--status-danger-fg)]"
                  : "text-[var(--text-primary)]"
              )}
            >
              US$ {cliente.deuda_actual_usd.toFixed(2)}
            </p>
            <p className="text-xs text-[var(--text-secondary)]">
              {metricas.pendientes}{" "}
              {metricas.pendientes === 1
                ? "documento con saldo"
                : "documentos con saldo"}
              {metricas.vencidos > 0
                ? ` · ${metricas.vencidos} vencido${metricas.vencidos === 1 ? "" : "s"}`
                : ""}
            </p>
          </CardContent>
        </Card>

        <Card>
          <CardContent className="space-y-2 p-4">
            <div className="flex items-center justify-between text-xs font-semibold text-[var(--text-secondary)]">
              <span>Linea de Credito</span>
              <CreditCard
                className="h-4 w-4 text-[var(--brand-steel)]"
                aria-hidden="true"
              />
            </div>
            <p className="font-tabular text-2xl font-bold text-[var(--text-primary)]">
              US$ {cliente.linea_credito_usd.toFixed(2)}
            </p>
            <p className="text-xs text-[var(--text-secondary)]">
              {cliente.condicion_habitual} ·{" "}
              {cliente.dias_credito_autorizados > 0
                ? `${cliente.dias_credito_autorizados} dias autorizados`
                : "Pago al contado"}
            </p>
          </CardContent>
        </Card>

        <Card>
          <CardContent className="space-y-2 p-4">
            <div className="flex items-center justify-between text-xs font-semibold text-[var(--text-secondary)]">
              <span>Credito Disponible</span>
              <CheckCircle2
                className="h-4 w-4 text-[var(--status-success-fg)]"
                aria-hidden="true"
              />
            </div>
            <p className="font-tabular text-2xl font-bold text-[var(--status-success-fg)]">
              US$ {cliente.credito_disponible_usd.toFixed(2)}
            </p>
            <div className="space-y-1">
              <div className="h-1.5 w-full overflow-hidden rounded-full bg-[var(--bg-muted)]">
                <div
                  className={cn(
                    "h-full rounded-full transition-all",
                    usoCreditoPct >= 90
                      ? "bg-[var(--status-danger-border)]"
                      : usoCreditoPct >= 70
                        ? "bg-[var(--status-warning-border)]"
                        : "bg-[var(--brand-steel)]"
                  )}
                  style={{ width: `${usoCreditoPct}%` }}
                />
              </div>
              <p className="font-tabular text-[11px] text-[var(--text-secondary)]">
                Uso de linea: {usoCreditoPct}%
              </p>
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardContent className="space-y-2 p-4">
            <div className="flex items-center justify-between text-xs font-semibold text-[var(--text-secondary)]">
              <span>Situacion de Cuenta</span>
              {cliente.bloqueado_venta ? (
                <ShieldAlert
                  className="h-4 w-4 text-[var(--status-danger-fg)]"
                  aria-hidden="true"
                />
              ) : cliente.es_moroso ? (
                <AlertTriangle
                  className="h-4 w-4 text-[var(--status-warning-fg)]"
                  aria-hidden="true"
                />
              ) : (
                <Building2
                  className="h-4 w-4 text-[var(--brand-steel)]"
                  aria-hidden="true"
                />
              )}
            </div>
            <div>
              {cliente.bloqueado_venta ? (
                <Badge variant="danger">Cuenta con restriccion</Badge>
              ) : cliente.es_moroso ? (
                <Badge variant="warning">Saldo vencido</Badge>
              ) : (
                <Badge variant="success">Cuenta al dia</Badge>
              )}
            </div>
            <p className="font-tabular text-xs text-[var(--text-secondary)]">
              {cliente.tipo_documento}: {cliente.numero_documento}
            </p>
          </CardContent>
        </Card>
      </section>

      {/* Filtro de comprobantes */}
      <Card>
        <CardContent className="space-y-3 p-3.5 sm:p-4">
          <Tabs
            value={tab}
            onValueChange={(v) => setTab(v as FiltroComprobanteTab)}
          >
            <TabsList ariaLabel="Filtrar comprobantes">
              <TabsTrigger value="TODOS">
                Todos ({metricas.todos})
              </TabsTrigger>
              <TabsTrigger value="PENDIENTES">
                Pendientes ({metricas.pendientes})
              </TabsTrigger>
              <TabsTrigger value="VENCIDOS">
                Vencidos ({metricas.vencidos})
              </TabsTrigger>
              <TabsTrigger value="CANCELADOS">
                Cancelados ({metricas.cancelados})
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
              aria-label="Buscar comprobante por serie y numero"
              placeholder="Buscar por serie y correlativo (ej. F001-000124)..."
              value={busqueda}
              onChange={(e) => setBusqueda(e.target.value)}
              className="pl-9 pr-10"
            />
            {busqueda ? (
              <button
                type="button"
                aria-label="Limpiar busqueda de comprobantes"
                onClick={() => setBusqueda("")}
                className="absolute right-1 top-1/2 flex h-9 w-9 -translate-y-1/2 items-center justify-center rounded-md text-[var(--text-secondary)] hover:bg-[var(--bg-muted)] hover:text-[var(--text-primary)] cursor-pointer"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            ) : null}
          </div>
        </CardContent>
      </Card>

      {/* Tabla / Tarjetas de comprobantes */}
      <ResponsiveDataGrid
        data={filtrados}
        columns={columnas}
        getRowId={(c) => c.id}
        caption="Comprobantes electronicos emitidos al cliente"
        isLoading={isLoading}
        loadingLabel="Cargando comprobantes emitidos..."
        error={
          error
            ? {
                title: "No se pudo cargar el estado de cuenta",
                message:
                  error instanceof Error
                    ? error.message
                    : "Error al consultar los comprobantes del cliente.",
                onRetry: () => refetch(),
              }
            : null
        }
        empty={{
          icon: <FileText className="h-6 w-6" aria-hidden="true" />,
          title:
            comprobantes.length === 0
              ? "Aun no tiene comprobantes emitidos"
              : "Sin comprobantes para este filtro",
          description:
            comprobantes.length === 0
              ? "Cuando se facturen sus pedidos, sus facturas, boletas y notas de credito apareceran aqui para descarga en PDF."
              : "Intente seleccionar otra pestana o limpiar la busqueda.",
          actionLabel: comprobantes.length > 0 ? "Ver todos" : undefined,
          onAction:
            comprobantes.length > 0
              ? () => {
                  setTab("TODOS");
                  setBusqueda("");
                }
              : undefined,
        }}
        renderMobileCard={(comp) => {
          const badgeTipo = obtenerBadgeTipoComp(comp.tipo);
          const badgeSunat = obtenerBadgeSunat(comp.estado_tributario);
          const anulado = esComprobanteAnulado(comp);
          const conSaldo = !anulado && comp.saldo_pendiente_usd > 0.005;
          const diasAtraso = conSaldo
            ? calcularDiasAtraso(comp.fecha_vencimiento, fechaHoyLima)
            : 0;
          const pdfUrl = obtenerUrlPdfComprobante(comp);
          const esPen = comp.moneda === "PEN";

          return (
            <div className="space-y-3">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="font-tabular text-base font-bold text-[var(--text-primary)]">
                      {comp.numero_formateado}
                    </span>
                    <Badge variant={badgeTipo.variant}>
                      {badgeTipo.label}
                    </Badge>
                  </div>
                  <p className="mt-0.5 text-xs text-[var(--text-secondary)]">
                    {comp.condicion_venta} · Emision{" "}
                    {formatearFechaCorta(comp.fecha_emision)}
                  </p>
                </div>
                <Badge variant={badgeSunat.variant}>{badgeSunat.label}</Badge>
              </div>

              <div className="grid grid-cols-2 gap-2 rounded-[var(--radius-control)] bg-[var(--bg-canvas)] p-2.5 text-xs">
                <div>
                  <span className="block text-[var(--text-secondary)]">
                    Importe Total
                  </span>
                  <span className="font-tabular text-sm font-bold text-[var(--text-primary)]">
                    {esPen
                      ? `S/ ${comp.total_pen.toFixed(2)}`
                      : `US$ ${comp.total_usd.toFixed(2)}`}
                  </span>
                </div>
                <div className="text-right">
                  <span className="block text-[var(--text-secondary)]">
                    Saldo Pendiente
                  </span>
                  {anulado ? (
                    <span className="text-xs font-medium text-[var(--text-secondary)]">
                      Anulado
                    </span>
                  ) : conSaldo ? (
                    <span
                      className={cn(
                        "font-tabular text-sm font-bold",
                        diasAtraso > 0
                          ? "text-[var(--status-danger-fg)]"
                          : "text-[var(--brand-crimson)]"
                      )}
                    >
                      US$ {comp.saldo_pendiente_usd.toFixed(2)}
                    </span>
                  ) : (
                    <span className="font-semibold text-[var(--status-success-fg)]">
                      Cancelado
                    </span>
                  )}
                </div>
              </div>

              <div className="flex items-center justify-between text-xs">
                <span className="font-tabular text-[var(--text-secondary)]">
                  Vencimiento: {formatearFechaCorta(comp.fecha_vencimiento)}
                </span>
                {diasAtraso > 0 ? (
                  <Badge variant="danger">Vencido {diasAtraso}d</Badge>
                ) : null}
              </div>

              {pdfUrl ? (
                <a
                  href={pdfUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-[var(--radius-control)] border border-[var(--brand-steel)] bg-[var(--brand-steel-soft)] px-3 text-sm font-semibold text-[var(--brand-steel)] hover:bg-[var(--bg-subtle)]"
                >
                  <FileDown className="h-4 w-4" aria-hidden="true" />
                  <span>Descargar PDF A4</span>
                </a>
              ) : null}
            </div>
          );
        }}
      />

      {/* Pagos y abonos recientes */}
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base">
            <Wallet
              className="h-4 w-4 text-[var(--brand-steel)]"
              aria-hidden="true"
            />
            <span>Pagos, Abonos y Letras Registradas ({pagos.length})</span>
          </CardTitle>
        </CardHeader>
        <CardContent>
          {pagos.length === 0 ? (
            <p className="text-xs text-[var(--text-secondary)]">
              Aun no se registran abonos o pagos aplicados en este periodo.
            </p>
          ) : (
            <div className="divide-y divide-[var(--border-subtle)] rounded-[var(--radius-control)] border border-[var(--border-subtle)]">
              {pagos.slice(0, 15).map((p) => (
                <div
                  key={p.id}
                  className="flex flex-wrap items-center justify-between gap-2 p-3 text-xs"
                >
                  <div className="space-y-0.5">
                    <p className="font-semibold text-[var(--text-primary)]">
                      {p.comprobante_numero} · {p.metodo_pago.replace(/_/g, "/")}
                      {p.numero_letra ? ` (Letra ${p.numero_letra} - ${p.estado_letra ?? "COBRADA"})` : ""}
                    </p>
                    <p className="font-tabular text-[var(--text-secondary)]">
                      {formatearFechaCorta(p.fecha_pago)}
                      {p.numero_operacion ? ` | Op: ${p.numero_operacion}` : ""}
                    </p>
                  </div>
                  <div className="text-right font-tabular">
                    <p className="font-bold text-[var(--status-success-fg)]">
                      -US$ {p.monto_usd_equivalente.toFixed(2)}
                    </p>
                    {p.moneda === "PEN" ? (
                      <p className="text-[11px] text-[var(--text-secondary)]">
                        (S/ {p.monto_original.toFixed(2)})
                      </p>
                    ) : null}
                  </div>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>

      {/* Ficha fiscal y direcciones de entrega registradas */}
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base">
            <MapPin
              className="h-4 w-4 text-[var(--brand-crimson)]"
              aria-hidden="true"
            />
            <span>Datos Fiscales y Puntos de Entrega Registrados</span>
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-3 text-xs">
          <div className="rounded-[var(--radius-control)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-3">
            <p className="font-semibold text-[var(--text-primary)]">
              {cliente.razon_social} ({cliente.tipo_documento}{" "}
              {cliente.numero_documento})
            </p>
            <p className="mt-0.5 text-[var(--text-secondary)]">
              Direccion Fiscal: {cliente.direccion_fiscal}
            </p>
          </div>

          {direcciones.length > 0 ? (
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              {direcciones.map((dir) => (
                <div
                  key={dir.id}
                  className="rounded-[var(--radius-control)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-3"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-[var(--text-primary)]">
                      {dir.etiqueta}
                    </span>
                    {dir.es_principal ? (
                      <Badge variant="steel">Principal</Badge>
                    ) : null}
                  </div>
                  <p className="mt-1 text-[var(--text-secondary)]">
                    {dir.direccion_entrega}
                  </p>
                  <p className="mt-0.5 font-tabular text-[var(--text-secondary)]">
                    Ubigeo: {dir.ubigeo}
                  </p>
                </div>
              ))}
            </div>
          ) : null}
        </CardContent>
      </Card>
    </div>
  );
}
