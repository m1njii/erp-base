"use client";

import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import type { ColumnDef } from "@tanstack/react-table";
import { BarChart3, RotateCcw, Search } from "lucide-react";
import { listarReportesOperativosAction } from "@/features/almacen-zonas/actions";
import type { ContextoOperativoDTO } from "@/server/security/redact";
import { ResponsiveDataGrid } from "@/components/data-display/ResponsiveDataGrid";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { ErrorState } from "@/components/feedback/ErrorState";
import { SkeletonTable } from "@/components/feedback/SkeletonTable";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";

export interface ReportesOperativosData {
  ventasResumen: {
    totalPedidos: number;
    facturados: number;
    separados: number;
    pendientes: number;
    proformas: number;
    liberados: number;
    anulados: number;
    montoTotalUsd: number;
    montoTotalPen: number;
    adelantoSeparacionesUsd?: number;
    utilidadNetaUsd?: number;
    margenPromedioPct?: number;
  };
  inventarioResumen: {
    totalSkusConStock: number;
    totalUnidadesFisicas: number;
    totalUnidadesReservadas: number;
    totalUnidadesDisponibles: number;
    skusStockBajo: number;
    valorInventarioUsd?: number;
  };
  creditosResumen: {
    totalPorCobrarUsd: number;
    saldoSeparacionesUsd?: number;
    clientesMorosos: number;
    clientesBloqueados: number;
  };
  ventasPorSede: Array<{
    almacen_id: string;
    nombre: string;
    pedidos: number;
    total_usd: number;
    total_pen: number;
  }>;
}

export function ReportesClient({
  contextoInicial,
  dataInicial,
  errorInicial,
}: {
  contextoInicial: ContextoOperativoDTO;
  dataInicial: ReportesOperativosData | null;
  errorInicial: string | null;
}) {
  const esAdmin = contextoInicial.perfil.rol === "ADMIN";
  const esAlmacenero = contextoInicial.perfil.rol === "ALMACENERO";

  const [almacenInput, setAlmacenInput] = useState<string>("");
  const [fechaDesdeInput, setFechaDesdeInput] = useState<string>("");
  const [fechaHastaInput, setFechaHastaInput] = useState<string>("");

  const [filtros, setFiltros] = useState<{
    almacenId?: string | null;
    fechaDesde?: string;
    fechaHasta?: string;
  }>({});

  const esInicial =
    !filtros.almacenId && !filtros.fechaDesde && !filtros.fechaHasta;

  const { data, isLoading, isFetching, error, refetch } = useQuery({
    queryKey: ["reportes-operativos", filtros],
    queryFn: async () => {
      const res = await listarReportesOperativosAction({
        almacenId: filtros.almacenId || null,
        fechaDesde: filtros.fechaDesde || undefined,
        fechaHasta: filtros.fechaHasta || undefined,
      });
      if (!res.ok) throw new Error(res.error.mensajeUsuario);
      return res.datos;
    },
    initialData:
      esInicial && dataInicial && !errorInicial ? dataInicial : undefined,
    staleTime: 30_000,
  });

  const aplicarFiltros = (e: React.FormEvent) => {
    e.preventDefault();
    setFiltros({
      almacenId: almacenInput || null,
      fechaDesde: fechaDesdeInput || undefined,
      fechaHasta: fechaHastaInput || undefined,
    });
  };

  const limpiarFiltros = () => {
    setAlmacenInput("");
    setFechaDesdeInput("");
    setFechaHastaInput("");
    setFiltros({});
  };

  const columnsSede: ColumnDef<
    ReportesOperativosData["ventasPorSede"][number],
    unknown
  >[] = [
    {
      accessorKey: "nombre",
      header: "Sede / Almacen",
      cell: ({ row }) => (
        <span className="font-semibold text-[var(--text-primary)]">
          {row.original.nombre}
        </span>
      ),
    },
    {
      accessorKey: "pedidos",
      header: "Pedidos Activos",
      cell: ({ row }) => (
        <Badge variant="steel" className="font-tabular">
          {row.original.pedidos}
        </Badge>
      ),
    },
    {
      accessorKey: "total_usd",
      header: "Monto Total USD",
      cell: ({ row }) => (
        <span className="font-tabular font-bold text-[var(--text-primary)]">
          ${row.original.total_usd.toFixed(2)}
        </span>
      ),
    },
    {
      accessorKey: "total_pen",
      header: "Equivalente PEN",
      cell: ({ row }) => (
        <span className="font-tabular text-[var(--text-secondary)]">
          S/ {row.original.total_pen.toFixed(2)}
        </span>
      ),
    },
  ];

  const errorActual = error
    ? error.message
    : errorInicial && esInicial
      ? errorInicial
      : null;

  return (
    <div className="space-y-5">
      <div>
        <p className="text-xs font-semibold uppercase tracking-wider text-[var(--brand-crimson)]">
          Control Gerencial y Operativo
        </p>
        <h1 className="text-xl font-bold tracking-tight text-[var(--text-primary)] sm:text-2xl">
          {esAlmacenero ? "Reporte de Situacion de Inventario" : "Reportes Operativos"}
        </h1>
        <p className="text-sm text-[var(--text-secondary)]">
          {esAlmacenero
            ? "Resumen en tiempo real del stock fisico, reservado, disponible y alertas de reposicion por sede."
            : "Resumen en tiempo real de ventas (excluye borradores; separaciones suman adelanto), situacion de inventario por sede y cartera por cobrar."}
        </p>
      </div>

      <Card>
        <CardContent className="pt-4">
          <form
            onSubmit={aplicarFiltros}
            className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4"
          >
            <div className="space-y-1">
              <label
                htmlFor="rep-almacen"
                className="text-xs font-semibold text-[var(--text-secondary)]"
              >
                Sede
              </label>
              <Select
                id="rep-almacen"
                value={almacenInput}
                onChange={(e) => setAlmacenInput(e.target.value)}
              >
                <option value="">Todas las sedes</option>
                {contextoInicial.almacenesAutorizados.map((alm) => (
                  <option key={alm.id} value={alm.id}>
                    {alm.codigo_tienda} - {alm.nombre}
                  </option>
                ))}
              </Select>
            </div>

            <div className="space-y-1">
              <label
                htmlFor="rep-desde"
                className="text-xs font-semibold text-[var(--text-secondary)]"
              >
                Desde
              </label>
              <Input
                id="rep-desde"
                type="date"
                value={fechaDesdeInput}
                onChange={(e) => setFechaDesdeInput(e.target.value)}
              />
            </div>

            <div className="space-y-1">
              <label
                htmlFor="rep-hasta"
                className="text-xs font-semibold text-[var(--text-secondary)]"
              >
                Hasta
              </label>
              <Input
                id="rep-hasta"
                type="date"
                value={fechaHastaInput}
                onChange={(e) => setFechaHastaInput(e.target.value)}
              />
            </div>

            <div className="flex items-end gap-2">
              <Button
                type="submit"
                variant="primary"
                loading={isFetching}
                className="flex-1"
              >
                <Search className="h-4 w-4" aria-hidden="true" />
                <span>Generar</span>
              </Button>
              <Button
                type="button"
                variant="outline"
                onClick={limpiarFiltros}
                aria-label="Restablecer filtros"
              >
                <RotateCcw className="h-4 w-4" aria-hidden="true" />
              </Button>
            </div>
          </form>
        </CardContent>
      </Card>

      {isLoading ? (
        <SkeletonTable rows={4} columns={4} label="Calculando reportes operativos..." />
      ) : errorActual ? (
        <ErrorState
          title="No se pudo generar el reporte operativo"
          message={errorActual}
          onRetry={() => refetch()}
        />
      ) : data ? (
        <>
          {/* Bloque Ventas y Cartera (oculto para ALMACENERO) */}
          {!esAlmacenero ? (
            <section className="space-y-3" aria-labelledby="rep-ventas-title">
              <h2
                id="rep-ventas-title"
                className="text-sm font-bold uppercase tracking-wider text-[var(--text-secondary)]"
              >
                Resumen Comercial y Comprobantes
              </h2>
              <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
                <Card>
                  <CardContent className="p-4">
                    <p className="text-xs text-[var(--text-secondary)]">
                      Total Pedidos
                    </p>
                    <p className="mt-1 font-tabular text-2xl font-bold">
                      {data.ventasResumen.totalPedidos}
                    </p>
                    <p className="mt-1 font-tabular text-xs text-[var(--text-secondary)]">
                      Fact.: {data.ventasResumen.facturados} | Sep.:{" "}
                      {data.ventasResumen.separados} | Pend.:{" "}
                      {data.ventasResumen.pendientes}
                    </p>
                    <p className="mt-0.5 font-tabular text-[11px] text-[var(--text-secondary)]">
                      Prof.: {data.ventasResumen.proformas} | Lib.:{" "}
                      {data.ventasResumen.liberados} | Anul.:{" "}
                      {data.ventasResumen.anulados}
                    </p>
                  </CardContent>
                </Card>

                <Card>
                  <CardContent className="p-4">
                    <p className="text-xs text-[var(--text-secondary)]">
                      Monto Ventas USD
                    </p>
                    <p className="mt-1 font-tabular text-2xl font-bold text-[var(--brand-steel)]">
                      ${data.ventasResumen.montoTotalUsd.toFixed(2)}
                    </p>
                    <p className="mt-1 font-tabular text-xs text-[var(--text-secondary)]">
                      Ref: S/ {data.ventasResumen.montoTotalPen.toFixed(2)}
                      {(data.ventasResumen.adelantoSeparacionesUsd ?? 0) > 0
                        ? ` · Adelantos sep.: $${(data.ventasResumen.adelantoSeparacionesUsd ?? 0).toFixed(2)}`
                        : ""}
                    </p>
                  </CardContent>
                </Card>

                {esAdmin && data.ventasResumen.utilidadNetaUsd !== undefined ? (
                  <Card>
                    <CardContent className="p-4">
                      <p className="text-xs text-[var(--brand-crimson)] font-semibold">
                        Utilidad Neta USD (Admin)
                      </p>
                      <p className="mt-1 font-tabular text-2xl font-bold text-[var(--status-success-fg)]">
                        ${data.ventasResumen.utilidadNetaUsd.toFixed(2)}
                      </p>
                      <p className="mt-1 font-tabular text-xs text-[var(--text-secondary)]">
                        Margen prom.:{" "}
                        {(data.ventasResumen.margenPromedioPct ?? 0).toFixed(2)}%
                      </p>
                    </CardContent>
                  </Card>
                ) : null}

                <Card>
                  <CardContent className="p-4">
                    <p className="text-xs text-[var(--text-secondary)]">
                      Cartera por Cobrar
                    </p>
                    <p className="mt-1 font-tabular text-2xl font-bold text-[var(--status-warning-fg)]">
                      ${data.creditosResumen.totalPorCobrarUsd.toFixed(2)}
                    </p>
                    <p className="mt-1 font-tabular text-xs text-[var(--text-secondary)]">
                      Morosos: {data.creditosResumen.clientesMorosos} | Bloq.:{" "}
                      {data.creditosResumen.clientesBloqueados}
                      {(data.creditosResumen.saldoSeparacionesUsd ?? 0) > 0
                        ? ` · Saldo sep.: $${(data.creditosResumen.saldoSeparacionesUsd ?? 0).toFixed(2)}`
                        : ""}
                    </p>
                  </CardContent>
                </Card>
              </div>
            </section>
          ) : null}

          {/* Bloque Inventario */}
          <section className="space-y-3" aria-labelledby="rep-inv-title">
            <h2
              id="rep-inv-title"
              className="text-sm font-bold uppercase tracking-wider text-[var(--text-secondary)]"
            >
              Situacion de Inventario
            </h2>
            <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
              <Card>
                <CardContent className="p-4">
                  <p className="text-xs text-[var(--text-secondary)]">
                    SKUs con Stock
                  </p>
                  <p className="mt-1 font-tabular text-xl font-bold">
                    {data.inventarioResumen.totalSkusConStock}
                  </p>
                </CardContent>
              </Card>
              <Card>
                <CardContent className="p-4">
                  <p className="text-xs text-[var(--text-secondary)]">
                    Unidades Fisicas
                  </p>
                  <p className="mt-1 font-tabular text-xl font-bold">
                    {data.inventarioResumen.totalUnidadesFisicas}
                  </p>
                </CardContent>
              </Card>
              <Card>
                <CardContent className="p-4">
                  <p className="text-xs text-[var(--text-secondary)]">
                    Reservadas
                  </p>
                  <p className="mt-1 font-tabular text-xl font-bold text-[var(--status-warning-fg)]">
                    {data.inventarioResumen.totalUnidadesReservadas}
                  </p>
                </CardContent>
              </Card>
              <Card>
                <CardContent className="p-4">
                  <p className="text-xs text-[var(--text-secondary)]">
                    Disponibles
                  </p>
                  <p className="mt-1 font-tabular text-xl font-bold text-[var(--status-success-fg)]">
                    {data.inventarioResumen.totalUnidadesDisponibles}
                  </p>
                </CardContent>
              </Card>
              <Card>
                <CardContent className="p-4">
                  <p className="text-xs text-[var(--text-secondary)]">
                    {esAdmin &&
                    data.inventarioResumen.valorInventarioUsd !== undefined
                      ? "Valorizado USD (Admin)"
                      : "SKUs Stock Bajo (<=4)"}
                  </p>
                  <p className="mt-1 font-tabular text-xl font-bold text-[var(--brand-steel)]">
                    {esAdmin &&
                    data.inventarioResumen.valorInventarioUsd !== undefined
                      ? `$${data.inventarioResumen.valorInventarioUsd.toFixed(2)}`
                      : data.inventarioResumen.skusStockBajo}
                  </p>
                  {esAdmin &&
                  data.inventarioResumen.valorInventarioUsd !== undefined ? (
                    <p className="mt-0.5 font-tabular text-xs text-[var(--text-secondary)]">
                      Stock bajo: {data.inventarioResumen.skusStockBajo} SKUs
                    </p>
                  ) : null}
                </CardContent>
              </Card>
            </div>
          </section>

          {/* Desglose por Sede (oculto para ALMACENERO) */}
          {!esAlmacenero ? (
            <Card>
              <CardHeader>
                <div className="flex items-center gap-2">
                  <BarChart3
                    className="h-4 w-4 text-[var(--brand-crimson)]"
                    aria-hidden="true"
                  />
                  <CardTitle className="text-base">
                    Desglose de Ventas por Sede
                  </CardTitle>
                </div>
                <CardDescription>
                  Facturados (total) y separaciones (adelanto) agrupados por tienda o almacen. Excluye borradores, anulados y rechazados.
                </CardDescription>
              </CardHeader>
              <CardContent>
                <ResponsiveDataGrid
                  data={data.ventasPorSede}
                  columns={columnsSede}
                  getRowId={(row) => row.almacen_id}
                  empty={{
                    title: "Sin movimientos comerciales en el periodo",
                    description:
                      "No hay pedidos registrados para el rango de fechas y sede seleccionados.",
                  }}
                  renderMobileCard={(row) => (
                    <div className="flex items-center justify-between gap-2">
                      <div>
                        <p className="text-sm font-semibold">{row.nombre}</p>
                        <p className="font-tabular text-xs text-[var(--text-secondary)]">
                          {row.pedidos} pedidos
                        </p>
                      </div>
                      <div className="text-right font-tabular">
                        <p className="text-sm font-bold">
                          ${row.total_usd.toFixed(2)}
                        </p>
                        <p className="text-xs text-[var(--text-secondary)]">
                          S/ {row.total_pen.toFixed(2)}
                        </p>
                      </div>
                    </div>
                  )}
                />
              </CardContent>
            </Card>
          ) : null}
        </>
      ) : null}
    </div>
  );
}
