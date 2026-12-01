"use client";

import { useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  ArrowLeftRight,
  CheckCircle2,
  Plus,
  Search,
  Trash2,
} from "lucide-react";
import {
  ejecutarMovimientoAlmacenAction,
  listarStockPorZonasAction,
  listarTrasladosEnTransitoAction,
  recibirTrasladoSedeAction,
} from "@/features/almacen-zonas/actions";
import { listarCatalogoProductosAction } from "@/features/stock-catalogo/actions";
import { queryKeys } from "@/lib/query-keys";
import type { AlmacenDTO, ContextoOperativoDTO } from "@/server/security/redact";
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

type TipoOperacionForm =
  | "NOTA_INGRESO"
  | "AJUSTE_INGRESO"
  | "AJUSTE_SALIDA"
  | "TRASLADO_SALIDA_SEDE"
  | "TRASLADO_RECEPCION_SEDE";

interface ProductoOption {
  id: string;
  codigo: string;
  descripcion: string;
  marca: string;
}

interface LineaMovimientoForm {
  key: string;
  productoId: string;
  zonaOrigenId: string;
  zonaDestinoId: string;
  cantidad: string;
  costoUnitarioUsd: string;
}

const OPERACIONES_META: Array<{
  value: TipoOperacionForm;
  label: string;
  ayuda: string;
}> = [
  {
    value: "NOTA_INGRESO",
    label: "Nota de Ingreso (Compra / Recepcion)",
    ayuda: "Incrementa stock fisico en el almacen y zona destino indicada.",
  },
  {
    value: "AJUSTE_INGRESO",
    label: "Ajuste Positivo (+ Ingreso)",
    ayuda: "Regulariza sobrantes fisicos verificados por inventario.",
  },
  {
    value: "AJUSTE_SALIDA",
    label: "Ajuste Negativo (- Salida)",
    ayuda: "Descuenta mermas, bajas o faltantes desde la zona seleccionada.",
  },
  {
    value: "TRASLADO_SALIDA_SEDE",
    label: "Traslado Salida a Otra Sede",
    ayuda: "Descuenta stock de la sede origen y genera guia de traslado en transito.",
  },
  {
    value: "TRASLADO_RECEPCION_SEDE",
    label: "Traslado Recepcion Directa entre Sedes",
    ayuda: "Descuenta en sede origen e ingresa inmediatamente en la sede destino.",
  },
];

export function MovimientosClient({
  contextoInicial,
  todosAlmacenes,
  productosIniciales,
}: {
  contextoInicial: ContextoOperativoDTO;
  todosAlmacenes: AlmacenDTO[];
  productosIniciales: ProductoOption[];
}) {
  const queryClient = useQueryClient();
  const rol = contextoInicial.perfil.rol;
  const esAdmin = rol === "ADMIN";
  const puedeEjecutar = rol === "ADMIN" || rol === "ALMACENERO";

  const [tipoOperacion, setTipoOperacion] =
    useState<TipoOperacionForm>("NOTA_INGRESO");
  const [almacenOrigenId, setAlmacenOrigenId] = useState<string>(
    contextoInicial.almacenActivo?.id ??
      contextoInicial.almacenesAutorizados[0]?.id ??
      ""
  );
  const [almacenDestinoId, setAlmacenDestinoId] = useState<string>("");
  const [documentoSoporte, setDocumentoSoporte] = useState<string>("");
  const [motivo, setMotivo] = useState<string>("");
  const [busquedaProducto, setBusquedaProducto] = useState<string>("");

  const [lineas, setLineas] = useState<LineaMovimientoForm[]>([
    {
      key: "linea-1",
      productoId: productosIniciales[0]?.id ?? "",
      zonaOrigenId: "",
      zonaDestinoId: "",
      cantidad: "1",
      costoUnitarioUsd: "0",
    },
  ]);

  const [enviando, setEnviando] = useState(false);
  const [recibiendoTrasladoId, setRecibiendoTrasladoId] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [resultadoOk, setResultadoOk] = useState<{
    referenciaId: string;
    tipoOperacion: string;
    movimientosGenerados: number;
  } | null>(null);

  const esTrasladoSede =
    tipoOperacion === "TRASLADO_SALIDA_SEDE" ||
    tipoOperacion === "TRASLADO_RECEPCION_SEDE";
  const esIngreso =
    tipoOperacion === "NOTA_INGRESO" || tipoOperacion === "AJUSTE_INGRESO";

  const { data: productosCatalogo = productosIniciales } = useQuery({
    queryKey: queryKeys.catalogoProductos({
      q: busquedaProducto.trim() || undefined,
      soloActivos: true,
      pageSize: 60,
    }),
    queryFn: async () => {
      const res = await listarCatalogoProductosAction({
        q: busquedaProducto.trim() || undefined,
        soloActivos: true,
        page: 1,
        pageSize: 60,
      });
      if (!res.ok) throw new Error(res.error.mensajeUsuario);
      return res.datos.productos.map((p) => ({
        id: p.id,
        codigo: p.codigo,
        descripcion: p.descripcion,
        marca: p.marca,
      }));
    },
    initialData: busquedaProducto.trim() === "" ? productosIniciales : undefined,
    staleTime: 30_000,
  });

  const { data: zonasOrigenData, isLoading: cargandoZonasOrigen } = useQuery({
    queryKey: queryKeys.stockZonas(almacenOrigenId, "mov-origen"),
    queryFn: async () => {
      const res = await listarStockPorZonasAction(almacenOrigenId, "");
      if (!res.ok) throw new Error(res.error.mensajeUsuario);
      return res.datos;
    },
    enabled: Boolean(almacenOrigenId),
    staleTime: 15_000,
  });

  const { data: zonasDestinoData } = useQuery({
    queryKey: queryKeys.stockZonas(almacenDestinoId, "mov-destino"),
    queryFn: async () => {
      const res = await listarStockPorZonasAction(almacenDestinoId, "");
      if (!res.ok) throw new Error(res.error.mensajeUsuario);
      return res.datos;
    },
    enabled: esTrasladoSede && Boolean(almacenDestinoId),
    staleTime: 15_000,
  });

  const {
    data: trasladosEnTransito = [],
    refetch: recargarTraslados,
  } = useQuery({
    queryKey: ["traslados-en-transito"],
    queryFn: async () => {
      const res = await listarTrasladosEnTransitoAction();
      if (!res.ok) throw new Error(res.error.mensajeUsuario);
      return res.datos;
    },
    staleTime: 15_000,
  });

  const zonasOrigen = zonasOrigenData?.zonas ?? [];
  const zonasDestino = zonasDestinoData?.zonas ?? [];

  const stockDisponibleMap = useMemo(() => {
    const map = new Map<string, number>();
    for (const it of zonasOrigenData?.items ?? []) {
      map.set(`${it.zona_id}::${it.producto_id}`, it.cantidad_disponible);
    }
    return map;
  }, [zonasOrigenData]);

  const almacenesDestinoDisponibles = useMemo(
    () => todosAlmacenes.filter((a) => a.id !== almacenOrigenId),
    [todosAlmacenes, almacenOrigenId]
  );

  const agregarLinea = () => {
    setLineas((prev) => [
      ...prev,
      {
        key: `linea-${Date.now()}-${prev.length + 1}`,
        productoId: productosCatalogo[0]?.id ?? "",
        zonaOrigenId: zonasOrigen[0]?.id ?? "",
        zonaDestinoId: zonasDestino[0]?.id ?? "",
        cantidad: "1",
        costoUnitarioUsd: "0",
      },
    ]);
  };

  const eliminarLinea = (key: string) => {
    setLineas((prev) => (prev.length > 1 ? prev.filter((l) => l.key !== key) : prev));
  };

  const actualizarLinea = (
    key: string,
    patch: Partial<LineaMovimientoForm>
  ) => {
    setLineas((prev) =>
      prev.map((l) => (l.key === key ? { ...l, ...patch } : l))
    );
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setResultadoOk(null);

    if (!puedeEjecutar) {
      setErrorMsg("Solo ADMIN o ALMACENERO pueden ejecutar movimientos.");
      return;
    }

    if (!almacenOrigenId) {
      setErrorMsg("Seleccione el almacen origen.");
      return;
    }
    if (esTrasladoSede && !almacenDestinoId) {
      setErrorMsg("Seleccione el almacen destino para el traslado entre sedes.");
      return;
    }
    if (esTrasladoSede && almacenDestinoId === almacenOrigenId) {
      setErrorMsg("El almacen destino debe ser diferente al almacen origen.");
      return;
    }
    if (motivo.trim().length < 3) {
      setErrorMsg("Indique un motivo obligatorio de al menos 3 caracteres.");
      return;
    }

    const zonaOrigenDefault = zonasOrigen[0]?.id ?? "";
    const zonaDestinoDefault = zonasDestino[0]?.id ?? null;

    const itemsPayload = [];
    for (let i = 0; i < lineas.length; i += 1) {
      const l = lineas[i];
      const zonaOrig = l.zonaOrigenId || zonaOrigenDefault;
      const qty = Number.parseInt(l.cantidad, 10);
      const costo = Number(l.costoUnitarioUsd || 0);

      if (!l.productoId) {
        setErrorMsg(`Seleccione el producto en la fila ${i + 1}.`);
        return;
      }
      if (!zonaOrig) {
        setErrorMsg(`Seleccione la zona/rack en la fila ${i + 1}.`);
        return;
      }
      if (!Number.isFinite(qty) || qty <= 0) {
        setErrorMsg(`La cantidad en la fila ${i + 1} debe ser mayor a 0.`);
        return;
      }
      itemsPayload.push({
        productoId: l.productoId,
        zonaOrigenId: zonaOrig,
        zonaDestinoId: esTrasladoSede
          ? l.zonaDestinoId || zonaDestinoDefault
          : null,
        cantidad: qty,
        costoUnitarioUsd: esAdmin && esIngreso && Number.isFinite(costo) && costo >= 0 ? costo : 0,
      });
    }

    setEnviando(true);
    try {
      const res = await ejecutarMovimientoAlmacenAction({
        tipoOperacion,
        empresaId: contextoInicial.empresa.id,
        almacenOrigenId,
        almacenDestinoId: esTrasladoSede ? almacenDestinoId : null,
        motivo: motivo.trim(),
        documentoSoporte: documentoSoporte.trim(),
        items: itemsPayload,
      });

      if (!res.ok) {
        setErrorMsg(res.error.mensajeUsuario);
        return;
      }

      setResultadoOk(res.datos);
      setMotivo("");
      setDocumentoSoporte("");
      setLineas([
        {
          key: `linea-${Date.now()}`,
          productoId: productosCatalogo[0]?.id ?? "",
          zonaOrigenId: zonasOrigen[0]?.id ?? "",
          zonaDestinoId: zonasDestino[0]?.id ?? "",
          cantidad: "1",
          costoUnitarioUsd: "0",
        },
      ]);

      await Promise.all([
        queryClient.invalidateQueries({ queryKey: queryKeys.stockZonas() }),
        queryClient.invalidateQueries({ queryKey: queryKeys.kardex() }),
        queryClient.invalidateQueries({ queryKey: queryKeys.stockGlobal() }),
        queryClient.invalidateQueries({
          queryKey: queryKeys.catalogoProductos(),
        }),
      ]);
    } finally {
      setEnviando(false);
    }
  };

  const opActual = OPERACIONES_META.find((o) => o.value === tipoOperacion);

  return (
    <div className="space-y-5">

      <div>
        <p className="text-xs font-semibold uppercase tracking-wider text-[var(--brand-crimson)]">
          Almacen e Inventario
        </p>
        <h1 className="text-xl font-bold tracking-tight text-[var(--text-primary)] sm:text-2xl">
          Movimientos Transaccionales de Almacen
        </h1>
        <p className="text-sm text-[var(--text-secondary)]">
          Registre ingresos, ajustes de inventario y traslados entre sedes con impacto directo en zonas y Kardex.
        </p>
      </div>

      {!puedeEjecutar ? (
        <Card>
          <CardContent className="py-8 text-center">
            <p className="text-sm font-semibold text-[var(--status-warning-fg)]">
              Su rol ({rol}) es de solo consulta en este modulo. Solo ADMIN o ALMACENERO pueden ejecutar movimientos de inventario.
            </p>
          </CardContent>
        </Card>
      ) : (
        <form onSubmit={handleSubmit} className="space-y-5">
          {resultadoOk ? (
            <div
              role="status"
              className="flex flex-wrap items-center justify-between gap-2 rounded-[var(--radius-control)] border border-[var(--status-success-border)] bg-[var(--status-success-bg)] px-4 py-3 text-sm font-medium text-[var(--status-success-fg)]"
            >
              <span className="flex items-center gap-2">
                <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span>
                  Operacion <strong>{resultadoOk.tipoOperacion}</strong> ejecutada.{" "}
                  Movimientos Kardex generados: {resultadoOk.movimientosGenerados}.{" "}
                  Ref.: {resultadoOk.referenciaId.slice(0, 8)}
                </span>
              </span>
              <button
                type="button"
                onClick={() => setResultadoOk(null)}
                className="text-xs font-bold underline cursor-pointer"
              >
                Ocultar
              </button>
            </div>
          ) : null}

          {errorMsg ? (
            <div
              role="alert"
              className="rounded-[var(--radius-control)] border border-[var(--status-danger-border)] bg-[var(--status-danger-bg)] px-4 py-3 text-sm font-medium text-[var(--status-danger-fg)]"
            >
              {errorMsg}
            </div>
          ) : null}

          <Card>
            <CardHeader>
              <CardTitle className="text-base">
                1. Tipo de Operacion y Sedes
              </CardTitle>
              <CardDescription>{opActual?.ayuda}</CardDescription>
            </CardHeader>
            <CardContent className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
              <div className="space-y-1 sm:col-span-2">
                <label
                  htmlFor="mov-tipo"
                  className="text-xs font-semibold text-[var(--text-secondary)]"
                >
                  Tipo de Movimiento
                </label>
                <Select
                  id="mov-tipo"
                  value={tipoOperacion}
                  onChange={(e) => {
                    const next = e.target.value as TipoOperacionForm;
                    setTipoOperacion(next);
                    if (
                      next !== "TRASLADO_SALIDA_SEDE" &&
                      next !== "TRASLADO_RECEPCION_SEDE"
                    ) {
                      setAlmacenDestinoId("");
                    } else if (!almacenDestinoId && almacenesDestinoDisponibles[0]) {
                      setAlmacenDestinoId(almacenesDestinoDisponibles[0].id);
                    }
                  }}
                >
                  {OPERACIONES_META.map((op) => (
                    <option key={op.value} value={op.value}>
                      {op.label}
                    </option>
                  ))}
                </Select>
              </div>

              <div className="space-y-1">
                <label
                  htmlFor="mov-alm-origen"
                  className="text-xs font-semibold text-[var(--text-secondary)]"
                >
                  {esTrasladoSede ? "Almacen Origen" : "Almacen"}
                </label>
                <Select
                  id="mov-alm-origen"
                  value={almacenOrigenId}
                  onChange={(e) => {
                    const nuevoId = e.target.value;
                    setAlmacenOrigenId(nuevoId);
                    if (almacenDestinoId === nuevoId) {
                      setAlmacenDestinoId("");
                    }
                    setLineas((prev) =>
                      prev.map((l) => ({ ...l, zonaOrigenId: "" }))
                    );
                  }}
                >
                  {contextoInicial.almacenesAutorizados.map((alm) => (
                    <option key={alm.id} value={alm.id}>
                      {alm.codigo_tienda} - {alm.nombre}
                    </option>
                  ))}
                </Select>
              </div>

              {esTrasladoSede ? (
                <div className="space-y-1">
                  <label
                    htmlFor="mov-alm-destino"
                    className="text-xs font-semibold text-[var(--text-secondary)]"
                  >
                    Almacen Destino *
                  </label>
                  <Select
                    id="mov-alm-destino"
                    value={almacenDestinoId}
                    onChange={(e) => {
                      setAlmacenDestinoId(e.target.value);
                      setLineas((prev) =>
                        prev.map((l) => ({ ...l, zonaDestinoId: "" }))
                      );
                    }}
                    required
                  >
                    <option value="">Seleccione sede destino...</option>
                    {almacenesDestinoDisponibles.map((alm) => (
                      <option key={alm.id} value={alm.id}>
                        {alm.codigo_tienda} - {alm.nombre}
                      </option>
                    ))}
                  </Select>
                </div>
              ) : (
                <div className="space-y-1">
                  <label
                    htmlFor="mov-doc"
                    className="text-xs font-semibold text-[var(--text-secondary)]"
                  >
                    Documento Soporte
                  </label>
                  <Input
                    id="mov-doc"
                    value={documentoSoporte}
                    onChange={(e) => setDocumentoSoporte(e.target.value)}
                    placeholder="Ej: NI-2026-0045, GRT T001-12"
                    maxLength={40}
                  />
                </div>
              )}

              {esTrasladoSede ? (
                <div className="space-y-1">
                  <label
                    htmlFor="mov-doc-traslado"
                    className="text-xs font-semibold text-[var(--text-secondary)]"
                  >
                    Documento Soporte (Guia / Orden)
                  </label>
                  <Input
                    id="mov-doc-traslado"
                    value={documentoSoporte}
                    onChange={(e) => setDocumentoSoporte(e.target.value)}
                    placeholder="Ej: GRT T205-00180"
                    maxLength={40}
                  />
                </div>
              ) : null}

              <div
                className={
                  esTrasladoSede
                    ? "space-y-1 sm:col-span-2 lg:col-span-3"
                    : "space-y-1 sm:col-span-2 lg:col-span-4"
                }
              >
                <label
                  htmlFor="mov-motivo"
                  className="text-xs font-semibold text-[var(--text-secondary)]"
                >
                  Motivo de la Operacion (obligatorio para Kardex y Auditoria) *
                </label>
                <Input
                  id="mov-motivo"
                  value={motivo}
                  onChange={(e) => setMotivo(e.target.value)}
                  placeholder="Ej: Reposicion de stock semanal desde Almacen Central hacia Sede Ate"
                  maxLength={250}
                  required
                />
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <CardTitle className="text-base">
                  2. Productos y Zonas / Racks
                </CardTitle>
                <CardDescription>
                  {cargandoZonasOrigen
                    ? "Cargando zonas del almacen..."
                    : `${zonasOrigen.length} zonas activas disponibles en la sede origen.`}
                </CardDescription>
              </div>
              <Button type="button" variant="outline" size="sm" onClick={agregarLinea}>
                <Plus className="h-4 w-4" aria-hidden="true" />
                <span>Agregar Producto</span>
              </Button>
            </CardHeader>

            <CardContent className="space-y-4">
              <div className="flex items-center gap-2 max-w-md">
                <Search
                  className="h-4 w-4 shrink-0 text-[var(--text-secondary)]"
                  aria-hidden="true"
                />
                <Input
                  value={busquedaProducto}
                  onChange={(e) => setBusquedaProducto(e.target.value)}
                  placeholder="Filtrar lista de productos por codigo, especificacion o marca..."
                  aria-label="Filtrar lista de productos"
                />
              </div>

              <div className="space-y-3">
                {lineas.map((linea, idx) => {
                  const zonaEfectiva =
                    linea.zonaOrigenId || zonasOrigen[0]?.id || "";
                  const stockDispZona =
                    zonaEfectiva && linea.productoId
                      ? stockDisponibleMap.get(
                          `${zonaEfectiva}::${linea.productoId}`
                        ) ?? 0
                      : 0;

                  return (
                    <div
                      key={linea.key}
                      className="rounded-[var(--radius-surface)] border border-[var(--border-subtle)] bg-[var(--bg-muted)]/40 p-3.5 space-y-3"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-bold text-[var(--text-secondary)]">
                          Item #{idx + 1}
                        </span>
                        <div className="flex items-center gap-2">
                          {!esIngreso ? (
                            <Badge
                              variant={stockDispZona > 0 ? "success" : "warning"}
                              className="font-tabular"
                            >
                              Disp. en zona: {stockDispZona} und.
                            </Badge>
                          ) : null}
                          {lineas.length > 1 ? (
                            <Button
                              type="button"
                              variant="ghost"
                              size="sm"
                              onClick={() => eliminarLinea(linea.key)}
                              aria-label={`Quitar item ${idx + 1}`}
                              className="text-[var(--status-danger-fg)]"
                            >
                              <Trash2 className="h-4 w-4" aria-hidden="true" />
                            </Button>
                          ) : null}
                        </div>
                      </div>

                      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-12">
                        <div className="space-y-1 lg:col-span-5">
                          <label
                            htmlFor={`prod-${linea.key}`}
                            className="text-xs font-semibold text-[var(--text-secondary)]"
                          >
                            Producto *
                          </label>
                          <Select
                            id={`prod-${linea.key}`}
                            value={linea.productoId}
                            onChange={(e) =>
                              actualizarLinea(linea.key, {
                                productoId: e.target.value,
                              })
                            }
                            required
                          >
                            <option value="">Seleccione un SKU...</option>
                            {productosCatalogo.map((p) => (
                              <option key={p.id} value={p.id}>
                                {p.codigo} - {p.descripcion} ({p.marca})
                              </option>
                            ))}
                          </Select>
                        </div>

                        <div className="space-y-1 lg:col-span-3">
                          <label
                            htmlFor={`zorig-${linea.key}`}
                            className="text-xs font-semibold text-[var(--text-secondary)]"
                          >
                            {esIngreso ? "Zona Destino *" : "Zona Origen *"}
                          </label>
                          <Select
                            id={`zorig-${linea.key}`}
                            value={zonaEfectiva}
                            onChange={(e) =>
                              actualizarLinea(linea.key, {
                                zonaOrigenId: e.target.value,
                              })
                            }
                            required
                          >
                            {zonasOrigen.length === 0 ? (
                              <option value="">Sin zonas disponibles</option>
                            ) : null}
                            {zonasOrigen.map((z) => (
                              <option key={z.id} value={z.id}>
                                {z.codigo_zona}
                                {z.es_zona_defecto ? " (Defecto)" : ""}
                              </option>
                            ))}
                          </Select>
                        </div>

                        {esTrasladoSede ? (
                          <div className="space-y-1 lg:col-span-2">
                            <label
                              htmlFor={`zdest-${linea.key}`}
                              className="text-xs font-semibold text-[var(--text-secondary)]"
                            >
                              Zona Recepcion
                            </label>
                            <Select
                              id={`zdest-${linea.key}`}
                              value={linea.zonaDestinoId}
                              onChange={(e) =>
                                actualizarLinea(linea.key, {
                                  zonaDestinoId: e.target.value,
                                })
                              }
                            >
                              <option value="">Por defecto (RECEP-01)</option>
                              {zonasDestino.map((z) => (
                                <option key={z.id} value={z.id}>
                                  {z.codigo_zona}
                                </option>
                              ))}
                            </Select>
                          </div>
                        ) : null}

                        <div className="space-y-1 lg:col-span-2">
                          <label
                            htmlFor={`cant-${linea.key}`}
                            className="text-xs font-semibold text-[var(--text-secondary)]"
                          >
                            Cantidad *
                          </label>
                          <Input
                            id={`cant-${linea.key}`}
                            type="number"
                            min={1}
                            step={1}
                            value={linea.cantidad}
                            onChange={(e) =>
                              actualizarLinea(linea.key, {
                                cantidad: e.target.value,
                              })
                            }
                            className="font-tabular"
                            required
                          />
                        </div>

                        {esAdmin && esIngreso ? (
                          <div className="space-y-1 lg:col-span-2">
                            <label
                              htmlFor={`costo-${linea.key}`}
                              className="text-xs font-semibold text-[var(--brand-steel)]"
                            >
                              Costo Unit. USD
                            </label>
                            <Input
                              id={`costo-${linea.key}`}
                              type="number"
                              min={0}
                              step="0.0001"
                              value={linea.costoUnitarioUsd}
                              onChange={(e) =>
                                actualizarLinea(linea.key, {
                                  costoUnitarioUsd: e.target.value,
                                })
                              }
                              className="font-tabular"
                            />
                          </div>
                        ) : null}
                      </div>
                    </div>
                  );
                })}
              </div>

              <div className="flex flex-col gap-2 pt-2 sm:flex-row sm:justify-end">
                <Button type="submit" variant="brand" size="lg" loading={enviando}>
                  <ArrowLeftRight className="h-4 w-4" aria-hidden="true" />
                  <span>
                    {enviando
                      ? "Procesando transaccion..."
                      : "Ejecutar Movimiento de Almacen"}
                  </span>
                </Button>
              </div>
            </CardContent>
          </Card>
        </form>
      )}

      {trasladosEnTransito.length > 0 ? (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">
              Traslados entre Sedes en Transito ({trasladosEnTransito.length})
            </CardTitle>
            <CardDescription>
              Mercaderia despachada desde otra sede pendiente de confirmacion fisica en destino.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            {trasladosEnTransito.map((t) => (
              <div
                key={t.id}
                className="flex flex-col gap-3 rounded-[var(--radius-control)] border border-[var(--border-subtle)] bg-[var(--bg-muted)] p-3 sm:flex-row sm:items-center sm:justify-between"
              >
                <div className="space-y-1 text-xs">
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge variant="warning">EN TRANSITO</Badge>
                    <span className="font-tabular font-bold text-[var(--text-primary)]">
                      Traslado #{t.numero_traslado}
                    </span>
                    <span className="text-[var(--text-secondary)]">
                      {t.almacen_origen_nombre} → {t.almacen_destino_nombre}
                    </span>
                  </div>
                  <p className="text-[var(--text-secondary)]">
                    Motivo: {t.motivo}
                  </p>
                  <p className="text-[var(--text-primary)]">
                    {t.items
                      .map(
                        (it) =>
                          `${it.producto_codigo} (${it.cantidad_enviada} und)`
                      )
                      .join(" · ")}
                  </p>
                </div>
                <Button
                  type="button"
                  variant="brand"
                  size="sm"
                  loading={recibiendoTrasladoId === t.id}
                  onClick={async () => {
                    setErrorMsg(null);
                    setRecibiendoTrasladoId(t.id);
                    try {
                      const res = await recibirTrasladoSedeAction({
                        trasladoId: t.id,
                      });
                      if (!res.ok) {
                        setErrorMsg(res.error.mensajeUsuario);
                        return;
                      }
                      await Promise.all([
                        recargarTraslados(),
                        queryClient.invalidateQueries({
                          queryKey: queryKeys.stockZonas(almacenOrigenId),
                        }),
                      ]);
                    } finally {
                      setRecibiendoTrasladoId(null);
                    }
                  }}
                >
                  <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                  <span>Confirmar Recepcion</span>
                </Button>
              </div>
            ))}
          </CardContent>
        </Card>
      ) : null}
    </div>
  );
}
