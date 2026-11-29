"use client";

import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import type { ColumnDef } from "@tanstack/react-table";
import { FileDown, RotateCcw, Search } from "lucide-react";
import {
  listarKardexAction,
  type KardexEnriquecidoDTO,
} from "@/features/almacen-zonas/actions";
import { queryKeys } from "@/lib/query-keys";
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
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";

export interface ProductoFiltroOption {
  id: string;
  codigo: string;
  descripcion: string;
  marca: string;
}

const TIPOS_MOVIMIENTO_KARDEX = [
  { value: "", label: "Todos los movimientos" },
  { value: "INGRESO_COMPRA", label: "Ingreso por Compra" },
  { value: "INGRESO_IMPORTACION", label: "Ingreso por Importacion" },
  { value: "INGRESO_TRASLADO", label: "Ingreso por Traslado" },
  { value: "INGRESO_AJUSTE", label: "Ingreso por Ajuste" },
  { value: "INGRESO_DEVOLUCION_NC", label: "Ingreso por Devolucion (NC)" },
  { value: "SALIDA_VENTA", label: "Salida por Venta" },
  { value: "SALIDA_SEPARACION", label: "Salida por Separacion" },
  { value: "INGRESO_LIBERACION_SEPARACION", label: "Ingreso por Liberacion / Cierre Sep." },
  { value: "SALIDA_TRASLADO", label: "Salida por Traslado" },
  { value: "SALIDA_AJUSTE", label: "Salida por Ajuste" },
  { value: "REVERSION_ANULACION", label: "Reversion por Anulacion" },
] as const;

interface KardexFilaTabla extends KardexEnriquecidoDTO {
  saldoInicial: number;
}

function formatearFechaHoraLima(iso: string): string {
  try {
    return new Intl.DateTimeFormat("es-PE", {
      timeZone: "America/Lima",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
    }).format(new Date(iso));
  } catch {
    return iso.slice(0, 16).replace("T", " ");
  }
}

function formatearDocumento(row: KardexEnriquecidoDTO): string {
  const m = row.movimiento;
  const nro = m.documento_serie
    ? `${m.documento_serie}-${m.documento_numero}`
    : m.documento_numero;
  return `${m.documento_tipo} ${nro}`.trim();
}

export function KardexClient({
  contextoInicial,
  productosIniciales,
  kardexInicial,
  errorInicial,
}: {
  contextoInicial: ContextoOperativoDTO;
  productosIniciales: ProductoFiltroOption[];
  kardexInicial: KardexEnriquecidoDTO[];
  errorInicial: string | null;
}) {
  const rol = contextoInicial.perfil.rol;
  const esAdmin = rol === "ADMIN";
  const accesoRestringido = rol === "VENDEDOR" || rol === "CLIENTE";

  const [almacenInput, setAlmacenInput] = useState<string>(
    contextoInicial.almacenActivo?.id ?? ""
  );
  const [productoInput, setProductoInput] = useState<string>("");
  const [tipoInput, setTipoInput] = useState<string>("");
  const [fechaDesdeInput, setFechaDesdeInput] = useState<string>("");
  const [fechaHastaInput, setFechaHastaInput] = useState<string>("");
  const [qInput, setQInput] = useState<string>("");

  const [filtrosAplicados, setFiltrosAplicados] = useState<{
    almacenId?: string;
    productoId?: string;
    tipoMovimiento?: string;
    fechaDesde?: string;
    fechaHasta?: string;
    q?: string;
  }>({
    almacenId: contextoInicial.almacenActivo?.id ?? undefined,
  });

  const esFiltroInicial =
    filtrosAplicados.almacenId ===
      (contextoInicial.almacenActivo?.id ?? undefined) &&
    !filtrosAplicados.productoId &&
    !filtrosAplicados.tipoMovimiento &&
    !filtrosAplicados.fechaDesde &&
    !filtrosAplicados.fechaHasta &&
    !filtrosAplicados.q;

  const {
    data: registros = [],
    isLoading,
    isFetching,
    error,
    refetch,
  } = useQuery({
    queryKey: queryKeys.kardex(filtrosAplicados),
    queryFn: async () => {
      const res = await listarKardexAction({
        almacenId: filtrosAplicados.almacenId || undefined,
        productoId: filtrosAplicados.productoId || undefined,
        tipoMovimiento: filtrosAplicados.tipoMovimiento || undefined,
        fechaDesde: filtrosAplicados.fechaDesde || undefined,
        fechaHasta: filtrosAplicados.fechaHasta || undefined,
        q: filtrosAplicados.q || undefined,
        limit: 200,
      });
      if (!res.ok) throw new Error(res.error.mensajeUsuario);
      return res.datos;
    },
    initialData:
      esFiltroInicial && !errorInicial ? kardexInicial : undefined,
    enabled: !accesoRestringido,
    staleTime: 20_000,
  });

  // Orden cronologico ascendente (fecha + correlativo) con calculo exacto de Saldo Inicial
  const filasCronologicas: KardexFilaTabla[] = useMemo(() => {
    const ordenados = [...registros].sort((a, b) => {
      const cmpFecha = a.movimiento.fecha_movimiento.localeCompare(
        b.movimiento.fecha_movimiento
      );
      if (cmpFecha !== 0) return cmpFecha;
      return a.movimiento.correlativo_kardex - b.movimiento.correlativo_kardex;
    });

    return ordenados.map((item) => {
      const saldoInicial =
        item.movimiento.saldo_cantidad -
        item.movimiento.cantidad_entrada +
        item.movimiento.cantidad_salida;
      return {
        ...item,
        saldoInicial,
      };
    });
  }, [registros]);

  const exportUrl = useMemo(() => {
    const sp = new URLSearchParams();
    if (filtrosAplicados.almacenId) {
      sp.set("almacenId", filtrosAplicados.almacenId);
    }
    if (filtrosAplicados.productoId) {
      sp.set("productoId", filtrosAplicados.productoId);
    }
    if (filtrosAplicados.tipoMovimiento) {
      sp.set("tipoMovimiento", filtrosAplicados.tipoMovimiento);
    }
    if (filtrosAplicados.fechaDesde) {
      sp.set("fechaDesde", filtrosAplicados.fechaDesde);
    }
    if (filtrosAplicados.fechaHasta) {
      sp.set("fechaHasta", filtrosAplicados.fechaHasta);
    }
    const qs = sp.toString();
    return qs
      ? `/api/excel/kardex/exportar?${qs}`
      : "/api/excel/kardex/exportar";
  }, [filtrosAplicados]);

  const aplicarFiltros = (e: React.FormEvent) => {
    e.preventDefault();
    setFiltrosAplicados({
      almacenId: almacenInput || undefined,
      productoId: productoInput || undefined,
      tipoMovimiento: tipoInput || undefined,
      fechaDesde: fechaDesdeInput || undefined,
      fechaHasta: fechaHastaInput || undefined,
      q: qInput.trim() || undefined,
    });
  };

  const limpiarFiltros = () => {
    const almDef = contextoInicial.almacenActivo?.id ?? "";
    setAlmacenInput(almDef);
    setProductoInput("");
    setTipoInput("");
    setFechaDesdeInput("");
    setFechaHastaInput("");
    setQInput("");
    setFiltrosAplicados({
      almacenId: almDef || undefined,
    });
  };

  const columns: ColumnDef<KardexFilaTabla, unknown>[] = [
    {
      accessorKey: "saldoInicial",
      header: "Cant. Inicial",
      cell: ({ row }) => (
        <span className="font-tabular font-semibold text-[var(--text-secondary)]">
          {row.original.saldoInicial}
        </span>
      ),
    },
    {
      id: "correlativo",
      accessorFn: (row) => row.movimiento.correlativo_kardex,
      header: "Nro. Mov.",
      cell: ({ row }) => (
        <span className="font-tabular font-bold text-[var(--text-primary)]">
          #{row.original.movimiento.correlativo_kardex}
        </span>
      ),
    },
    {
      id: "fecha",
      accessorFn: (row) => row.movimiento.fecha_movimiento,
      header: "Fecha",
      cell: ({ row }) => (
        <div className="space-y-0.5 whitespace-nowrap text-xs">
          <p className="font-tabular font-medium text-[var(--text-primary)]">
            {formatearFechaHoraLima(row.original.movimiento.fecha_movimiento)}
          </p>
          <p className="text-[11px] text-[var(--text-secondary)]">
            {row.original.almacenNombre ?? "-"}
            {row.original.zonaCodigo ? ` | Zona ${row.original.zonaCodigo}` : ""}
          </p>
        </div>
      ),
    },
    {
      id: "documento",
      header: "Documento",
      cell: ({ row }) => (
        <div className="space-y-1">
          <p className="font-tabular text-xs font-semibold text-[var(--text-primary)]">
            {formatearDocumento(row.original)}
          </p>
          <Badge variant="neutral">
            {row.original.movimiento.tipo_movimiento}
          </Badge>
        </div>
      ),
    },
    {
      id: "detalle",
      header: "Detalle",
      cell: ({ row }) => (
        <div className="min-w-[220px] space-y-0.5 text-xs">
          <p className="font-semibold text-[var(--text-primary)]">
            {row.original.producto
              ? `${row.original.producto.codigo} - ${row.original.producto.descripcion}`
              : row.original.movimiento.producto_id}
          </p>
          <p className="text-[var(--text-secondary)]">
            {row.original.movimiento.detalle_operacion}
          </p>
          {row.original.usuarioNombre ? (
            <p className="text-[11px] text-[var(--text-secondary)]">
              Resp.: {row.original.usuarioNombre}
            </p>
          ) : null}
        </div>
      ),
    },
    {
      id: "entrada",
      accessorFn: (row) => row.movimiento.cantidad_entrada,
      header: "Entrada",
      cell: ({ row }) =>
        row.original.movimiento.cantidad_entrada > 0 ? (
          <Badge variant="success" className="font-tabular">
            +{row.original.movimiento.cantidad_entrada}
          </Badge>
        ) : (
          <span className="font-tabular text-xs text-[var(--text-secondary)]">
            0
          </span>
        ),
    },
    {
      id: "salida",
      accessorFn: (row) => row.movimiento.cantidad_salida,
      header: "Salida",
      cell: ({ row }) =>
        row.original.movimiento.cantidad_salida > 0 ? (
          <Badge variant="danger" className="font-tabular">
            -{row.original.movimiento.cantidad_salida}
          </Badge>
        ) : (
          <span className="font-tabular text-xs text-[var(--text-secondary)]">
            0
          </span>
        ),
    },
    {
      id: "saldo",
      accessorFn: (row) => row.movimiento.saldo_cantidad,
      header: "Saldo",
      cell: ({ row }) => (
        <span className="font-tabular text-sm font-bold text-[var(--text-primary)]">
          {row.original.movimiento.saldo_cantidad}
        </span>
      ),
    },
    ...(esAdmin
      ? [
          {
            id: "costo_unitario_usd",
            header: "Costo Unit. USD",
            cell: ({ row }: { row: { original: KardexFilaTabla } }) => {
              const mov = row.original.movimiento;
              const costo =
                "costo_unitario_usd" in mov
                  ? Number(mov.costo_unitario_usd ?? 0)
                  : null;
              return (
                <span className="font-tabular text-xs font-semibold text-[var(--brand-steel)]">
                  {costo !== null ? `$${costo.toFixed(4)}` : "-"}
                </span>
              );
            },
          } satisfies ColumnDef<KardexFilaTabla, unknown>,
        ]
      : []),
  ];

  const errorActual = error
    ? {
        title: "No se pudo consultar el Kardex",
        message: error.message,
        onRetry: () => refetch(),
      }
    : errorInicial && esFiltroInicial
      ? {
          title: "Error inicial en Kardex",
          message: errorInicial,
          onRetry: () => refetch(),
        }
      : null;

  return (
    <div className="space-y-5">

      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wider text-[var(--brand-crimson)]">
            Almacen e Inventario
          </p>
          <h1 className="text-xl font-bold tracking-tight text-[var(--text-primary)] sm:text-2xl">
            Kardex Fisico Valorizado
          </h1>
          <p className="text-sm text-[var(--text-secondary)]">
            Bitacora inmutable cronologica de entradas, salidas y saldos por sede.
          </p>
        </div>

        {!accesoRestringido ? (
          <a
            href={exportUrl}
            className="inline-flex min-h-11 items-center justify-center gap-2 rounded-[var(--radius-control)] border border-[var(--border-control)] bg-[var(--bg-surface)] px-4 py-2 text-sm font-semibold text-[var(--text-primary)] shadow-xs transition-colors hover:bg-[var(--bg-muted)]"
          >
            <FileDown className="h-4 w-4 text-[var(--brand-crimson)]" aria-hidden="true" />
            <span>Exportar Excel</span>
          </a>
        ) : null}
      </div>

      {accesoRestringido ? (
        <Card>
          <CardContent className="py-8 text-center">
            <p className="text-sm font-semibold text-[var(--status-warning-fg)]">
              Su rol ({rol}) no tiene acceso a la consulta de Kardex. Utilice Stock Global para revisar disponibilidad comercial.
            </p>
          </CardContent>
        </Card>
      ) : (
        <>
          <Card>
            <CardHeader className="pb-3">
              <CardTitle className="text-base">Filtros de Kardex</CardTitle>
              <CardDescription>
                Filtre por almacen, SKU/descripcion, tipo de movimiento y rango de fechas.
              </CardDescription>
            </CardHeader>
            <CardContent>
              <form
                onSubmit={aplicarFiltros}
                className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-6"
              >
                <div className="space-y-1">
                  <label
                    htmlFor="kardex-almacen"
                    className="text-xs font-semibold text-[var(--text-secondary)]"
                  >
                    Almacen
                  </label>
                  <Select
                    id="kardex-almacen"
                    value={almacenInput}
                    onChange={(e) => setAlmacenInput(e.target.value)}
                  >
                    {esAdmin || rol === "CAJA_CREDITOS" ? (
                      <option value="">Todos los almacenes</option>
                    ) : null}
                    {contextoInicial.almacenesAutorizados.map((alm) => (
                      <option key={alm.id} value={alm.id}>
                        {alm.codigo_tienda} - {alm.nombre}
                      </option>
                    ))}
                  </Select>
                </div>

                <div className="space-y-1">
                  <label
                    htmlFor="kardex-producto"
                    className="text-xs font-semibold text-[var(--text-secondary)]"
                  >
                    Producto especifico
                  </label>
                  <Select
                    id="kardex-producto"
                    value={productoInput}
                    onChange={(e) => setProductoInput(e.target.value)}
                  >
                    <option value="">Todos los productos</option>
                    {productosIniciales.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.codigo} - {p.descripcion}
                      </option>
                    ))}
                  </Select>
                </div>

                <div className="space-y-1">
                  <label
                    htmlFor="kardex-tipo"
                    className="text-xs font-semibold text-[var(--text-secondary)]"
                  >
                    Tipo de Movimiento
                  </label>
                  <Select
                    id="kardex-tipo"
                    value={tipoInput}
                    onChange={(e) => setTipoInput(e.target.value)}
                  >
                    {TIPOS_MOVIMIENTO_KARDEX.map((t) => (
                      <option key={t.value} value={t.value}>
                        {t.label}
                      </option>
                    ))}
                  </Select>
                </div>

                <div className="space-y-1">
                  <label
                    htmlFor="kardex-desde"
                    className="text-xs font-semibold text-[var(--text-secondary)]"
                  >
                    Desde
                  </label>
                  <Input
                    id="kardex-desde"
                    type="date"
                    value={fechaDesdeInput}
                    onChange={(e) => setFechaDesdeInput(e.target.value)}
                  />
                </div>

                <div className="space-y-1">
                  <label
                    htmlFor="kardex-hasta"
                    className="text-xs font-semibold text-[var(--text-secondary)]"
                  >
                    Hasta
                  </label>
                  <Input
                    id="kardex-hasta"
                    type="date"
                    value={fechaHastaInput}
                    onChange={(e) => setFechaHastaInput(e.target.value)}
                  />
                </div>

                <div className="space-y-1">
                  <label
                    htmlFor="kardex-q"
                    className="text-xs font-semibold text-[var(--text-secondary)]"
                  >
                    Codigo / Descripcion / Doc.
                  </label>
                  <Input
                    id="kardex-q"
                    value={qInput}
                    onChange={(e) => setQInput(e.target.value)}
                    placeholder="Ej: 22600109, GRT, MAKITA..."
                  />
                </div>

                <div className="flex flex-wrap items-center gap-2 sm:col-span-2 lg:col-span-6">
                  <Button type="submit" variant="primary" loading={isFetching}>
                    <Search className="h-4 w-4" aria-hidden="true" />
                    <span>Consultar Kardex</span>
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    onClick={limpiarFiltros}
                  >
                    <RotateCcw className="h-4 w-4" aria-hidden="true" />
                    <span>Restablecer</span>
                  </Button>
                  <span className="ml-auto text-xs font-medium text-[var(--text-secondary)]">
                    {filasCronologicas.length} movimientos en orden cronologico
                  </span>
                </div>
              </form>
            </CardContent>
          </Card>

          <ResponsiveDataGrid
            data={filasCronologicas}
            columns={columns}
            getRowId={(row) => row.movimiento.id}
            isLoading={isLoading}
            loadingLabel="Cargando movimientos de Kardex..."
            error={errorActual}
            empty={{
              title: "Sin movimientos de Kardex para estos filtros",
              description:
                "Ajuste el rango de fechas, almacen o termino de busqueda para ver registros.",
              actionLabel: "Limpiar filtros",
              onAction: limpiarFiltros,
            }}
            caption="Movimientos cronologicos de Kardex"
            renderMobileCard={(row) => (
              <div className="space-y-2.5">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <p className="font-tabular text-xs font-bold text-[var(--text-primary)]">
                      Nro. Mov. #{row.movimiento.correlativo_kardex}
                    </p>
                    <p className="text-xs text-[var(--text-secondary)]">
                      {formatearFechaHoraLima(row.movimiento.fecha_movimiento)}
                    </p>
                  </div>
                  <Badge variant="neutral">
                    {row.movimiento.tipo_movimiento}
                  </Badge>
                </div>

                <div className="space-y-0.5">
                  <p className="text-sm font-semibold text-[var(--text-primary)]">
                    {row.producto
                      ? `${row.producto.codigo} - ${row.producto.descripcion}`
                      : row.movimiento.producto_id}
                  </p>
                  <p className="text-xs text-[var(--text-secondary)]">
                    {formatearDocumento(row)} | {row.movimiento.detalle_operacion}
                  </p>
                </div>

                <div className="grid grid-cols-4 gap-2 rounded-[var(--radius-control)] bg-[var(--bg-muted)] p-2.5 text-center font-tabular text-xs">
                  <div>
                    <span className="block text-[10px] text-[var(--text-secondary)]">
                      Cant. Inicial
                    </span>
                    <span className="font-semibold">{row.saldoInicial}</span>
                  </div>
                  <div>
                    <span className="block text-[10px] text-[var(--text-secondary)]">
                      Entrada
                    </span>
                    <span className="font-bold text-[var(--status-success-fg)]">
                      +{row.movimiento.cantidad_entrada}
                    </span>
                  </div>
                  <div>
                    <span className="block text-[10px] text-[var(--text-secondary)]">
                      Salida
                    </span>
                    <span className="font-bold text-[var(--status-danger-fg)]">
                      -{row.movimiento.cantidad_salida}
                    </span>
                  </div>
                  <div>
                    <span className="block text-[10px] text-[var(--text-secondary)]">
                      Saldo
                    </span>
                    <span className="font-bold text-[var(--text-primary)]">
                      {row.movimiento.saldo_cantidad}
                    </span>
                  </div>
                </div>

                {esAdmin && "costo_unitario_usd" in row.movimiento ? (
                  <p className="font-tabular text-xs font-semibold text-[var(--brand-steel)]">
                    Costo Unit. USD: $
                    {Number(row.movimiento.costo_unitario_usd ?? 0).toFixed(4)}
                  </p>
                ) : null}
              </div>
            )}
          />
        </>
      )}
    </div>
  );
}
