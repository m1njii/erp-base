"use client";

import { useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import type { ColumnDef } from "@tanstack/react-table";
import {
  AlertTriangle,
  ArrowRightLeft,
  CheckCircle2,
  Grid2x2,
  Pencil,
  Plus,
  Power,
  PowerOff,
  RotateCcw,
  Search,
} from "lucide-react";
import {
  cambiarEstadoZonaAlmacenAction,
  ejecutarMovimientoAlmacenAction,
  guardarZonaAlmacenAction,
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
  const [errorAccionZona, setErrorAccionZona] = useState<string | null>(null);
  const [mostrarInactivas, setMostrarInactivas] = useState(false);
  const [cambiandoEstadoZonaId, setCambiandoEstadoZonaId] = useState<string | null>(null);

  // Modal CRUD de Zona
  const [modalZonaAbierto, setModalZonaAbierto] = useState(false);
  const [zonaEditandoId, setZonaEditandoId] = useState<string | null>(null);
  const [zonaCodigo, setZonaCodigo] = useState("");
  const [zonaNombre, setZonaNombre] = useState("");
  const [zonaPasillo, setZonaPasillo] = useState("");
  const [zonaNivel, setZonaNivel] = useState("");
  const [zonaCapacidad, setZonaCapacidad] = useState("");
  const [zonaEsDefecto, setZonaEsDefecto] = useState(false);
  const [guardandoZona, setGuardandoZona] = useState(false);
  const [errorZona, setErrorZona] = useState<string | null>(null);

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
  const zonasActivas = useMemo(() => zonas.filter((z) => z.activo), [zonas]);
  const zonasInactivasCount = zonas.length - zonasActivas.length;
  const zonasVisibles = useMemo(
    () => (mostrarInactivas ? zonas : zonasActivas),
    [mostrarInactivas, zonas, zonasActivas]
  );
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

  const abrirModalNuevaZona = () => {
    setErrorZona(null);
    setErrorAccionZona(null);
    setZonaEditandoId(null);
    setZonaCodigo("");
    setZonaNombre("");
    setZonaPasillo("");
    setZonaNivel("");
    setZonaCapacidad("");
    setZonaEsDefecto(false);
    setModalZonaAbierto(true);
  };

  const abrirModalEditarZona = (z: ZonaAlmacenDTO) => {
    setErrorZona(null);
    setErrorAccionZona(null);
    setZonaEditandoId(z.id);
    setZonaCodigo(z.codigo_zona);
    setZonaNombre(z.nombre ?? "");
    setZonaPasillo(z.pasillo ?? "");
    setZonaNivel(z.nivel ?? "");
    setZonaCapacidad(
      z.capacidad_max_unidades !== null ? String(z.capacidad_max_unidades) : ""
    );
    setZonaEsDefecto(z.es_zona_defecto);
    setModalZonaAbierto(true);
  };

  const guardarZonaSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorZona(null);

    if (!almacenId) {
      setErrorZona("Seleccione primero un almacen activo.");
      return;
    }

    const capTrim = zonaCapacidad.trim();
    let capNum: number | null = null;
    if (capTrim.length > 0) {
      capNum = Number.parseInt(capTrim, 10);
      if (!Number.isFinite(capNum) || capNum < 0) {
        setErrorZona("La capacidad maxima debe ser un entero >= 0.");
        return;
      }
    }

    setGuardandoZona(true);
    try {
      const res = await guardarZonaAlmacenAction({
        zonaId: zonaEditandoId,
        almacenId,
        codigoZona: zonaCodigo.trim().toUpperCase(),
        nombre: zonaNombre.trim() || null,
        pasillo: zonaPasillo.trim() || null,
        nivel: zonaNivel.trim() || null,
        capacidadMaxUnidades: capNum,
        esZonaDefecto: zonaEsDefecto,
      });

      if (!res.ok) {
        setErrorZona(res.error.mensajeUsuario);
        return;
      }

      setMensajeOk(
        zonaEditandoId
          ? `Zona ${res.datos.codigo_zona} actualizada correctamente.`
          : `Zona ${res.datos.codigo_zona} creada correctamente.`
      );
      setModalZonaAbierto(false);
      await queryClient.invalidateQueries({ queryKey: ["stock-zonas"] });
    } finally {
      setGuardandoZona(false);
    }
  };

  const alternarEstadoZona = async (z: ZonaAlmacenDTO, activar: boolean) => {
    setErrorAccionZona(null);
    setCambiandoEstadoZonaId(z.id);
    try {
      const res = await cambiarEstadoZonaAlmacenAction({
        zonaId: z.id,
        activo: activar,
        motivo: activar
          ? `Reactivacion de zona ${z.codigo_zona}`
          : `Desactivacion de zona ${z.codigo_zona}`,
      });
      if (!res.ok) {
        setErrorAccionZona(res.error.mensajeUsuario);
        return;
      }
      setMensajeOk(
        activar
          ? `Zona ${z.codigo_zona} reactivada.`
          : `Zona ${z.codigo_zona} desactivada.`
      );
      if (!activar && zonaFiltro === z.id) {
        setZonaFiltro("");
      }
      await queryClient.invalidateQueries({ queryKey: ["stock-zonas"] });
    } finally {
      setCambiandoEstadoZonaId(null);
    }
  };

  const abrirModalTraslado = (preset?: StockZonaDetalleDTO) => {
    setErrorTraslado(null);
    if (preset) {
      setProductoSelId(preset.producto_id);
      setZonaOrigenSelId(preset.zona_id);
      const otraZona = zonasActivas.find((z) => z.id !== preset.zona_id);
      setZonaDestinoSelId(otraZona?.id ?? "");
      setCantidadTraslado(String(Math.min(1, preset.cantidad_disponible)));
    } else {
      const primero = itemsConDisponible[0];
      setProductoSelId(primero?.producto_id ?? "");
      setZonaOrigenSelId(primero?.zona_id ?? zonasActivas[0]?.id ?? "");
      const otraZona = zonasActivas.find(
        (z) => z.id !== (primero?.zona_id ?? zonasActivas[0]?.id)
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
        queryClient.invalidateQueries({ queryKey: ["stock-zonas"] }),
        queryClient.invalidateQueries({ queryKey: ["stock-global"] }),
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
          <div className="flex flex-wrap items-center gap-2">
            <Button
              type="button"
              variant="outline"
              disabled={!almacenId}
              onClick={abrirModalNuevaZona}
            >
              <Plus className="h-4 w-4" aria-hidden="true" />
              <span>Nueva Zona</span>
            </Button>
            <Button
              variant="brand"
              disabled={zonasActivas.length < 2 || itemsConDisponible.length === 0}
              onClick={() => abrirModalTraslado()}
            >
              <ArrowRightLeft className="h-4 w-4" aria-hidden="true" />
              <span>Traslado Interno entre Zonas</span>
            </Button>
          </div>
        ) : null}
      </div>

      {errorAccionZona ? (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-2 rounded-[var(--radius-control)] border border-[var(--status-danger-border)] bg-[var(--status-danger-bg)] px-4 py-3 text-sm font-medium text-[var(--status-danger-fg)]"
        >
          <span className="flex items-center gap-2">
            <AlertTriangle className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>{errorAccionZona}</span>
          </span>
          <button
            type="button"
            onClick={() => setErrorAccionZona(null)}
            className="text-xs font-bold underline cursor-pointer"
          >
            Ocultar
          </button>
        </div>
      ) : null}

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
                Stock por Zonas / Racks ({zonasActivas.length})
              </TabsTrigger>
              <TabsTrigger value="detalle">
                Detalle por SKU ({itemsVisibles.length})
              </TabsTrigger>
            </TabsList>

            <TabsContent value="racks" className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-xs text-[var(--text-secondary)]">
                  Mostrando {zonasVisibles.length} zona(s) en la sede seleccionada
                  {zonasInactivasCount > 0 ? ` (${zonasInactivasCount} inactiva(s))` : ""}.
                </p>
                {zonasInactivasCount > 0 ? (
                  <label className="inline-flex min-h-[44px] cursor-pointer items-center gap-2 rounded-[var(--radius-control)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 text-xs font-semibold text-[var(--text-primary)]">
                    <input
                      type="checkbox"
                      checked={mostrarInactivas}
                      onChange={(e) => setMostrarInactivas(e.target.checked)}
                      className="h-4 w-4 accent-[var(--brand-steel)]"
                    />
                    <span>Mostrar zonas inactivas ({zonasInactivasCount})</span>
                  </label>
                ) : null}
              </div>

              {zonasVisibles.length === 0 && !isLoading ? (
                <Card>
                  <CardContent className="py-10 text-center text-sm text-[var(--text-secondary)]">
                    No existen zonas configuradas para este almacen.
                  </CardContent>
                </Card>
              ) : (
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
                  {zonasVisibles.map((z) => {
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
                          !z.activo ? "opacity-75" : "",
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
                            <div className="flex items-center gap-1.5">
                              {!z.activo ? (
                                <Badge variant="danger">Inactiva</Badge>
                              ) : null}
                              {z.es_zona_defecto ? (
                                <Badge variant="steel">Defecto</Badge>
                              ) : (
                                <Badge variant="neutral">Rack</Badge>
                              )}
                            </div>
                          </div>
                          <CardDescription>
                            {z.nombre ? (
                              <span className="block font-medium text-[var(--text-primary)]">
                                {z.nombre}
                              </span>
                            ) : null}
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
                          <div className="space-y-2">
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

                            {puedeMoverZonas ? (
                              <div className="grid grid-cols-2 gap-2">
                                <Button
                                  type="button"
                                  variant="outline"
                                  size="sm"
                                  onClick={() => abrirModalEditarZona(z)}
                                >
                                  <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                                  <span>Editar</span>
                                </Button>
                                {z.activo ? (
                                  <Button
                                    type="button"
                                    variant="outline"
                                    size="sm"
                                    loading={cambiandoEstadoZonaId === z.id}
                                    onClick={() => alternarEstadoZona(z, false)}
                                  >
                                    <PowerOff
                                      className="h-3.5 w-3.5 text-[var(--status-danger-fg)]"
                                      aria-hidden="true"
                                    />
                                    <span>Desactivar</span>
                                  </Button>
                                ) : (
                                  <Button
                                    type="button"
                                    variant="primary"
                                    size="sm"
                                    loading={cambiandoEstadoZonaId === z.id}
                                    onClick={() => alternarEstadoZona(z, true)}
                                  >
                                    <Power className="h-3.5 w-3.5" aria-hidden="true" />
                                    <span>Reactivar</span>
                                  </Button>
                                )}
                              </div>
                            ) : null}
                          </div>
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
                  {zonasActivas.map((z) => (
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
                    {zonasActivas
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

          <Dialog
            open={modalZonaAbierto}
            onClose={() => setModalZonaAbierto(false)}
            title={zonaEditandoId ? "Editar Zona de Almacen" : "Nueva Zona de Almacen"}
            description="Define codigo, nombre descriptivo, pasillo, nivel, capacidad y si opera como zona por defecto de la sede."
            footer={
              <>
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setModalZonaAbierto(false)}
                >
                  Cancelar
                </Button>
                <Button
                  type="submit"
                  form="form-crud-zona"
                  variant="brand"
                  loading={guardandoZona}
                >
                  {zonaEditandoId ? "Guardar Cambios" : "Crear Zona"}
                </Button>
              </>
            }
          >
            <form
              id="form-crud-zona"
              onSubmit={guardarZonaSubmit}
              className="space-y-3.5"
            >
              {errorZona ? (
                <div
                  role="alert"
                  className="rounded-[var(--radius-control)] border border-[var(--status-danger-border)] bg-[var(--status-danger-bg)] px-3 py-2 text-xs font-medium text-[var(--status-danger-fg)]"
                >
                  {errorZona}
                </div>
              ) : null}

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div className="space-y-1">
                  <label
                    htmlFor="zona-codigo-input"
                    className="text-xs font-semibold text-[var(--text-secondary)]"
                  >
                    Codigo de Zona *
                  </label>
                  <Input
                    id="zona-codigo-input"
                    value={zonaCodigo}
                    onChange={(e) => setZonaCodigo(e.target.value.toUpperCase())}
                    placeholder="Ej: B14"
                    maxLength={20}
                    required
                  />
                </div>

                <div className="space-y-1">
                  <label
                    htmlFor="zona-nombre-input"
                    className="text-xs font-semibold text-[var(--text-secondary)]"
                  >
                    Nombre Descriptivo
                  </label>
                  <Input
                    id="zona-nombre-input"
                    value={zonaNombre}
                    onChange={(e) => setZonaNombre(e.target.value)}
                    placeholder="Ej: Rack Herramientas Pesadas"
                    maxLength={100}
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <div className="space-y-1">
                  <label
                    htmlFor="zona-pasillo-input"
                    className="text-xs font-semibold text-[var(--text-secondary)]"
                  >
                    Pasillo
                  </label>
                  <Input
                    id="zona-pasillo-input"
                    value={zonaPasillo}
                    onChange={(e) => setZonaPasillo(e.target.value)}
                    placeholder="Ej: P2"
                    maxLength={20}
                  />
                </div>

                <div className="space-y-1">
                  <label
                    htmlFor="zona-nivel-input"
                    className="text-xs font-semibold text-[var(--text-secondary)]"
                  >
                    Nivel
                  </label>
                  <Input
                    id="zona-nivel-input"
                    value={zonaNivel}
                    onChange={(e) => setZonaNivel(e.target.value)}
                    placeholder="Ej: N1-N3"
                    maxLength={20}
                  />
                </div>

                <div className="space-y-1">
                  <label
                    htmlFor="zona-capacidad-input"
                    className="text-xs font-semibold text-[var(--text-secondary)]"
                  >
                    Capacidad Max. (und.)
                  </label>
                  <Input
                    id="zona-capacidad-input"
                    type="number"
                    min={0}
                    step={1}
                    value={zonaCapacidad}
                    onChange={(e) => setZonaCapacidad(e.target.value)}
                    placeholder="Sin limite"
                    className="font-tabular"
                  />
                </div>
              </div>

              <label className="flex min-h-[44px] cursor-pointer items-center gap-2.5 rounded-[var(--radius-control)] border border-[var(--border-subtle)] bg-[var(--bg-muted)] px-3 py-2 text-xs font-medium text-[var(--text-primary)]">
                <input
                  id="zona-defecto-check"
                  type="checkbox"
                  checked={zonaEsDefecto}
                  onChange={(e) => setZonaEsDefecto(e.target.checked)}
                  className="h-4 w-4 accent-[var(--brand-steel)]"
                />
                <span>
                  Marcar como zona por defecto de la sede (reemplaza la zona por defecto anterior al guardar)
                </span>
              </label>
            </form>
          </Dialog>
        </>
      )}
    </div>
  );
}
