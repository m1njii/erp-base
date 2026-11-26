"use client";

import { useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import type { ColumnDef } from "@tanstack/react-table";
import {
  AlertTriangle,
  ArrowRightLeft,
  CheckCircle2,
  Grid2x2,
  RotateCcw,
  Search,
} from "lucide-react";
import {
  ejecutarMovimientoAlmacenAction,
  listarStockPorZonasAction,
  type StockZonaDetalleDTO,
  type ZonaAlmacenDTO,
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
import { Dialog } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import {
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
} from "@/components/ui/tabs";
import { cn } from "@/components/ui/cn";
import { AlmacenSubnav } from "../../_components/AlmacenSubnav";

export interface StockZonasData {
  almacenId: string | null;
  zonas: ZonaAlmacenDTO[];
  items: StockZonaDetalleDTO[];
  resumenInvariante: {
    totalEnZonas: number;
    totalEnAlmacen: number;
    cuadraExacto: boolean;
  };
}

export function ZonificacionClient({
  contextoInicial,
  dataInicial,
  errorInicial,
}: {
  contextoInicial: ContextoOperativoDTO;
  dataInicial: StockZonasData | null;
  errorInicial: string | null;
}) {
  const queryClient = useQueryClient();
  const rol = contextoInicial.perfil.rol;
  const puedeMoverZonas = rol === "ADMIN" || rol === "ALMACENERO";
  const accesoRestringido = rol === "CAJA_CREDITOS" || rol === "CLIENTE";

  const [almacenId, setAlmacenId] = useState<string>(
    contextoInicial.almacenActivo?.id ??
      contextoInicial.almacenesAutorizados[0]?.id ??
      ""
  );
  const [qInput, setQInput] = useState<string>("");
  const [qAplicada, setQAplicada] = useState<string>("");
  const [zonaFiltro, setZonaFiltro] = useState<string>("");
  const [tabActivo, setTabActivo] = useState<string>("racks");

  // Modal Traslado Interno
  const [modalAbierto, setModalAbierto] = useState(false);
  const [productoSelId, setProductoSelId] = useState<string>("");
  const [zonaOrigenSelId, setZonaOrigenSelId] = useState<string>("");
  const [zonaDestinoSelId, setZonaDestinoSelId] = useState<string>("");
  const [cantidadTraslado, setCantidadTraslado] = useState<string>("1");
  const [motivoTraslado, setMotivoTraslado] = useState<string>("");
  const [enviandoTraslado, setEnviandoTraslado] = useState(false);
  const [errorTraslado, setErrorTraslado] = useState<string | null>(null);
  const [mensajeOk, setMensajeOk] = useState<string | null>(null);

  const esInicial =
    almacenId === (contextoInicial.almacenActivo?.id ?? "") &&
    qAplicada === "";

  const {
    data,
    isLoading,
    isFetching,
    error,
    refetch,
  } = useQuery({
    queryKey: queryKeys.stockZonas(almacenId, qAplicada || undefined),
    queryFn: async () => {
      const res = await listarStockPorZonasAction(almacenId, qAplicada);
      if (!res.ok) throw new Error(res.error.mensajeUsuario);
      return res.datos;
    },
    initialData:
      esInicial && dataInicial && !errorInicial ? dataInicial : undefined,
    enabled: Boolean(almacenId) && !accesoRestringido,
    staleTime: 20_000,
  });

  const zonas = data?.zonas ?? [];
  const items = data?.items ?? [];
  const invariante = data?.resumenInvariante;

  const itemsVisibles = useMemo(() => {
    if (!zonaFiltro) return items;
    return items.filter((it) => it.zona_id === zonaFiltro);
  }, [items, zonaFiltro]);

  const itemsConDisponible = useMemo(
    () => items.filter((it) => it.cantidad_disponible > 0),
    [items]
  );

  const abrirModalTraslado = (preset?: StockZonaDetalleDTO) => {
    setErrorTraslado(null);
    if (preset) {
      setProductoSelId(preset.producto_id);
      setZonaOrigenSelId(preset.zona_id);
      const otraZona = zonas.find((z) => z.id !== preset.zona_id);
      setZonaDestinoSelId(otraZona?.id ?? "");
      setCantidadTraslado(String(Math.min(1, preset.cantidad_disponible)));
    } else {
      const primero = itemsConDisponible[0];
      setProductoSelId(primero?.producto_id ?? "");
      setZonaOrigenSelId(primero?.zona_id ?? zonas[0]?.id ?? "");
      const otraZona = zonas.find(
        (z) => z.id !== (primero?.zona_id ?? zonas[0]?.id)
      );
      setZonaDestinoSelId(otraZona?.id ?? "");
      setCantidadTraslado("1");
    }
    setMotivoTraslado("");
    setModalAbierto(true);
  };

  const stockOrigenSeleccionado = useMemo(() => {
    return (
      items.find(
        (it) =>
          it.producto_id === productoSelId && it.zona_id === zonaOrigenSelId
      )?.cantidad_disponible ?? 0
    );
  }, [items, productoSelId, zonaOrigenSelId]);

  const ejecutarTrasladoInterno = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorTraslado(null);

    const qty = Number.parseInt(cantidadTraslado, 10);
    if (!productoSelId || !zonaOrigenSelId || !zonaDestinoSelId) {
      setErrorTraslado("Seleccione producto, zona origen y zona destino.");
      return;
    }
    if (zonaOrigenSelId === zonaDestinoSelId) {
      setErrorTraslado("La zona destino debe ser diferente a la zona origen.");
      return;
    }
    if (!Number.isFinite(qty) || qty <= 0) {
      setErrorTraslado("Ingrese una cantidad valida mayor a 0.");
      return;
    }
    if (qty > stockOrigenSeleccionado) {
      setErrorTraslado(
        `Solo hay ${stockOrigenSeleccionado} unidades disponibles en la zona origen.`
      );
      return;
    }
    if (motivoTraslado.trim().length < 3) {
      setErrorTraslado("Indique el motivo del reacomodo (minimo 3 caracteres).");
      return;
    }

    setEnviandoTraslado(true);
    try {
      const res = await ejecutarMovimientoAlmacenAction({
        tipoOperacion: "TRASLADO_INTERNO_ZONA",
        empresaId: contextoInicial.empresa.id,
        almacenOrigenId: almacenId,
        almacenDestinoId: null,
        motivo: motivoTraslado.trim(),
        documentoSoporte: "TRASLADO-INTERNO",
        items: [
          {
            productoId: productoSelId,
            zonaOrigenId: zonaOrigenSelId,
            zonaDestinoId: zonaDestinoSelId,
            cantidad: qty,
            costoUnitarioUsd: 0,
          },
        ],
      });

      if (!res.ok) {
        setErrorTraslado(res.error.mensajeUsuario);
        return;
      }

      const zOrigCod =
        zonas.find((z) => z.id === zonaOrigenSelId)?.codigo_zona ?? "Origen";
      const zDestCod =
        zonas.find((z) => z.id === zonaDestinoSelId)?.codigo_zona ?? "Destino";

      setMensajeOk(
        `Traslado interno completado: ${qty} und. movidas de ${zOrigCod} hacia ${zDestCod}.`
      );
      setModalAbierto(false);
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: queryKeys.stockZonas() }),
        queryClient.invalidateQueries({ queryKey: queryKeys.stockGlobal() }),
      ]);
    } finally {
      setEnviandoTraslado(false);
    }
  };

  const columns: ColumnDef<StockZonaDetalleDTO, unknown>[] = [
    {
      accessorKey: "codigo_zona",
      header: "Zona / Rack",
      cell: ({ row }) => (
        <div className="flex items-center gap-1.5">
          <Badge variant={row.original.es_zona_defecto ? "steel" : "neutral"}>
            {row.original.codigo_zona}
          </Badge>
        </div>
      ),
    },
    {
      accessorKey: "producto_codigo",
      header: "SKU / Producto",
      cell: ({ row }) => (
        <div className="min-w-[210px] space-y-0.5">
          <p className="font-semibold text-[var(--text-primary)]">
            {row.original.producto_descripcion}
          </p>
          <p className="text-xs text-[var(--text-secondary)]">
            <span className="font-tabular font-bold text-[var(--text-primary)]">
              {row.original.producto_codigo}
            </span>{" "}
            | {row.original.producto_marca}
            {row.original.producto_medida
              ? ` | ${row.original.producto_medida}`
              : ""}
          </p>
        </div>
      ),
    },
    {
      accessorKey: "cantidad_fisica",
      header: "Fisico",
      cell: ({ row }) => (
        <span className="font-tabular font-semibold">
          {row.original.cantidad_fisica}
        </span>
      ),
    },
    {
      accessorKey: "cantidad_reservada",
      header: "Reservado",
      cell: ({ row }) => (
        <span className="font-tabular text-[var(--text-secondary)]">
          {row.original.cantidad_reservada}
        </span>
      ),
    },
    {
      accessorKey: "cantidad_disponible",
      header: "Disponible",
      cell: ({ row }) => (
        <Badge
          variant={row.original.cantidad_disponible > 0 ? "success" : "warning"}
          className="font-tabular"
        >
          {row.original.cantidad_disponible} und.
        </Badge>
      ),
    },
    ...(puedeMoverZonas
      ? [
          {
            id: "acciones",
            header: "Acciones",
            cell: ({
              row,
            }: {
              row: { original: StockZonaDetalleDTO };
            }) => (
              <Button
                variant="outline"
                size="sm"
                disabled={
                  row.original.cantidad_disponible <= 0 || zonas.length < 2
                }
                onClick={() => abrirModalTraslado(row.original)}
              >
                <ArrowRightLeft className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Mover</span>
              </Button>
            ),
          } satisfies ColumnDef<StockZonaDetalleDTO, unknown>,
        ]
      : []),
  ];

  const errorActual = error
    ? {
        title: "No se pudo cargar la zonificacion",
        message: error.message,
        onRetry: () => refetch(),
      }
    : errorInicial && esInicial
      ? {
          title: "Error inicial de zonificacion",
          message: errorInicial,
          onRetry: () => refetch(),
        }
      : null;

  return (
    <div className="space-y-5">
      <AlmacenSubnav />

      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wider text-[var(--brand-crimson)]">
            Almacen e Inventario
          </p>
          <h1 className="text-xl font-bold tracking-tight text-[var(--text-primary)] sm:text-2xl">
            Zonificacion y Racks
          </h1>
          <p className="text-sm text-[var(--text-secondary)]">
            Ubicacion fisica por racks (RECEP-01, D12, A15, A24, A28, F32), cuadre de invariante y reacomodo interno.
          </p>
        </div>

        {puedeMoverZonas && !accesoRestringido ? (
          <Button
            variant="brand"
            disabled={zonas.length < 2 || itemsConDisponible.length === 0}
            onClick={() => abrirModalTraslado()}
          >
            <ArrowRightLeft className="h-4 w-4" aria-hidden="true" />
            <span>Traslado Interno entre Zonas</span>
          </Button>
        ) : null}
      </div>

      {mensajeOk ? (
        <div
          role="status"
          className="flex flex-wrap items-center justify-between gap-2 rounded-[var(--radius-control)] border border-[var(--status-success-border)] bg-[var(--status-success-bg)] px-4 py-3 text-sm font-medium text-[var(--status-success-fg)]"
        >
          <span className="flex items-center gap-2">
            <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>{mensajeOk}</span>
          </span>
          <button
            type="button"
            onClick={() => setMensajeOk(null)}
            className="text-xs font-bold underline cursor-pointer"
          >
            Ocultar
          </button>
        </div>
      ) : null}

      {accesoRestringido ? (
        <Card>
          <CardContent className="py-8 text-center">
            <p className="text-sm font-semibold text-[var(--status-warning-fg)]">
              Su rol ({rol}) no opera ubicaciones fisicas por racks.
            </p>
          </CardContent>
        </Card>
      ) : (
        <>
          {/* Selector de Sede + Buscador + Verificador de Invariante */}
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
            <Card className="lg:col-span-7">
              <CardHeader className="pb-3">
                <CardTitle className="text-base">
                  Sede y Filtro de Ubicaciones
                </CardTitle>
              </CardHeader>
              <CardContent>
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    setQAplicada(qInput.trim());
                  }}
                  className="grid grid-cols-1 gap-3 sm:grid-cols-3"
                >
                  <div className="space-y-1">
                    <label
                      htmlFor="zona-almacen"
                      className="text-xs font-semibold text-[var(--text-secondary)]"
                    >
                      Almacen
                    </label>
                    <Select
                      id="zona-almacen"
                      value={almacenId}
                      onChange={(e) => {
                        setAlmacenId(e.target.value);
                        setZonaFiltro("");
                      }}
                    >
                      {contextoInicial.almacenesAutorizados.map((alm) => (
                        <option key={alm.id} value={alm.id}>
                          {alm.codigo_tienda} - {alm.nombre}
                        </option>
                      ))}
                    </Select>
                  </div>

                  <div className="space-y-1">
                    <label
                      htmlFor="zona-q"
                      className="text-xs font-semibold text-[var(--text-secondary)]"
                    >
                      Buscar SKU, marca o zona
                    </label>
                    <Input
                      id="zona-q"
                      value={qInput}
                      onChange={(e) => setQInput(e.target.value)}
                      placeholder="Ej: A15, 22600109, BOSCH..."
                    />
                  </div>

                  <div className="flex items-end gap-2">
                    <Button type="submit" variant="primary" loading={isFetching} className="flex-1">
                      <Search className="h-4 w-4" aria-hidden="true" />
                      <span>Filtrar</span>
                    </Button>
                    {qAplicada || zonaFiltro ? (
                      <Button
                        type="button"
                        variant="outline"
                        onClick={() => {
                          setQInput("");
                          setQAplicada("");
                          setZonaFiltro("");
                        }}
                        aria-label="Restablecer filtros"
                      >
                        <RotateCcw className="h-4 w-4" aria-hidden="true" />
                      </Button>
                    ) : null}
                  </div>
                </form>
              </CardContent>
            </Card>

            <Card
              className={cn(
                "lg:col-span-5",
                invariante
                  ? invariante.cuadraExacto
                    ? "border-[var(--status-success-border)] bg-[var(--status-success-bg)]/40"
                    : "border-[var(--status-danger-border)] bg-[var(--status-danger-bg)]/40"
                  : ""
              )}
            >
              <CardHeader className="pb-2">
                <div className="flex items-center justify-between gap-2">
                  <CardTitle className="text-base">
                    Verificador de Invariante
                  </CardTitle>
                  {invariante ? (
                    <Badge
                      variant={invariante.cuadraExacto ? "success" : "danger"}
                    >
                      {invariante.cuadraExacto ? (
                        <>
                          <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>Cuadra Exacto</span>
                        </>
                      ) : (
                        <>
                          <AlertTriangle className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>Descuadre Detectado</span>
                        </>
                      )}
                    </Badge>
                  ) : null}
                </div>
                <CardDescription>
                  Suma en Zonas === Stock en Almacen
                </CardDescription>
              </CardHeader>
              <CardContent>
                {invariante ? (
                  <div className="grid grid-cols-3 gap-2 text-center font-tabular">
                    <div className="rounded-[var(--radius-control)] bg-[var(--bg-surface)] p-2.5 border border-[var(--border-subtle)]">
                      <span className="block text-[11px] text-[var(--text-secondary)]">
                        Suma Zonas
                      </span>
                      <span className="text-lg font-bold text-[var(--text-primary)]">
                        {invariante.totalEnZonas}
                      </span>
                    </div>
                    <div className="rounded-[var(--radius-control)] bg-[var(--bg-surface)] p-2.5 border border-[var(--border-subtle)]">
                      <span className="block text-[11px] text-[var(--text-secondary)]">
                        Stock Almacen
                      </span>
                      <span className="text-lg font-bold text-[var(--text-primary)]">
                        {invariante.totalEnAlmacen}
                      </span>
                    </div>
                    <div className="rounded-[var(--radius-control)] bg-[var(--bg-surface)] p-2.5 border border-[var(--border-subtle)]">
                      <span className="block text-[11px] text-[var(--text-secondary)]">
                        Diferencia
                      </span>
                      <span
                        className={cn(
                          "text-lg font-bold",
                          invariante.cuadraExacto
                            ? "text-[var(--status-success-fg)]"
                            : "text-[var(--status-danger-fg)]"
                        )}
                      >
                        {invariante.totalEnZonas - invariante.totalEnAlmacen}
                      </span>
                    </div>
                  </div>
                ) : (
                  <p className="text-xs text-[var(--text-secondary)]">
                    Calculando invariante de stock...
                  </p>
                )}
              </CardContent>
            </Card>
          </div>

          <Tabs value={tabActivo} onValueChange={setTabActivo}>
            <TabsList ariaLabel="Vistas de zonificacion">
              <TabsTrigger value="racks">
                Stock por Zonas / Racks ({zonas.length})
              </TabsTrigger>
              <TabsTrigger value="detalle">
                Detalle por SKU ({itemsVisibles.length})
              </TabsTrigger>
            </TabsList>

            <TabsContent value="racks">
              {zonas.length === 0 && !isLoading ? (
                <Card>
                  <CardContent className="py-10 text-center text-sm text-[var(--text-secondary)]">
                    No existen zonas configuradas para este almacen.
                  </CardContent>
                </Card>
              ) : (
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
                  {zonas.map((z) => {
                    const pct =
                      z.capacidad_max_unidades && z.capacidad_max_unidades > 0
                        ? Math.min(
                            100,
                            Math.round(
                              (z.unidadesActuales / z.capacidad_max_unidades) *
                                100
                            )
                          )
                        : null;
                    return (
                      <Card
                        key={z.id}
                        className={cn(
                          "transition-colors",
                          zonaFiltro === z.id
                            ? "border-[var(--brand-crimson)]"
                            : ""
                        )}
                      >
                        <CardHeader className="pb-2">
                          <div className="flex items-center justify-between gap-2">
                            <div className="flex items-center gap-2">
                              <Grid2x2
                                className="h-4 w-4 text-[var(--brand-crimson)]"
                                aria-hidden="true"
                              />
                              <CardTitle className="font-tabular text-base">
                                {z.codigo_zona}
                              </CardTitle>
                            </div>
                            {z.es_zona_defecto ? (
                              <Badge variant="steel">Defecto</Badge>
                            ) : (
                              <Badge variant="neutral">Rack</Badge>
                            )}
                          </div>
                          <CardDescription>
                            {z.pasillo ? `Pasillo ${z.pasillo}` : "Sin pasillo"}
                            {z.nivel ? ` | Nivel ${z.nivel}` : ""}
                          </CardDescription>
                        </CardHeader>
                        <CardContent className="space-y-3">
                          <div className="flex items-baseline justify-between">
                            <span className="text-xs text-[var(--text-secondary)]">
                              Unidades fisicas
                            </span>
                            <span className="font-tabular text-xl font-bold text-[var(--text-primary)]">
                              {z.unidadesActuales}
                              {z.capacidad_max_unidades
                                ? ` / ${z.capacidad_max_unidades}`
                                : ""}
                            </span>
                          </div>
                          {pct !== null ? (
                            <div className="h-2 w-full overflow-hidden rounded-full bg-[var(--bg-muted)]">
                              <div
                                className={cn(
                                  "h-full transition-all",
                                  pct >= 90
                                    ? "bg-[var(--status-danger-border)]"
                                    : "bg-[var(--brand-steel)]"
                                )}
                                style={{ width: `${pct}%` }}
                              />
                            </div>
                          ) : null}
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            className="w-full"
                            onClick={() => {
                              setZonaFiltro(z.id);
                              setTabActivo("detalle");
                            }}
                          >
                            Ver SKUs en {z.codigo_zona}
                          </Button>
                        </CardContent>
                      </Card>
                    );
                  })}
                </div>
              )}
            </TabsContent>

            <TabsContent value="detalle" className="space-y-3">
              {zonaFiltro ? (
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-[var(--radius-control)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3.5 py-2.5 text-xs">
                  <span>
                    Filtrando por zona:{" "}
                    <strong>
                      {zonas.find((z) => z.id === zonaFiltro)?.codigo_zona ??
                        zonaFiltro}
                    </strong>
                  </span>
                  <button
                    type="button"
                    onClick={() => setZonaFiltro("")}
                    className="font-bold text-[var(--brand-steel)] underline cursor-pointer"
                  >
                    Ver todas las zonas
                  </button>
                </div>
              ) : null}

              <ResponsiveDataGrid
                data={itemsVisibles}
                columns={columns}
                getRowId={(row) => row.id}
                isLoading={isLoading}
                loadingLabel="Cargando stock por zonas..."
                error={errorActual}
                empty={{
                  title: "Sin stock ubicado en esta seleccion",
                  description:
                    "No se encontraron productos con unidades fisicas para los filtros aplicados.",
                  actionLabel: zonaFiltro ? "Ver todas las zonas" : undefined,
                  onAction: zonaFiltro ? () => setZonaFiltro("") : undefined,
                }}
                caption="Stock detallado por zona y rack"
                renderMobileCard={(row) => (
                  <div className="space-y-2.5">
                    <div className="flex items-start justify-between gap-2">
                      <Badge
                        variant={row.es_zona_defecto ? "steel" : "neutral"}
                      >
                        {row.codigo_zona}
                      </Badge>
                      <Badge
                        variant={
                          row.cantidad_disponible > 0 ? "success" : "warning"
                        }
                        className="font-tabular"
                      >
                        Disp: {row.cantidad_disponible}
                      </Badge>
                    </div>

                    <div>
                      <p className="text-sm font-semibold text-[var(--text-primary)]">
                        {row.producto_descripcion}
                      </p>
                      <p className="text-xs text-[var(--text-secondary)]">
                        <span className="font-tabular font-bold">
                          {row.producto_codigo}
                        </span>{" "}
                        | {row.producto_marca}
                      </p>
                    </div>

                    <div className="flex items-center justify-between gap-2 pt-1 text-xs font-tabular text-[var(--text-secondary)]">
                      <span>
                        Fisico: <strong>{row.cantidad_fisica}</strong> | Res.:{" "}
                        <strong>{row.cantidad_reservada}</strong>
                      </span>
                      {puedeMoverZonas ? (
                        <Button
                          variant="outline"
                          size="sm"
                          disabled={
                            row.cantidad_disponible <= 0 || zonas.length < 2
                          }
                          onClick={() => abrirModalTraslado(row)}
                        >
                          <ArrowRightLeft
                            className="h-3.5 w-3.5"
                            aria-hidden="true"
                          />
                          <span>Mover</span>
                        </Button>
                      ) : null}
                    </div>
                  </div>
                )}
              />
            </TabsContent>
          </Tabs>

          <Dialog
            open={modalAbierto}
            onClose={() => setModalAbierto(false)}
            title="Traslado Interno entre Zonas"
            description="Mueve unidades disponibles entre racks del mismo almacen sin alterar el stock global."
            footer={
              <>
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setModalAbierto(false)}
                >
                  Cancelar
                </Button>
                <Button
                  type="submit"
                  form="form-traslado-interno"
                  variant="brand"
                  loading={enviandoTraslado}
                >
                  Confirmar Traslado
                </Button>
              </>
            }
          >
            <form
              id="form-traslado-interno"
              onSubmit={ejecutarTrasladoInterno}
              className="space-y-3.5"
            >
              {errorTraslado ? (
                <div
                  role="alert"
                  className="rounded-[var(--radius-control)] border border-[var(--status-danger-border)] bg-[var(--status-danger-bg)] px-3 py-2 text-xs font-medium text-[var(--status-danger-fg)]"
                >
                  {errorTraslado}
                </div>
              ) : null}

              <div className="space-y-1">
                <label
                  htmlFor="ti-zona-origen"
                  className="text-xs font-semibold text-[var(--text-secondary)]"
                >
                  Zona Origen *
                </label>
                <Select
                  id="ti-zona-origen"
                  value={zonaOrigenSelId}
                  onChange={(e) => {
                    const zId = e.target.value;
                    setZonaOrigenSelId(zId);
                    const match = itemsConDisponible.find(
                      (it) => it.zona_id === zId
                    );
                    if (match) setProductoSelId(match.producto_id);
                  }}
                  required
                >
                  {zonas.map((z) => (
                    <option key={z.id} value={z.id}>
                      {z.codigo_zona} ({z.unidadesActuales} und.)
                    </option>
                  ))}
                </Select>
              </div>

              <div className="space-y-1">
                <label
                  htmlFor="ti-producto"
                  className="text-xs font-semibold text-[var(--text-secondary)]"
                >
                  Producto disponible en zona origen *
                </label>
                <Select
                  id="ti-producto"
                  value={productoSelId}
                  onChange={(e) => setProductoSelId(e.target.value)}
                  required
                >
                  <option value="">Seleccione un SKU...</option>
                  {itemsConDisponible
                    .filter((it) => it.zona_id === zonaOrigenSelId)
                    .map((it) => (
                      <option key={it.id} value={it.producto_id}>
                        {it.producto_codigo} - {it.producto_descripcion} (Disp:{" "}
                        {it.cantidad_disponible})
                      </option>
                    ))}
                </Select>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div className="space-y-1">
                  <label
                    htmlFor="ti-zona-destino"
                    className="text-xs font-semibold text-[var(--text-secondary)]"
                  >
                    Zona Destino *
                  </label>
                  <Select
                    id="ti-zona-destino"
                    value={zonaDestinoSelId}
                    onChange={(e) => setZonaDestinoSelId(e.target.value)}
                    required
                  >
                    <option value="">Seleccione rack destino...</option>
                    {zonas
                      .filter((z) => z.id !== zonaOrigenSelId)
                      .map((z) => (
                        <option key={z.id} value={z.id}>
                          {z.codigo_zona}
                        </option>
                      ))}
                  </Select>
                </div>

                <div className="space-y-1">
                  <label
                    htmlFor="ti-cantidad"
                    className="text-xs font-semibold text-[var(--text-secondary)]"
                  >
                    Cantidad (Max: {stockOrigenSeleccionado}) *
                  </label>
                  <Input
                    id="ti-cantidad"
                    type="number"
                    min={1}
                    max={Math.max(1, stockOrigenSeleccionado)}
                    step={1}
                    value={cantidadTraslado}
                    onChange={(e) => setCantidadTraslado(e.target.value)}
                    className="font-tabular"
                    required
                  />
                </div>
              </div>

              <div className="space-y-1">
                <label
                  htmlFor="ti-motivo"
                  className="text-xs font-semibold text-[var(--text-secondary)]"
                >
                  Motivo de Reacomodo *
                </label>
                <Input
                  id="ti-motivo"
                  value={motivoTraslado}
                  onChange={(e) => setMotivoTraslado(e.target.value)}
                  placeholder="Ej: Despeje de RECEP-01 hacia rack A15"
                  maxLength={250}
                  required
                />
              </div>
            </form>
          </Dialog>
        </>
      )}
    </div>
  );
}
