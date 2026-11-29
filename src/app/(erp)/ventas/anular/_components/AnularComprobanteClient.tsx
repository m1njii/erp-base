"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import type { ColumnDef } from "@tanstack/react-table";
import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  FileX2,
  Printer,
  RotateCcw,
  Search,
  ShieldAlert,
} from "lucide-react";
import { obtenerContextoOperativo } from "@/features/caja-tc/actions";
import { listarMaestrosPedidoAction } from "@/features/creditos-clientes/actions";
import {
  anularComprobanteAction,
  listarComprobantesYGuiasAction,
  type ComprobanteListadoDTO,
} from "@/features/facturacion-guias/actions";
import { queryKeys } from "@/lib/query-keys";
import type { ContextoOperativoDTO } from "@/server/security/redact";
import { ResponsiveDataGrid } from "@/components/data-display/ResponsiveDataGrid";
import { Badge, type BadgeVariant } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Dialog } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";

interface SerieNcItem {
  id: string;
  tipo_documento: string;
  serie: string;
  ultimo_correlativo: number;
  es_electronica: boolean;
}

function formatearFechaLima(iso: string): string {
  const f = new Date(iso);
  if (Number.isNaN(f.getTime())) return iso;
  return new Intl.DateTimeFormat("es-PE", {
    timeZone: "America/Lima",
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(f);
}

function badgeEstadoTributario(estado: string): BadgeVariant {
  switch (estado) {
    case "ACEPTADO":
      return "success";
    case "ANULADO":
    case "RECHAZADO":
      return "danger";
    case "OBSERVADO":
      return "warning";
    default:
      return "steel";
  }
}

export function AnularComprobanteClient({
  contextoInicial,
  comprobantesIniciales,
  seriesNcIniciales,
  errorInicial,
}: {
  contextoInicial: ContextoOperativoDTO;
  comprobantesIniciales: ComprobanteListadoDTO[];
  seriesNcIniciales: SerieNcItem[];
  errorInicial: string | null;
}) {
  const queryClient = useQueryClient();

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

  const [almacenId, setAlmacenId] = useState<string>(
    contexto.almacenActivo?.id ?? ""
  );
  const [tipo, setTipo] = useState<
    "" | "FACTURA" | "BOLETA" | "NOTA_CREDITO" | "NOTA_DEBITO"
  >("");
  const [estadoTributario, setEstadoTributario] = useState<
    "" | "PENDIENTE" | "ACEPTADO" | "OBSERVADO" | "RECHAZADO" | "ANULADO"
  >("");
  const [q, setQ] = useState("");
  const [qDebounced, setQDebounced] = useState("");
  const [fechaDesde, setFechaDesde] = useState("");
  const [fechaHasta, setFechaHasta] = useState("");

  // Modal de Anulacion / NC
  const [seleccionado, setSeleccionado] =
    useState<ComprobanteListadoDTO | null>(null);
  const [modo, setModo] = useState<"ANULACION_DIRECTA" | "NOTA_CREDITO_TOTAL">(
    "ANULACION_DIRECTA"
  );
  const [serieNcId, setSerieNcId] = useState<string>(
    seriesNcIniciales[0]?.id ?? ""
  );
  const [motivo, setMotivo] = useState("");
  const [procesando, setProcesando] = useState(false);
  const [errorModal, setErrorModal] = useState<string | null>(null);
  const [mensajeExito, setMensajeExito] = useState<string | null>(null);

  useEffect(() => {
    const t = window.setTimeout(() => setQDebounced(q.trim()), 250);
    return () => window.clearTimeout(t);
  }, [q]);

  const puedeAnular =
    contexto.perfil.rol === "ADMIN" ||
    contexto.perfil.rol === "CAJA_CREDITOS";

  const filtros = useMemo(
    () => ({
      almacenId: almacenId || null,
      tipo: tipo || undefined,
      estadoTributario: estadoTributario || undefined,
      q: qDebounced || undefined,
      fechaDesde: fechaDesde || undefined,
      fechaHasta: fechaHasta || undefined,
      limit: 80,
    }),
    [almacenId, tipo, estadoTributario, qDebounced, fechaDesde, fechaHasta]
  );

  const esInicial =
    almacenId === (contextoInicial.almacenActivo?.id ?? "") &&
    tipo === "" &&
    estadoTributario === "" &&
    qDebounced === "" &&
    fechaDesde === "" &&
    fechaHasta === "" &&
    !errorInicial;

  const {
    data: comprobantes,
    isLoading,
    error,
    refetch,
  } = useQuery({
    queryKey: ["comprobantes-anular", filtros],
    queryFn: async () => {
      const res = await listarComprobantesYGuiasAction(filtros);
      if (!res.ok) throw new Error(res.error.mensajeUsuario);
      return res.datos.comprobantes;
    },
    initialData: esInicial ? comprobantesIniciales : undefined,
    placeholderData: (prev) => prev,
  });

  const seriesNcQuery = useQuery({
    queryKey: ["series-nc", seleccionado?.comprobante.almacen_id ?? almacenId],
    queryFn: async () => {
      const alm = seleccionado?.comprobante.almacen_id ?? almacenId;
      const res = await listarMaestrosPedidoAction(alm || null);
      if (!res.ok) return [];
      return res.datos.seriesActivas.filter(
        (s) => s.tipo_documento === "NOTA_CREDITO"
      );
    },
    initialData: seriesNcIniciales,
    enabled: Boolean(seleccionado),
  });

  const seriesNcDisponibles = seriesNcQuery.data ?? seriesNcIniciales;

  useEffect(() => {
    if (
      modo === "NOTA_CREDITO_TOTAL" &&
      !seriesNcDisponibles.some((s) => s.id === serieNcId)
    ) {
      setSerieNcId(seriesNcDisponibles[0]?.id ?? "");
    }
  }, [modo, seriesNcDisponibles, serieNcId]);

  const abrirModalAnulacion = (row: ComprobanteListadoDTO) => {
    setSeleccionado(row);
    setModo("ANULACION_DIRECTA");
    setMotivo("");
    setErrorModal(null);
  };

  const ejecutarAnulacion = async () => {
    if (!seleccionado) return;
    setErrorModal(null);
    if (motivo.trim().length < 10) {
      setErrorModal(
        "El motivo de anulacion o nota de credito debe tener al menos 10 caracteres."
      );
      return;
    }
    if (modo === "NOTA_CREDITO_TOTAL" && !serieNcId) {
      setErrorModal("Seleccione la serie de Nota de Credito.");
      return;
    }

    setProcesando(true);
    try {
      const res = await anularComprobanteAction({
        comprobanteId: seleccionado.comprobante.id,
        modo,
        serieNcId: modo === "NOTA_CREDITO_TOTAL" ? serieNcId : null,
        motivo: motivo.trim(),
      });
      if (!res.ok) {
        setErrorModal(res.error.mensajeUsuario);
        return;
      }

      setMensajeExito(
        res.datos.notaCredito
          ? `Comprobante ${res.datos.comprobanteAnulado.numero_formateado} anulado mediante Nota de Credito ${res.datos.notaCredito.numero_formateado}. Stock reingresado al Kardex.`
          : `Comprobante ${res.datos.comprobanteAnulado.numero_formateado} anulado directamente. Stock y saldo de credito revertidos.`
      );
      setSeleccionado(null);
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["comprobantes-anular"] }),
        queryClient.invalidateQueries({ queryKey: queryKeys.bandejaVentas() }),
      ]);
      void refetch();
    } finally {
      setProcesando(false);
    }
  };

  const limpiarFiltros = () => {
    setTipo("");
    setEstadoTributario("");
    setQ("");
    setQDebounced("");
    setFechaDesde("");
    setFechaHasta("");
    setAlmacenId(contexto.almacenActivo?.id ?? "");
  };

  const columnas = useMemo<ColumnDef<ComprobanteListadoDTO, unknown>[]>(
    () => [
      {
        id: "numero",
        header: "Comprobante",
        accessorFn: (r) => r.comprobante.numero_formateado,
        cell: ({ row }) => {
          const c = row.original.comprobante;
          return (
            <div>
              <span className="font-tabular font-bold text-[var(--text-primary)]">
                {c.numero_formateado}
              </span>
              <div className="text-[11px] font-semibold text-[var(--text-secondary)]">
                {c.tipo} · {c.condicion_venta}
              </div>
            </div>
          );
        },
      },
      {
        id: "estado",
        header: "Estado SUNAT",
        accessorFn: (r) => r.comprobante.estado_tributario,
        cell: ({ row }) => (
          <Badge
            variant={badgeEstadoTributario(
              row.original.comprobante.estado_tributario
            )}
          >
            {row.original.comprobante.estado_tributario}
          </Badge>
        ),
      },
      {
        id: "fecha",
        header: "Fecha Emision",
        accessorFn: (r) => r.comprobante.fecha_emision,
        cell: ({ row }) => (
          <span className="font-tabular text-xs text-[var(--text-secondary)] whitespace-nowrap">
            {formatearFechaLima(row.original.comprobante.fecha_emision)}
          </span>
        ),
      },
      {
        id: "cliente",
        header: "Cliente",
        accessorFn: (r) => r.cliente?.razon_social ?? "",
        cell: ({ row }) => {
          const cli = row.original.cliente;
          return (
            <div className="min-w-[190px]">
              <p className="font-semibold text-[var(--text-primary)]">
                {cli?.razon_social ?? "Cliente"}
              </p>
              <p className="font-tabular text-xs text-[var(--text-secondary)]">
                {cli?.tipo_documento} {cli?.numero_documento}
              </p>
            </div>
          );
        },
      },
      {
        id: "tienda",
        header: "Sede",
        accessorFn: (r) => r.almacen?.nombre ?? "",
        cell: ({ row }) => (
          <span className="text-xs font-semibold">
            {row.original.almacen
              ? `${row.original.almacen.codigo_tienda}:${row.original.almacen.nombre}`
              : "-"}
          </span>
        ),
      },
      {
        id: "total",
        header: "Importe",
        accessorFn: (r) => r.comprobante.total_usd,
        cell: ({ row }) => {
          const c = row.original.comprobante;
          return (
            <div className="text-right font-tabular whitespace-nowrap">
              <div className="font-bold">US$ {c.total_usd.toFixed(2)}</div>
              <div className="text-xs text-[var(--text-secondary)]">
                S/ {c.total_pen.toFixed(2)}
              </div>
            </div>
          );
        },
      },
      {
        id: "pdf",
        header: "PDF",
        cell: ({ row }) => {
          const c = row.original.comprobante;
          return (
            <div className="flex items-center gap-1.5">
              <a
                href={`/api/documentos/${c.tipo.toLowerCase()}/${c.id}/pdf?formato=a4`}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex min-h-9 items-center gap-1 rounded border border-[var(--border-control)] px-2.5 text-xs font-semibold text-[var(--text-primary)] hover:bg-[var(--bg-muted)]"
              >
                <Printer className="h-3.5 w-3.5" aria-hidden="true" />
                <span>A4</span>
              </a>
              <a
                href={`/api/documentos/${c.tipo.toLowerCase()}/${c.id}/pdf?formato=ticket`}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex min-h-9 items-center rounded border border-[var(--border-control)] px-2 text-xs font-semibold text-[var(--text-secondary)] hover:bg-[var(--bg-muted)]"
              >
                80mm
              </a>
            </div>
          );
        },
      },
      {
        id: "acciones",
        header: "Accion",
        cell: ({ row }) => {
          const c = row.original.comprobante;
          const anulable =
            puedeAnular &&
            c.estado_tributario !== "ANULADO" &&
            c.tipo !== "NOTA_CREDITO";

          if (!anulable) {
            return (
              <span className="text-xs text-[var(--text-secondary)]">
                {c.estado_tributario === "ANULADO"
                  ? "Anulado"
                  : c.tipo === "NOTA_CREDITO"
                    ? "NC emitida"
                    : "Solo lectura"}
              </span>
            );
          }

          return (
            <Button
              variant="danger"
              size="sm"
              onClick={() => abrirModalAnulacion(row.original)}
              className="min-h-9 px-3 text-xs"
            >
              <FileX2 className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Anular / NC</span>
            </Button>
          );
        },
      },
    ],
    [puedeAnular]
  );

  return (
    <div className="space-y-5">
      {/* Cabecera */}
      <section className="flex flex-col gap-3 rounded-[var(--radius-surface)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4 shadow-xs sm:flex-row sm:items-center sm:justify-between">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wider text-[var(--brand-crimson)]">
            Control Fiscal Auditado
          </p>
          <h1 className="text-xl font-bold tracking-tight text-[var(--text-primary)] sm:text-2xl">
            Anulacion de Comprobantes y Notas de Credito
          </h1>
          <p className="text-xs sm:text-sm text-[var(--text-secondary)]">
            Anulacion directa o emision de Nota de Credito Total con reingreso automatico de stock a zonas y asiento compensatorio en Kardex.
          </p>
        </div>

        <Link
          href="/ventas/bandeja"
          className="inline-flex min-h-11 items-center gap-2 rounded-[var(--radius-control)] border border-[var(--border-control)] bg-[var(--bg-surface)] px-4 text-sm font-semibold text-[var(--text-primary)] hover:bg-[var(--bg-muted)]"
        >
          <ArrowLeft className="h-4 w-4" aria-hidden="true" />
          <span>Volver a Ventas</span>
        </Link>
      </section>

      {!puedeAnular ? (
        <div className="flex items-center gap-2.5 rounded-lg border border-[var(--status-warning-border)] bg-[var(--status-warning-bg)] p-3.5 text-xs sm:text-sm text-[var(--status-warning-fg)]">
          <ShieldAlert className="h-5 w-5 shrink-0" aria-hidden="true" />
          <span>
            Tu rol actual (<strong>{contexto.perfil.rol}</strong>) solo tiene permiso de lectura. Unicamente <strong>ADMIN</strong> o <strong>CAJA_CREDITOS</strong> pueden anular comprobantes o emitir Notas de Credito.
          </span>
        </div>
      ) : null}

      {mensajeExito ? (
        <div
          role="status"
          className="flex items-center gap-2 rounded-lg border border-[var(--status-success-border)] bg-[var(--status-success-bg)] p-3.5 text-xs sm:text-sm font-medium text-[var(--status-success-fg)]"
        >
          <CheckCircle2 className="h-5 w-5 shrink-0" aria-hidden="true" />
          <span>{mensajeExito}</span>
        </div>
      ) : null}

      {/* Filtros */}
      <Card>
        <CardContent className="grid grid-cols-1 gap-3 p-4 sm:grid-cols-2 lg:grid-cols-6">
          <div className="relative sm:col-span-2">
            <Search
              className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--text-secondary)]"
              aria-hidden="true"
            />
            <Input
              type="search"
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="Buscar por serie o numero (ej. F205-12)..."
              className="pl-9"
            />
          </div>

          <Select
            value={almacenId}
            onChange={(e) => setAlmacenId(e.target.value)}
            aria-label="Filtrar por tienda"
          >
            {contexto.perfil.rol === "ADMIN" ? (
              <option value="">Todas las sedes</option>
            ) : null}
            {contexto.almacenesAutorizados.map((alm) => (
              <option key={alm.id} value={alm.id}>
                {alm.codigo_tienda}:{alm.nombre}
              </option>
            ))}
          </Select>

          <Select
            value={tipo}
            onChange={(e) =>
              setTipo(
                e.target.value as
                  | ""
                  | "FACTURA"
                  | "BOLETA"
                  | "NOTA_CREDITO"
                  | "NOTA_DEBITO"
              )
            }
            aria-label="Filtrar por tipo de comprobante"
          >
            <option value="">Todos los tipos</option>
            <option value="FACTURA">Factura</option>
            <option value="BOLETA">Boleta</option>
            <option value="NOTA_CREDITO">Nota de Credito</option>
            <option value="NOTA_DEBITO">Nota de Debito</option>
          </Select>

          <Select
            value={estadoTributario}
            onChange={(e) =>
              setEstadoTributario(
                e.target.value as
                  | ""
                  | "PENDIENTE"
                  | "ACEPTADO"
                  | "OBSERVADO"
                  | "RECHAZADO"
                  | "ANULADO"
              )
            }
            aria-label="Filtrar por estado tributario"
          >
            <option value="">Todos los estados</option>
            <option value="PENDIENTE">Pendiente</option>
            <option value="ACEPTADO">Aceptado</option>
            <option value="OBSERVADO">Observado</option>
            <option value="ANULADO">Anulado</option>
          </Select>

          <div className="flex items-center gap-2">
            <Input
              type="date"
              value={fechaDesde}
              onChange={(e) => setFechaDesde(e.target.value)}
              aria-label="Fecha desde"
            />
            <Button
              variant="outline"
              size="md"
              onClick={limpiarFiltros}
              title="Restablecer filtros"
              aria-label="Restablecer filtros"
              className="shrink-0 px-3"
            >
              <RotateCcw className="h-4 w-4" aria-hidden="true" />
            </Button>
          </div>
        </CardContent>
      </Card>

      {/* Tabla ResponsiveDataGrid */}
      <ResponsiveDataGrid
        data={comprobantes ?? []}
        columns={columnas}
        getRowId={(r) => r.comprobante.id}
        isLoading={isLoading && !comprobantes}
        loadingLabel="Cargando comprobantes emitidos..."
        error={
          error || errorInicial
            ? {
                title: "Error al listar comprobantes",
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
          title: "Sin comprobantes para mostrar",
          description:
            "No se encontraron facturas, boletas o notas de credito con los filtros actuales.",
        }}
        rowClassName={(r) =>
          r.comprobante.estado_tributario === "ANULADO"
            ? "bg-[var(--status-danger-bg)]/35 opacity-80"
            : undefined
        }
        renderMobileCard={(row) => {
          const c = row.comprobante;
          const anulable =
            puedeAnular &&
            c.estado_tributario !== "ANULADO" &&
            c.tipo !== "NOTA_CREDITO";
          return (
            <div className="space-y-3">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <p className="font-tabular text-base font-bold text-[var(--text-primary)]">
                    {c.numero_formateado}
                  </p>
                  <p className="text-xs text-[var(--text-secondary)]">
                    {c.tipo} · {formatearFechaLima(c.fecha_emision)}
                  </p>
                </div>
                <Badge variant={badgeEstadoTributario(c.estado_tributario)}>
                  {c.estado_tributario}
                </Badge>
              </div>

              <div>
                <p className="text-sm font-semibold text-[var(--text-primary)]">
                  {row.cliente?.razon_social ?? "Cliente"}
                </p>
                <p className="font-tabular text-xs text-[var(--text-secondary)]">
                  {row.cliente?.tipo_documento} {row.cliente?.numero_documento}
                </p>
              </div>

              <div className="flex items-center justify-between border-t border-[var(--border-subtle)] pt-2 font-tabular text-sm">
                <strong>US$ {c.total_usd.toFixed(2)}</strong>
                <span className="text-xs text-[var(--text-secondary)]">
                  S/ {c.total_pen.toFixed(2)}
                </span>
              </div>

              <div className="flex flex-wrap gap-2">
                <a
                  href={`/api/documentos/${c.tipo.toLowerCase()}/${c.id}/pdf?formato=a4`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex min-h-11 flex-1 items-center justify-center gap-1.5 rounded-[var(--radius-control)] border border-[var(--border-control)] text-xs font-semibold"
                >
                  <Printer className="h-4 w-4" aria-hidden="true" />
                  <span>PDF A4</span>
                </a>
                {anulable ? (
                  <Button
                    variant="danger"
                    size="sm"
                    onClick={() => abrirModalAnulacion(row)}
                    className="flex-1"
                  >
                    <FileX2 className="h-4 w-4" aria-hidden="true" />
                    <span>Anular / NC</span>
                  </Button>
                ) : null}
              </div>
            </div>
          );
        }}
      />

      {/* Modal Auditado de Anulacion / Nota de Credito */}
      <Dialog
        open={Boolean(seleccionado)}
        onClose={() => {
          if (!procesando) setSeleccionado(null);
        }}
        title={
          seleccionado
            ? `Anular ${seleccionado.comprobante.numero_formateado}`
            : "Anular Comprobante"
        }
        description={
          seleccionado?.cliente
            ? `${seleccionado.cliente.razon_social} (${seleccionado.cliente.numero_documento})`
            : undefined
        }
        className="md:max-w-xl"
        footer={
          <>
            <Button
              variant="outline"
              onClick={() => setSeleccionado(null)}
              disabled={procesando}
            >
              Cancelar
            </Button>
            <Button
              variant="danger"
              loading={procesando}
              disabled={motivo.trim().length < 10}
              onClick={ejecutarAnulacion}
            >
              <FileX2 className="h-4 w-4" aria-hidden="true" />
              <span>
                {procesando
                  ? "Procesando..."
                  : modo === "NOTA_CREDITO_TOTAL"
                    ? "Emitir Nota de Credito"
                    : "Confirmar Anulacion"}
              </span>
            </Button>
          </>
        }
      >
        {seleccionado ? (
          <div className="space-y-4">
            {errorModal ? (
              <div
                role="alert"
                className="rounded-md border border-[var(--status-danger-border)] bg-[var(--status-danger-bg)] p-2.5 text-xs font-medium text-[var(--status-danger-fg)]"
              >
                {errorModal}
              </div>
            ) : null}

            <div className="rounded-lg border border-[var(--status-warning-border)] bg-[var(--status-warning-bg)] p-3 text-xs text-[var(--status-warning-fg)]">
              <div className="flex items-start gap-2">
                <AlertTriangle
                  className="mt-0.5 h-4 w-4 shrink-0"
                  aria-hidden="true"
                />
                <p>
                  Esta operacion reingresara el stock fisico al almacen y zonas originales, generara un asiento compensatorio inmutable en el Kardex y revertira la deuda pendiente si la venta fue a credito.
                </p>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-muted)] p-3 font-tabular text-xs">
              <div>
                <span className="text-[var(--text-secondary)]">Documento:</span>
                <p className="font-bold text-[var(--text-primary)]">
                  {seleccionado.comprobante.tipo}{" "}
                  {seleccionado.comprobante.numero_formateado}
                </p>
              </div>
              <div className="text-right">
                <span className="text-[var(--text-secondary)]">Importe:</span>
                <p className="font-bold text-[var(--text-primary)]">
                  US$ {seleccionado.comprobante.total_usd.toFixed(2)} / S/{" "}
                  {seleccionado.comprobante.total_pen.toFixed(2)}
                </p>
              </div>
            </div>

            <div>
              <label className="mb-1.5 block text-xs font-semibold text-[var(--text-secondary)]">
                Modalidad de Reversion Fiscal
              </label>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                <button
                  type="button"
                  onClick={() => setModo("ANULACION_DIRECTA")}
                  className={`rounded-lg border p-3 text-left text-xs transition-colors cursor-pointer ${
                    modo === "ANULACION_DIRECTA"
                      ? "border-[var(--brand-crimson)] bg-[var(--brand-crimson-soft)] text-[var(--brand-crimson)]"
                      : "border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-primary)]"
                  }`}
                >
                  <p className="font-bold">Anulacion Directa</p>
                  <p className="mt-0.5 text-[11px] opacity-85">
                    Comunicacion de baja directa sin emitir Nota de Credito.
                  </p>
                </button>

                <button
                  type="button"
                  onClick={() => setModo("NOTA_CREDITO_TOTAL")}
                  className={`rounded-lg border p-3 text-left text-xs transition-colors cursor-pointer ${
                    modo === "NOTA_CREDITO_TOTAL"
                      ? "border-[var(--brand-crimson)] bg-[var(--brand-crimson-soft)] text-[var(--brand-crimson)]"
                      : "border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-primary)]"
                  }`}
                >
                  <p className="font-bold">Nota de Credito Total</p>
                  <p className="mt-0.5 text-[11px] opacity-85">
                    Emite Nota de Credito vinculada al comprobante afectado.
                  </p>
                </button>
              </div>
            </div>

            {modo === "NOTA_CREDITO_TOTAL" ? (
              <div>
                <label className="mb-1 block text-xs font-semibold text-[var(--text-secondary)]">
                  Serie de Nota de Credito *
                </label>
                <Select
                  value={serieNcId}
                  onChange={(e) => setSerieNcId(e.target.value)}
                >
                  {seriesNcDisponibles.length === 0 ? (
                    <option value="">
                      Sin serie de Nota de Credito activa
                    </option>
                  ) : (
                    seriesNcDisponibles.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.serie} (Sig: {s.ultimo_correlativo + 1})
                      </option>
                    ))
                  )}
                </Select>
              </div>
            ) : null}

            <div>
              <div className="mb-1 flex items-center justify-between text-xs">
                <label
                  htmlFor="motivo-anulacion"
                  className="font-semibold text-[var(--text-secondary)]"
                >
                  Motivo Auditado (minimo 10 caracteres) *
                </label>
                <span
                  className={`font-tabular ${
                    motivo.trim().length >= 10
                      ? "text-[var(--status-success-fg)]"
                      : "text-[var(--status-danger-fg)]"
                  }`}
                >
                  {motivo.trim().length} / 10+
                </span>
              </div>
              <textarea
                id="motivo-anulacion"
                rows={3}
                maxLength={250}
                value={motivo}
                onChange={(e) => setMotivo(e.target.value)}
                placeholder="Ej. Error en razon social / cambio de condicion de pago solicitado por el cliente"
                className="w-full rounded-[var(--radius-control)] border border-[var(--border-control)] bg-[var(--bg-surface)] p-3 text-sm text-[var(--text-primary)] focus-visible:border-[var(--brand-steel)]"
              />
            </div>
          </div>
        ) : null}
      </Dialog>
    </div>
  );
}
