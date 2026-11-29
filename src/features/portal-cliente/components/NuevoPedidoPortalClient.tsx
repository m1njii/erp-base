"use client";

import { useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useQueryClient } from "@tanstack/react-query";
import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  FileText,
  ImageOff,
  MapPin,
  Minus,
  Plus,
  Send,
  ShoppingCart,
  Trash2,
  Truck,
} from "lucide-react";
import { crearSolicitudPortalAction } from "@/features/portal-cliente/actions";
import { useCarritoPortal } from "@/features/portal-cliente/components/portal-carrito";
import { redondear } from "@/lib/calculo-fiscal";
import { queryKeys } from "@/lib/query-keys";
import { EmptyState } from "@/components/feedback/EmptyState";
import { SkeletonTable } from "@/components/feedback/SkeletonTable";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { cn } from "@/components/ui/cn";

export interface NuevoPedidoPortalProps {
  empresaId: string;
  tcTiendaVenta: number;
  sedesVisibles: Array<{
    id: string;
    nombre: string;
    direccion: string;
  }>;
  cliente: {
    id: string;
    tipo_documento: string;
    numero_documento: string;
    razon_social: string;
    direccion_fiscal: string;
    condicion_habitual: string;
    dias_credito_autorizados: number;
    es_moroso: boolean;
    bloqueado_venta: boolean;
  };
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
}

const OPCION_MANUAL = "__OTRA_DIRECCION__";

export function NuevoPedidoPortalClient({
  empresaId,
  tcTiendaVenta,
  sedesVisibles,
  cliente,
  direcciones,
  agencias,
}: NuevoPedidoPortalProps) {
  const router = useRouter();
  const queryClient = useQueryClient();

  const {
    items,
    hidratado,
    totalUnidades,
    actualizarCantidad,
    eliminarItem,
    vaciarCarrito,
  } = useCarritoPortal(cliente.id);

  const direccionDefault = useMemo(
    () => direcciones.find((d) => d.es_principal) ?? direcciones[0] ?? null,
    [direcciones]
  );

  const [almacenId, setAlmacenId] = useState<string>(
    sedesVisibles[0]?.id ?? ""
  );
  const [direccionSeleccionadaId, setDireccionSeleccionadaId] =
    useState<string>(direccionDefault ? direccionDefault.id : OPCION_MANUAL);
  const [direccionManual, setDireccionManual] = useState<string>(
    direccionDefault ? "" : cliente.direccion_fiscal
  );
  const [ubigeoManual, setUbigeoManual] = useState<string>("150101");
  const [agenciaTransporteId, setAgenciaTransporteId] = useState<string>("");
  const [moneda, setMoneda] = useState<"USD" | "PEN">("USD");
  const [ordenCompra, setOrdenCompra] = useState<string>("");
  const [observaciones, setObservaciones] = useState<string>("");

  const [submittingTipo, setSubmittingTipo] = useState<
    "PROFORMA" | "PEDIDO" | null
  >(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [fotosConError, setFotosConError] = useState<Record<string, boolean>>(
    {}
  );

  const idempotencyRef = useRef<{ firma: string; key: string } | null>(null);

  const totales = useMemo(() => {
    let totalUsd = 0;
    let totalPen = 0;
    let pesoTotalKg = 0;

    for (const item of items) {
      totalUsd = redondear(
        totalUsd + redondear(item.cantidad * item.puUsdConIgv, 2),
        2
      );
      totalPen = redondear(
        totalPen + redondear(item.cantidad * item.puPenConIgv, 2),
        2
      );
      pesoTotalKg = redondear(
        pesoTotalKg + redondear(item.cantidad * item.pesoKg, 3),
        2
      );
    }

    const subtotalUsd = redondear(totalUsd / 1.18, 2);
    const igvUsd = redondear(totalUsd - subtotalUsd, 2);

    const subtotalPen = redondear(totalPen / 1.18, 2);
    const igvPen = redondear(totalPen - subtotalPen, 2);

    return {
      subtotalUsd,
      igvUsd,
      totalUsd,
      subtotalPen,
      igvPen,
      totalPen,
      pesoTotalKg,
    };
  }, [items]);

  const direccionActiva = useMemo(() => {
    if (direccionSeleccionadaId !== OPCION_MANUAL) {
      const encontrada = direcciones.find(
        (d) => d.id === direccionSeleccionadaId
      );
      if (encontrada) {
        return {
          direccion: encontrada.direccion_entrega,
          ubigeo: encontrada.ubigeo,
        };
      }
    }
    return {
      direccion: direccionManual.trim(),
      ubigeo: ubigeoManual.trim(),
    };
  }, [direccionSeleccionadaId, direcciones, direccionManual, ubigeoManual]);

  const direccionValida = direccionActiva.direccion.length >= 5;
  const ubigeoValido = /^[0-9]{6}$/.test(direccionActiva.ubigeo);

  const obtenerIdempotencyKey = (tipo: "PROFORMA" | "PEDIDO") => {
    const firma = JSON.stringify({
      tipo,
      almacenId,
      direccion: direccionActiva.direccion,
      ubigeo: direccionActiva.ubigeo,
      agenciaTransporteId,
      moneda,
      ordenCompra: ordenCompra.trim(),
      observaciones: observaciones.trim(),
      items: items.map((i) => [i.productoId, i.cantidad]),
    });

    if (idempotencyRef.current && idempotencyRef.current.firma === firma) {
      return idempotencyRef.current.key;
    }
    const nuevaClave = crypto.randomUUID();
    idempotencyRef.current = { firma, key: nuevaClave };
    return nuevaClave;
  };

  const manejarEnviar = async (tipo: "PROFORMA" | "PEDIDO") => {
    setErrorMsg(null);

    if (cliente.bloqueado_venta) {
      setErrorMsg(
        "Su cuenta presenta una restriccion comercial vigente. Comuniquese con su asesor."
      );
      return;
    }

    if (items.length === 0) {
      setErrorMsg("Agregue al menos un producto al carrito antes de continuar.");
      return;
    }

    if (!almacenId) {
      setErrorMsg("Seleccione una sede de despacho disponible.");
      return;
    }

    if (!direccionValida) {
      setErrorMsg(
        "Ingrese una direccion de entrega valida (minimo 5 caracteres)."
      );
      return;
    }

    if (!ubigeoValido) {
      setErrorMsg("El ubigeo de entrega debe tener exactamente 6 digitos.");
      return;
    }

    const obsBase = observaciones.trim();
    const obsFinal =
      moneda === "PEN"
        ? `${obsBase ? `${obsBase} | ` : ""}Moneda preferida portal: PEN (S/)`.slice(
            0,
            500
          )
        : obsBase || undefined;

    setSubmittingTipo(tipo);
    try {
      const res = await crearSolicitudPortalAction({
        tipo,
        empresaId,
        almacenId,
        direccionEntrega: direccionActiva.direccion,
        ubigeoEntrega: direccionActiva.ubigeo,
        agenciaTransporteId: agenciaTransporteId || null,
        ordenCompra: ordenCompra.trim() || undefined,
        observaciones: obsFinal,
        idempotencyKey: obtenerIdempotencyKey(tipo),
        items: items.map((it) => ({
          productoId: it.productoId,
          cantidad: it.cantidad,
        })),
      });

      if (!res.ok) {
        if (!res.error.reintentable) {
          idempotencyRef.current = null;
        }
        setErrorMsg(res.error.mensajeUsuario);
        return;
      }

      vaciarCarrito();
      await queryClient.invalidateQueries({
        queryKey: queryKeys.portalMisPedidos,
      });
      router.push("/portal/mis-pedidos");
      router.refresh();
    } catch {
      setErrorMsg(
        "No se pudo completar el envio por un problema de conexion. Puede reintentar."
      );
    } finally {
      setSubmittingTipo(null);
    }
  };

  if (!hidratado) {
    return (
      <SkeletonTable
        rows={3}
        columns={4}
        label="Cargando productos seleccionados en su carrito..."
      />
    );
  }

  return (
    <div className="space-y-5">
      {/* Encabezado */}
      <section className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <div className="mb-1.5">
            <Link
              href="/portal/catalogo"
              className="inline-flex items-center gap-1.5 text-xs font-semibold text-[var(--brand-steel)] hover:underline"
            >
              <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Seguir explorando el catalogo</span>
            </Link>
          </div>
          <h1 className="text-xl font-bold tracking-tight text-[var(--text-primary)] sm:text-2xl">
            Nuevo Pedido y Proforma
          </h1>
          <p className="text-sm text-[var(--text-secondary)]">
            Revise las cantidades de su carrito, elija su direccion de entrega y
            genere una proforma o envie la solicitud para aprobacion comercial.
          </p>
        </div>

        {items.length > 0 ? (
          <div
            role="group"
            aria-label="Moneda de visualizacion"
            className="inline-flex self-start rounded-[var(--radius-control)] border border-[var(--border-control)] bg-[var(--bg-surface)] p-0.5 sm:self-auto"
          >
            <button
              type="button"
              onClick={() => setMoneda("USD")}
              className={cn(
                "min-h-10 rounded-md px-3 text-xs font-bold transition-colors cursor-pointer",
                moneda === "USD"
                  ? "bg-[var(--brand-steel)] text-white"
                  : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
              )}
            >
              USD ($)
            </button>
            <button
              type="button"
              onClick={() => setMoneda("PEN")}
              className={cn(
                "min-h-10 rounded-md px-3 text-xs font-bold transition-colors cursor-pointer",
                moneda === "PEN"
                  ? "bg-[var(--brand-steel)] text-white"
                  : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
              )}
            >
              PEN (S/)
            </button>
          </div>
        ) : null}
      </section>

      {/* Alertas comerciales del cliente */}
      {cliente.bloqueado_venta ? (
        <div
          role="alert"
          className="flex items-start gap-3 rounded-[var(--radius-surface)] border border-[var(--status-danger-border)] bg-[var(--status-danger-bg)] p-4 text-sm text-[var(--status-danger-fg)]"
        >
          <AlertTriangle
            className="mt-0.5 h-5 w-5 shrink-0"
            aria-hidden="true"
          />
          <div>
            <p className="font-bold">Cuenta con restriccion comercial</p>
            <p className="mt-0.5">
              Actualmente no es posible registrar nuevos pedidos desde el
              portal. Por favor comuniquese con su asesor comercial o el area de
              creditos.
            </p>
          </div>
        </div>
      ) : cliente.es_moroso ? (
        <div
          role="status"
          className="flex items-start gap-3 rounded-[var(--radius-surface)] border border-[var(--status-warning-border)] bg-[var(--status-warning-bg)] p-4 text-sm text-[var(--status-warning-fg)]"
        >
          <AlertTriangle
            className="mt-0.5 h-5 w-5 shrink-0"
            aria-hidden="true"
          />
          <div>
            <p className="font-bold">Saldo vencido pendiente de regularizacion</p>
            <p className="mt-0.5">
              Puede generar su proforma o enviar la solicitud; la aprobacion
              quedara sujeta a evaluacion de creditos.{" "}
              <Link
                href="/portal/estado-cuenta"
                className="font-bold underline"
              >
                Ver estado de cuenta
              </Link>
            </p>
          </div>
        </div>
      ) : null}

      {items.length === 0 ? (
        <EmptyState
          icon={<ShoppingCart className="h-6 w-6" aria-hidden="true" />}
          title="Su carrito esta vacio"
          description="Todavia no ha agregado productos. Explore el catalogo con sus precios asignados para armar una proforma o pedido."
          actionLabel="Ir al Catalogo"
          onAction={() => router.push("/portal/catalogo")}
        />
      ) : (
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-12 lg:items-start">
          {/* Columna izquierda: items + datos de despacho */}
          <div className="space-y-5 lg:col-span-7">
            <Card>
              <CardHeader className="flex-row items-center justify-between gap-2">
                <div>
                  <CardTitle>
                    Productos Seleccionados ({totalUnidades}{" "}
                    {totalUnidades === 1 ? "unidad" : "unidades"})
                  </CardTitle>
                </div>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={vaciarCarrito}
                  disabled={submittingTipo !== null}
                  className="text-[var(--status-danger-fg)] hover:bg-[var(--status-danger-bg)]"
                >
                  <Trash2 className="h-4 w-4" aria-hidden="true" />
                  <span>Vaciar</span>
                </Button>
              </CardHeader>
              <CardContent className="divide-y divide-[var(--border-subtle)] p-0">
                {items.map((item) => {
                  const puActivo =
                    moneda === "PEN" ? item.puPenConIgv : item.puUsdConIgv;
                  const lineaTotal = redondear(item.cantidad * puActivo, 2);
                  const simbolo = moneda === "PEN" ? "S/ " : "US$ ";
                  const fotoRota = Boolean(fotosConError[item.productoId]);

                  return (
                    <div
                      key={item.productoId}
                      className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between"
                    >
                      <div className="flex min-w-0 items-start gap-3">
                        <div className="flex h-16 w-16 shrink-0 items-center justify-center overflow-hidden rounded-[var(--radius-control)] border border-[var(--border-subtle)] bg-[var(--bg-muted)]">
                          {item.urlFoto && !fotoRota ? (
                            <img
                              src={item.urlFoto}
                              alt={item.descripcion}
                              className="h-full w-full object-contain p-1"
                              onError={() =>
                                setFotosConError((prev) => ({
                                  ...prev,
                                  [item.productoId]: true,
                                }))
                              }
                            />
                          ) : (
                            <ImageOff
                              className="h-5 w-5 text-[var(--text-secondary)] opacity-60"
                              aria-hidden="true"
                            />
                          )}
                        </div>

                        <div className="min-w-0 space-y-1">
                          <div className="flex flex-wrap items-center gap-1.5 text-xs text-[var(--text-secondary)]">
                            <span className="font-tabular font-semibold">
                              {item.codigo}
                            </span>
                            <span>|</span>
                            <span className="font-semibold text-[var(--brand-steel)]">
                              {item.marca}
                            </span>
                            {item.atributoPrimario ? (
                              <span>| {item.atributoPrimario}</span>
                            ) : null}
                          </div>
                          <p className="text-sm font-bold leading-snug text-[var(--text-primary)]">
                            {item.descripcion}
                          </p>
                          <p className="font-tabular text-xs text-[var(--text-secondary)]">
                            P.U. {simbolo}
                            {puActivo.toFixed(2)} (IGV inc.)
                            {item.maxDisponible > 0
                              ? ` · Max. ref. ${item.maxDisponible}`
                              : ""}
                          </p>
                        </div>
                      </div>

                      <div className="flex items-center justify-between gap-3 sm:justify-end">
                        <div className="flex items-center rounded-[var(--radius-control)] border border-[var(--border-control)] bg-[var(--bg-surface)]">
                          <button
                            type="button"
                            aria-label={`Disminuir cantidad de ${item.descripcion}`}
                            disabled={submittingTipo !== null}
                            onClick={() =>
                              actualizarCantidad(
                                item.productoId,
                                item.cantidad - 1
                              )
                            }
                            className="inline-flex h-11 w-10 items-center justify-center text-[var(--text-primary)] hover:bg-[var(--bg-muted)] cursor-pointer disabled:opacity-50"
                          >
                            <Minus className="h-4 w-4" aria-hidden="true" />
                          </button>
                          <input
                            type="number"
                            min={1}
                            max={
                              item.maxDisponible > 0
                                ? item.maxDisponible
                                : undefined
                            }
                            aria-label={`Cantidad de ${item.descripcion}`}
                            disabled={submittingTipo !== null}
                            value={item.cantidad}
                            onChange={(e) => {
                              const parsed = Number(e.target.value);
                              if (!Number.isFinite(parsed) || parsed <= 0) {
                                return;
                              }
                              actualizarCantidad(item.productoId, parsed);
                            }}
                            className="h-11 w-12 bg-transparent text-center font-tabular text-sm font-bold text-[var(--text-primary)] focus:outline-none"
                          />
                          <button
                            type="button"
                            aria-label={`Aumentar cantidad de ${item.descripcion}`}
                            disabled={
                              submittingTipo !== null ||
                              (item.maxDisponible > 0 &&
                                item.cantidad >= item.maxDisponible)
                            }
                            onClick={() =>
                              actualizarCantidad(
                                item.productoId,
                                item.cantidad + 1
                              )
                            }
                            className="inline-flex h-11 w-10 items-center justify-center text-[var(--text-primary)] hover:bg-[var(--bg-muted)] cursor-pointer disabled:opacity-50"
                          >
                            <Plus className="h-4 w-4" aria-hidden="true" />
                          </button>
                        </div>

                        <div className="min-w-[88px] text-right font-tabular">
                          <p className="text-sm font-bold text-[var(--brand-crimson)]">
                            {simbolo}
                            {lineaTotal.toFixed(2)}
                          </p>
                          <p className="text-[11px] text-[var(--text-secondary)]">
                            {(item.cantidad * item.pesoKg).toFixed(2)} kg
                          </p>
                        </div>

                        <button
                          type="button"
                          aria-label={`Quitar ${item.descripcion} del carrito`}
                          disabled={submittingTipo !== null}
                          onClick={() => eliminarItem(item.productoId)}
                          className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-[var(--radius-control)] text-[var(--text-secondary)] hover:bg-[var(--status-danger-bg)] hover:text-[var(--status-danger-fg)] cursor-pointer disabled:opacity-50"
                        >
                          <Trash2 className="h-4 w-4" aria-hidden="true" />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </CardContent>
            </Card>

            {/* Datos de entrega y referencia comercial */}
            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-2">
                  <MapPin
                    className="h-4 w-4 text-[var(--brand-crimson)]"
                    aria-hidden="true"
                  />
                  <span>Datos de Despacho y Entrega</span>
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-4">
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <div className="space-y-1.5">
                    <label
                      htmlFor="portal-sede-despacho"
                      className="block text-xs font-semibold text-[var(--text-secondary)]"
                    >
                      Sede / Almacen de Despacho
                    </label>
                    <Select
                      id="portal-sede-despacho"
                      value={almacenId}
                      onChange={(e) => setAlmacenId(e.target.value)}
                      hasError={!almacenId}
                    >
                      {sedesVisibles.length === 0 ? (
                        <option value="">Sin sedes habilitadas</option>
                      ) : (
                        sedesVisibles.map((sede) => (
                          <option key={sede.id} value={sede.id}>
                            {sede.nombre}
                          </option>
                        ))
                      )}
                    </Select>
                    {almacenId ? (
                      <p className="text-[11px] text-[var(--text-secondary)]">
                        {
                          sedesVisibles.find((s) => s.id === almacenId)
                            ?.direccion
                        }
                      </p>
                    ) : null}
                  </div>

                  <div className="space-y-1.5">
                    <label
                      htmlFor="portal-agencia"
                      className="block text-xs font-semibold text-[var(--text-secondary)]"
                    >
                      Agencia de Transporte (Opcional)
                    </label>
                    <Select
                      id="portal-agencia"
                      value={agenciaTransporteId}
                      onChange={(e) => setAgenciaTransporteId(e.target.value)}
                    >
                      <option value="">
                        Sin agencia (entrega local / recojo en sede)
                      </option>
                      {agencias.map((ag) => (
                        <option key={ag.id} value={ag.id}>
                          {ag.razon_social} (RUC {ag.ruc})
                        </option>
                      ))}
                    </Select>
                    {agenciaTransporteId ? (
                      <p className="flex items-center gap-1 text-[11px] text-[var(--text-secondary)]">
                        <Truck className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                        <span>
                          {
                            agencias.find((a) => a.id === agenciaTransporteId)
                              ?.direccion_agencia
                          }
                        </span>
                      </p>
                    ) : null}
                  </div>
                </div>

                <div className="space-y-1.5">
                  <label
                    htmlFor="portal-direccion-select"
                    className="block text-xs font-semibold text-[var(--text-secondary)]"
                  >
                    Direccion de Entrega
                  </label>
                  <Select
                    id="portal-direccion-select"
                    value={direccionSeleccionadaId}
                    onChange={(e) => setDireccionSeleccionadaId(e.target.value)}
                  >
                    {direcciones.map((dir) => (
                      <option key={dir.id} value={dir.id}>
                        {dir.etiqueta}
                        {dir.es_principal ? " (Principal)" : ""} —{" "}
                        {dir.direccion_entrega}
                      </option>
                    ))}
                    <option value={OPCION_MANUAL}>
                      Ingresar otra direccion de entrega
                    </option>
                  </Select>
                </div>

                {direccionSeleccionadaId === OPCION_MANUAL ? (
                  <div className="grid grid-cols-1 gap-3 rounded-[var(--radius-control)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-3 sm:grid-cols-3">
                    <div className="space-y-1 sm:col-span-2">
                      <label
                        htmlFor="portal-direccion-manual"
                        className="block text-xs font-semibold text-[var(--text-secondary)]"
                      >
                        Direccion exacta
                      </label>
                      <Input
                        id="portal-direccion-manual"
                        placeholder="Av. / Jr. / Calle, numero y referencia"
                        maxLength={300}
                        value={direccionManual}
                        onChange={(e) => setDireccionManual(e.target.value)}
                        hasError={!direccionValida}
                      />
                    </div>
                    <div className="space-y-1">
                      <label
                        htmlFor="portal-ubigeo-manual"
                        className="block text-xs font-semibold text-[var(--text-secondary)]"
                      >
                        Ubigeo (6 digitos)
                      </label>
                      <Input
                        id="portal-ubigeo-manual"
                        inputMode="numeric"
                        maxLength={6}
                        placeholder="150101"
                        value={ubigeoManual}
                        onChange={(e) =>
                          setUbigeoManual(
                            e.target.value.replace(/\D/g, "").slice(0, 6)
                          )
                        }
                        hasError={!ubigeoValido}
                      />
                    </div>
                  </div>
                ) : (
                  <div className="rounded-[var(--radius-control)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 py-2 text-xs text-[var(--text-secondary)]">
                    <span className="font-semibold text-[var(--text-primary)]">
                      Destino:{" "}
                    </span>
                    {direccionActiva.direccion} · Ubigeo{" "}
                    <span className="font-tabular font-semibold">
                      {direccionActiva.ubigeo}
                    </span>
                  </div>
                )}

                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <div className="space-y-1.5">
                    <label
                      htmlFor="portal-orden-compra"
                      className="block text-xs font-semibold text-[var(--text-secondary)]"
                    >
                      N° Orden de Compra (Opcional)
                    </label>
                    <Input
                      id="portal-orden-compra"
                      placeholder="Ej. OC-2026-0045"
                      maxLength={50}
                      value={ordenCompra}
                      onChange={(e) => setOrdenCompra(e.target.value)}
                    />
                  </div>

                  <div className="space-y-1.5">
                    <label
                      htmlFor="portal-observaciones"
                      className="block text-xs font-semibold text-[var(--text-secondary)]"
                    >
                      Observaciones de Despacho / Horario (Opcional)
                    </label>
                    <Input
                      id="portal-observaciones"
                      placeholder="Horario de recepcion, contacto en almacen..."
                      maxLength={450}
                      value={observaciones}
                      onChange={(e) => setObservaciones(e.target.value)}
                    />
                  </div>
                </div>
              </CardContent>
            </Card>
          </div>

          {/* Columna derecha: resumen fiscal y confirmacion */}
          <div className="lg:col-span-5 lg:sticky lg:top-28">
            <Card>
              <CardHeader>
                <div className="flex items-center justify-between gap-2">
                  <CardTitle>Resumen del Pedido</CardTitle>
                  <Badge variant="steel">{cliente.condicion_habitual}</Badge>
                </div>
              </CardHeader>
              <CardContent className="space-y-4">
                <div className="space-y-2 rounded-[var(--radius-control)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-3.5 text-sm">
                  <div className="flex items-center justify-between text-[var(--text-secondary)]">
                    <span>Op. Gravada ({moneda})</span>
                    <span className="font-tabular font-semibold text-[var(--text-primary)]">
                      {moneda === "PEN"
                        ? `S/ ${totales.subtotalPen.toFixed(2)}`
                        : `US$ ${totales.subtotalUsd.toFixed(2)}`}
                    </span>
                  </div>
                  <div className="flex items-center justify-between text-[var(--text-secondary)]">
                    <span>IGV 18% ({moneda})</span>
                    <span className="font-tabular font-semibold text-[var(--text-primary)]">
                      {moneda === "PEN"
                        ? `S/ ${totales.igvPen.toFixed(2)}`
                        : `US$ ${totales.igvUsd.toFixed(2)}`}
                    </span>
                  </div>
                  <div className="flex items-baseline justify-between border-t border-[var(--border-subtle)] pt-2.5">
                    <span className="text-base font-bold text-[var(--text-primary)]">
                      Total ({moneda})
                    </span>
                    <span className="font-tabular text-xl font-bold text-[var(--brand-crimson)]">
                      {moneda === "PEN"
                        ? `S/ ${totales.totalPen.toFixed(2)}`
                        : `US$ ${totales.totalUsd.toFixed(2)}`}
                    </span>
                  </div>
                  <div className="flex items-center justify-between text-xs text-[var(--text-secondary)]">
                    <span>
                      Equivalente referencial ({moneda === "PEN" ? "USD" : "PEN"}
                      )
                    </span>
                    <span className="font-tabular font-semibold">
                      {moneda === "PEN"
                        ? `US$ ${totales.totalUsd.toFixed(2)}`
                        : `S/ ${totales.totalPen.toFixed(2)}`}
                    </span>
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-2 text-xs">
                  <div className="rounded-[var(--radius-control)] border border-[var(--border-subtle)] bg-[var(--bg-muted)]/50 px-3 py-2">
                    <span className="block text-[var(--text-secondary)]">
                      Peso Total Est.
                    </span>
                    <span className="font-tabular font-bold text-[var(--text-primary)]">
                      {totales.pesoTotalKg.toFixed(2)} kg
                    </span>
                  </div>
                  <div className="rounded-[var(--radius-control)] border border-[var(--border-subtle)] bg-[var(--bg-muted)]/50 px-3 py-2">
                    <span className="block text-[var(--text-secondary)]">
                      T.C. Tienda Ref.
                    </span>
                    <span className="font-tabular font-bold text-[var(--text-primary)]">
                      S/ {tcTiendaVenta.toFixed(2)}
                    </span>
                  </div>
                </div>

                <p className="text-xs leading-relaxed text-[var(--text-secondary)]">
                  Los precios finales y la disponibilidad se validan en servidor
                  con su tarifa asignada ({cliente.razon_social}). Al confirmar
                  el envio, se limpiara el carrito actual.
                </p>

                {errorMsg ? (
                  <div
                    role="alert"
                    className="rounded-[var(--radius-control)] border border-[var(--status-danger-border)] bg-[var(--status-danger-bg)] px-3 py-2.5 text-xs font-medium text-[var(--status-danger-fg)]"
                  >
                    {errorMsg}
                  </div>
                ) : null}

                <div className="flex flex-col gap-2.5 pt-1">
                  <Button
                    type="button"
                    variant="brand"
                    size="lg"
                    loading={submittingTipo === "PEDIDO"}
                    disabled={
                      submittingTipo !== null ||
                      cliente.bloqueado_venta ||
                      !almacenId ||
                      !direccionValida ||
                      !ubigeoValido
                    }
                    onClick={() => manejarEnviar("PEDIDO")}
                    className="w-full"
                  >
                    <Send className="h-4 w-4" aria-hidden="true" />
                    <span>
                      {submittingTipo === "PEDIDO"
                        ? "Enviando solicitud..."
                        : "Enviar Solicitud de Pedido"}
                    </span>
                  </Button>

                  <Button
                    type="button"
                    variant="outline"
                    size="lg"
                    loading={submittingTipo === "PROFORMA"}
                    disabled={
                      submittingTipo !== null ||
                      cliente.bloqueado_venta ||
                      !almacenId ||
                      !direccionValida ||
                      !ubigeoValido
                    }
                    onClick={() => manejarEnviar("PROFORMA")}
                    className="w-full border-[var(--brand-steel)] text-[var(--brand-steel)] hover:bg-[var(--brand-steel-soft)]"
                  >
                    <FileText className="h-4 w-4" aria-hidden="true" />
                    <span>
                      {submittingTipo === "PROFORMA"
                        ? "Generando proforma..."
                        : "Generar Proforma"}
                    </span>
                  </Button>
                </div>

                <div className="flex items-start gap-2 text-[11px] text-[var(--text-secondary)]">
                  <CheckCircle2
                    className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[var(--status-success-fg)]"
                    aria-hidden="true"
                  />
                  <span>
                    <strong>Generar Proforma</strong> crea una cotizacion formal
                    descargable en PDF. <strong>Enviar Solicitud de Pedido</strong>{" "}
                    la remite a aprobacion comercial y despacho.
                  </span>
                </div>
              </CardContent>
            </Card>
          </div>
        </div>
      )}
    </div>
  );
}
