"use client";

import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import type { ColumnDef } from "@tanstack/react-table";
import {
  Calendar,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Coins,
  FileDown,
  KeyRound,
  Lock,
  Printer,
  RotateCcw,
  Search,
  ShieldAlert,
} from "lucide-react";
import {
  cerrarCajaAction,
  guardarAperturaCajaTcAction,
  listarHistoricoTc,
  obtenerContextoOperativo,
  obtenerResumenCierreCajaAction,
} from "@/features/caja-tc/actions";
import {
  AperturaCajaTcSchema,
  type AperturaCajaTcInput,
} from "@/lib/validaciones/caja-tc";
import { queryKeys } from "@/lib/query-keys";
import type {
  AperturaCajaDTO,
  ContextoOperativoDTO,
  TcHistoricoDTO,
} from "@/server/security/redact";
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
import {
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
} from "@/components/ui/tabs";
import { ResponsiveDataGrid } from "@/components/data-display/ResponsiveDataGrid";

interface HistoricoPageData {
  registros: TcHistoricoDTO[];
  total: number;
  page: number;
  pageSize: number;
}

export function CajaInicialClient({
  contextoInicial,
  fechaHoyLima,
  historicoInicial,
  errorHistoricoInicial,
}: {
  contextoInicial: ContextoOperativoDTO;
  fechaHoyLima: string;
  historicoInicial: HistoricoPageData;
  errorHistoricoInicial: string | null;
}) {
  const router = useRouter();
  const queryClient = useQueryClient();
  const [tabActiva, setTabActiva] = useState<string>("caja-tc");

  // Estado para tab historico
  const [busquedaFecha, setBusquedaFecha] = useState("");
  const [fechaDesde, setFechaDesde] = useState("");
  const [fechaHasta, setFechaHasta] = useState("");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(25);

  // Feedback de guardado
  const [errorAccion, setErrorAccion] = useState<string | null>(null);
  const [resultadoGuardado, setResultadoGuardado] =
    useState<AperturaCajaDTO | null>(null);

  // Estado para tab Cierre de Caja y Arqueo
  const [efectivoFisicoPenInput, setEfectivoFisicoPenInput] = useState<string>("");
  const [efectivoFisicoUsdInput, setEfectivoFisicoUsdInput] = useState<string>("0");
  const [observacionesCierre, setObservacionesCierre] = useState<string>("");
  const [cerrandoCaja, setCerrandoCaja] = useState(false);
  const [errorCierre, setErrorCierre] = useState<string | null>(null);
  const [okCierre, setOkCierre] = useState<string | null>(null);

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

  const puedeEditar =
    contexto.perfil.rol === "ADMIN" ||
    contexto.perfil.rol === "CAJA_CREDITOS";

  const minCajaPen = Number(
    contexto.configuracionOperativa?.caja_monto_minimo_pen ?? 0
  );
  const maxCajaPen = Number(
    contexto.configuracionOperativa?.caja_monto_maximo_pen ?? 50000
  );

  const tcHoyExiste =
    contexto.tcVigente !== null && contexto.tcVigente.fecha === fechaHoyLima;

  const valoresDefecto = useMemo<AperturaCajaTcInput>(
    () => ({
      empresaId: contexto.empresa.id,
      almacenId: contexto.almacenActivo?.id ?? "",
      fecha: fechaHoyLima,
      montoAperturaPen: contexto.aperturaCajaHoy?.monto_apertura_pen ?? 0,
      tcSunatCompra: contexto.tcVigente?.tc_sunat_compra ?? 3.5,
      tcSunatVenta: contexto.tcVigente?.tc_sunat_venta ?? 3.51,
      tcTiendaVenta: contexto.tcVigente?.tc_tienda_venta ?? 3.51,
      motivo: contexto.tcVigente
        ? "Actualizacion de caja inicial y T.C. del dia"
        : "Apertura diaria de caja y T.C.",
      pinSupervisor: "",
    }),
    [contexto, fechaHoyLima]
  );

  const {
    register,
    handleSubmit,
    reset,
    watch,
    formState: { errors, isSubmitting },
  } = useForm<AperturaCajaTcInput>({
    resolver: zodResolver(AperturaCajaTcSchema),
    defaultValues: valoresDefecto,
  });

  // Sincronizar almacenId si el usuario cambia tienda activa en la barra superior
  useEffect(() => {
    reset(valoresDefecto);
  }, [valoresDefecto, reset]);

  const montoPenObservado = Number(watch("montoAperturaPen") || 0);
  const tcTiendaObservado = Number(watch("tcTiendaVenta") || 0);
  const tcSunatCompraObs = Number(watch("tcSunatCompra") || 0);
  const tcSunatVentaObs = Number(watch("tcSunatVenta") || 0);

  const equivalenteUsd =
    tcTiendaObservado > 0 ? montoPenObservado / tcTiendaObservado : 0;

  const tcModificadoHoy =
    tcHoyExiste &&
    contexto.tcVigente !== null &&
    (Math.abs(tcSunatCompraObs - contexto.tcVigente.tc_sunat_compra) > 0.0001 ||
      Math.abs(tcSunatVentaObs - contexto.tcVigente.tc_sunat_venta) > 0.0001 ||
      Math.abs(tcTiendaObservado - contexto.tcVigente.tc_tienda_venta) >
        0.0001);

  const onSubmit = async (valores: AperturaCajaTcInput) => {
    setErrorAccion(null);
    setResultadoGuardado(null);

    if (
      valores.montoAperturaPen < minCajaPen ||
      valores.montoAperturaPen > maxCajaPen
    ) {
      setErrorAccion(
        `El monto de apertura (S/ ${valores.montoAperturaPen.toFixed(2)}) debe ubicarse entre S/ ${minCajaPen.toFixed(2)} y S/ ${maxCajaPen.toFixed(2)} configurados por administracion.`
      );
      return;
    }

    if (tcModificadoHoy && !valores.pinSupervisor?.trim()) {
      setErrorAccion(
        "El Tipo de Cambio del dia ya fue fijado. Ingrese el PIN de supervisor para autorizar la modificacion."
      );
      return;
    }

    const res = await guardarAperturaCajaTcAction({
      ...valores,
      pinSupervisor: valores.pinSupervisor?.trim() || undefined,
    });

    if (!res.ok) {
      setErrorAccion(res.error.mensajeUsuario);
      return;
    }

    setResultadoGuardado(res.datos);
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: queryKeys.contextoOperativo }),
      queryClient.invalidateQueries({ queryKey: ["tc-historico"] }),
      queryClient.invalidateQueries({ queryKey: ["cierre-caja"] }),
    ]);
    router.refresh();
  };

  const [fechaCierre, setFechaCierre] = useState(fechaHoyLima);

  const {
    data: cierreData,
    isLoading: cargandoCierre,
    error: errorCierreQuery,
    refetch: recargarCierre,
  } = useQuery({
    queryKey: ["cierre-caja", contexto.almacenActivo?.id ?? "none", fechaCierre],
    queryFn: async () => {
      if (!contexto.almacenActivo?.id) return null;
      const res = await obtenerResumenCierreCajaAction(
        contexto.almacenActivo.id,
        fechaCierre
      );
      if (!res.ok) throw new Error(res.error.mensajeUsuario);
      return res.datos;
    },
    enabled: Boolean(contexto.almacenActivo?.id) && puedeEditar,
    staleTime: 15_000,
  });

  useEffect(() => {
    if (!cierreData) return;
    if (cierreData.efectivoFisicoPenGuardado !== null) {
      setEfectivoFisicoPenInput(String(cierreData.efectivoFisicoPenGuardado));
    } else if (efectivoFisicoPenInput === "") {
      setEfectivoFisicoPenInput(String(cierreData.esperadoEfectivoPen));
    }
    if (cierreData.efectivoFisicoUsdGuardado !== null) {
      setEfectivoFisicoUsdInput(String(cierreData.efectivoFisicoUsdGuardado));
    }
  }, [cierreData, efectivoFisicoPenInput]);

  const fisicoPenObs = Number(efectivoFisicoPenInput || 0);
  const fisicoUsdObs = Number(efectivoFisicoUsdInput || 0);
  const difPenCalc = cierreData
    ? Number((fisicoPenObs - cierreData.esperadoEfectivoPen).toFixed(2))
    : 0;
  const difUsdCalc = cierreData
    ? Number((fisicoUsdObs - cierreData.esperadoEfectivoUsd).toFixed(2))
    : 0;

  const ejecutarCierreCaja = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!contexto.almacenActivo?.id) return;
    setErrorCierre(null);
    setOkCierre(null);

    if (!Number.isFinite(fisicoPenObs) || fisicoPenObs < 0) {
      setErrorCierre("Ingrese un monto de efectivo fisico PEN valido >= 0.");
      return;
    }
    if (!Number.isFinite(fisicoUsdObs) || fisicoUsdObs < 0) {
      setErrorCierre("Ingrese un monto de efectivo fisico USD valido >= 0.");
      return;
    }

    setCerrandoCaja(true);
    try {
      const res = await cerrarCajaAction({
        almacenId: contexto.almacenActivo.id,
        fecha: fechaCierre,
        efectivoFisicoPen: fisicoPenObs,
        efectivoFisicoUsd: fisicoUsdObs,
        observaciones: observacionesCierre.trim() || undefined,
      });
      if (!res.ok) {
        setErrorCierre(res.error.mensajeUsuario);
        return;
      }
      setOkCierre(
        `Cierre de caja registrado (${fechaCierre}). Diferencia PEN: S/ ${difPenCalc.toFixed(2)} | USD: US$ ${difUsdCalc.toFixed(2)}.`
      );
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["cierre-caja"] }),
        queryClient.invalidateQueries({ queryKey: queryKeys.contextoOperativo }),
      ]);
      router.refresh();
    } finally {
      setCerrandoCaja(false);
    }
  };

  // Query de Tipo de Cambio Historico
  const filtrosQuery = useMemo(
    () => ({
      empresaId: contexto.empresa.id,
      page,
      pageSize,
      fechaDesde: fechaDesde || undefined,
      fechaHasta: fechaHasta || undefined,
      busqueda: busquedaFecha.trim() || undefined,
    }),
    [contexto.empresa.id, page, pageSize, fechaDesde, fechaHasta, busquedaFecha]
  );

  const esFiltroInicial =
    page === 1 &&
    pageSize === 25 &&
    !fechaDesde &&
    !fechaHasta &&
    !busquedaFecha.trim();

  const {
    data: historicoData,
    isLoading: cargandoHistorico,
    error: errorHistoricoQuery,
    refetch: recargarHistorico,
  } = useQuery({
    queryKey: queryKeys.tcHistorico(filtrosQuery),
    queryFn: async () => {
      const res = await listarHistoricoTc(filtrosQuery);
      if (!res.ok) {
        throw new Error(res.error.mensajeUsuario);
      }
      return res.datos;
    },
    initialData: esFiltroInicial && !errorHistoricoInicial ? historicoInicial : undefined,
    staleTime: 60_000,
  });

  const columnasHistorico = useMemo<ColumnDef<TcHistoricoDTO, unknown>[]>(
    () => [
      {
        accessorKey: "fecha",
        header: "Fecha",
        cell: ({ row }) => (
          <span className="font-tabular font-semibold">
            {row.original.fecha}
          </span>
        ),
      },
      {
        accessorKey: "tc_sunat_compra",
        header: "SUNAT Compra",
        cell: ({ row }) => (
          <span className="font-tabular">
            S/ {row.original.tc_sunat_compra.toFixed(4)}
          </span>
        ),
      },
      {
        accessorKey: "tc_sunat_venta",
        header: "SUNAT Venta",
        cell: ({ row }) => (
          <span className="font-tabular">
            S/ {row.original.tc_sunat_venta.toFixed(4)}
          </span>
        ),
      },
      {
        accessorKey: "tc_tienda_venta",
        header: "T.C. Tienda",
        cell: ({ row }) => (
          <span className="font-tabular font-bold text-[var(--brand-crimson)]">
            S/ {row.original.tc_tienda_venta.toFixed(4)}
          </span>
        ),
      },
      {
        accessorKey: "almacen_nombre",
        header: "Sede",
        cell: ({ row }) => (
          <span className="text-xs font-medium">
            {row.original.almacen_nombre ?? "GLOBAL EMPRESA"}
          </span>
        ),
      },
      {
        accessorKey: "vigente",
        header: "Estado",
        cell: ({ row }) =>
          row.original.vigente && row.original.fecha === fechaHoyLima ? (
            <Badge variant="success">Vigente Hoy</Badge>
          ) : row.original.vigente ? (
            <Badge variant="warning">Ultimo (Dia anterior)</Badge>
          ) : (
            <Badge variant="neutral">Historico</Badge>
          ),
      },
      {
        accessorKey: "autorizado_por_nombre",
        header: "Autorizado por",
        cell: ({ row }) => (
          <span className="text-xs text-[var(--text-secondary)]">
            {row.original.autorizado_por_nombre ?? "Sistema"}
          </span>
        ),
      },
      {
        accessorKey: "motivo_cambio",
        header: "Motivo",
        enableSorting: false,
        cell: ({ row }) => (
          <span className="block max-w-[220px] truncate text-xs text-[var(--text-secondary)]">
            {row.original.motivo_cambio ?? "Sin detalle"}
          </span>
        ),
      },
    ],
    []
  );

  const registros = historicoData?.registros ?? [];
  const totalRegistros = historicoData?.total ?? 0;
  const totalPaginas = Math.max(1, Math.ceil(totalRegistros / pageSize));

  return (
    <div className="space-y-5">
      {/* Encabezado de vista */}
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-xl font-bold tracking-tight text-[var(--text-primary)] sm:text-2xl">
            Caja Inicial y Tipo de Cambio
          </h1>
          <p className="text-sm text-[var(--text-secondary)]">
            Control de apertura diaria por sede y tasas comerciales/tributarias
            (Tienda vs. SUNAT).
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Badge variant="steel" className="font-tabular">
            <Calendar className="h-3.5 w-3.5" aria-hidden="true" />
            {fechaHoyLima}
          </Badge>
          {contexto.almacenActivo ? (
            <Badge variant="brand">
              {contexto.almacenActivo.codigo_tienda}:
              {contexto.almacenActivo.nombre}
            </Badge>
          ) : null}
        </div>
      </div>

      <Tabs value={tabActiva} onValueChange={setTabActiva}>
        <TabsList ariaLabel="Secciones de Caja Inicial y Tipo de Cambio">
          <TabsTrigger value="caja-tc">Caja Inicial &amp; T.C. del Dia</TabsTrigger>
          <TabsTrigger value="cierre-caja">Cierre de Caja y Arqueo</TabsTrigger>
          <TabsTrigger value="historico">Tipo de Cambio Historico</TabsTrigger>
        </TabsList>

        {/* Pestana 1: Caja Inicial & T.C. del Dia */}
        <TabsContent value="caja-tc" className="space-y-4">
          {!puedeEditar ? (
            <div
              role="status"
              className="flex items-start gap-3 rounded-[var(--radius-surface)] border border-[var(--status-warning-border)] bg-[var(--status-warning-bg)] p-4 text-sm text-[var(--status-warning-fg)]"
            >
              <ShieldAlert className="mt-0.5 h-5 w-5 shrink-0" aria-hidden="true" />
              <div>
                <p className="font-semibold">Modo solo lectura</p>
                <p className="mt-0.5">
                  La apertura de caja y modificacion del Tipo de Cambio estan
                  restringidas a los roles Admin y Caja/Creditos.
                </p>
              </div>
            </div>
          ) : null}

          <div className="grid gap-5 lg:grid-cols-12">
            {/* Formulario principal */}
            <Card className="lg:col-span-8">
              <CardHeader>
                <CardTitle>Apertura Diaria y Fijacion de T.C.</CardTitle>
                <CardDescription>
                  Defina el monto inicial en Soles y las tasas de cambio vigentes
                  para{" "}
                  <strong>
                    {contexto.almacenActivo
                      ? `${contexto.almacenActivo.codigo_tienda}:${contexto.almacenActivo.nombre}`
                      : "la sede activa"}
                  </strong>
                  .
                </CardDescription>
              </CardHeader>
              <CardContent>
                <form
                  onSubmit={handleSubmit(onSubmit)}
                  noValidate
                  className="space-y-5"
                >
                  <input type="hidden" {...register("empresaId")} />
                  <input type="hidden" {...register("almacenId")} />
                  <input type="hidden" {...register("fecha")} />

                  {errorAccion ? (
                    <div
                      role="alert"
                      className="rounded-[var(--radius-control)] border border-[var(--status-danger-border)] bg-[var(--status-danger-bg)] px-4 py-3 text-sm font-medium text-[var(--status-danger-fg)]"
                    >
                      {errorAccion}
                    </div>
                  ) : null}

                  {resultadoGuardado ? (
                    <div
                      role="status"
                      className="flex items-start gap-2.5 rounded-[var(--radius-control)] border border-[var(--status-success-border)] bg-[var(--status-success-bg)] px-4 py-3 text-sm text-[var(--status-success-fg)]"
                    >
                      <CheckCircle2
                        className="mt-0.5 h-5 w-5 shrink-0"
                        aria-hidden="true"
                      />
                      <div>
                        <p className="font-semibold">
                          Apertura de caja y tipo de cambio guardados
                          correctamente.
                        </p>
                        <p className="mt-0.5 font-tabular text-xs">
                          Monto S/{" "}
                          {resultadoGuardado.monto_apertura_pen.toFixed(2)} | T.C.
                          Tienda S/{" "}
                          {resultadoGuardado.tc_tienda_venta.toFixed(4)} | T.C.
                          SUNAT S/{" "}
                          {resultadoGuardado.tc_sunat_venta.toFixed(4)}
                        </p>
                      </div>
                    </div>
                  ) : null}

                  {/* Monto Apertura PEN + Equivalente USD */}
                  <div className="grid gap-4 sm:grid-cols-2">
                    <div className="space-y-1.5">
                      <label
                        htmlFor="montoAperturaPen"
                        className="block text-sm font-semibold text-[var(--text-primary)]"
                      >
                        Monto Apertura Caja (S/ PEN)
                      </label>
                      <Input
                        id="montoAperturaPen"
                        type="number"
                        step="0.01"
                        min={minCajaPen}
                        max={maxCajaPen}
                        disabled={!puedeEditar}
                        hasError={Boolean(errors.montoAperturaPen)}
                        className="font-tabular"
                        {...register("montoAperturaPen")}
                      />
                      <p className="font-tabular text-xs text-[var(--text-secondary)]">
                        Rango permitido por administracion: S/ {minCajaPen.toFixed(2)} a S/{" "}
                        {maxCajaPen.toFixed(2)}
                      </p>
                      {errors.montoAperturaPen ? (
                        <p role="alert" className="text-xs text-[#b91c1c]">
                          {errors.montoAperturaPen.message}
                        </p>
                      ) : null}
                    </div>

                    <div className="space-y-1.5">
                      <span className="block text-sm font-semibold text-[var(--text-primary)]">
                        Equivalente Referencial (US$ USD)
                      </span>
                      <div className="flex min-h-11 items-center justify-between rounded-[var(--radius-control)] border border-[var(--border-subtle)] bg-[var(--bg-muted)] px-3 py-2 font-tabular text-sm font-semibold text-[var(--text-primary)]">
                        <span>US$ {equivalenteUsd.toFixed(2)}</span>
                        <span className="text-xs font-normal text-[var(--text-secondary)]">
                          al T.C. Tienda
                        </span>
                      </div>
                    </div>
                  </div>

                  {/* Tasas SUNAT Compra/Venta y Tienda Venta */}
                  <div className="grid gap-4 sm:grid-cols-3">
                    <div className="space-y-1.5">
                      <label
                        htmlFor="tcSunatCompra"
                        className="block text-sm font-semibold text-[var(--text-primary)]"
                      >
                        T.C. SUNAT Compra
                      </label>
                      <Input
                        id="tcSunatCompra"
                        type="number"
                        step="0.0001"
                        min="0.0001"
                        disabled={!puedeEditar}
                        hasError={Boolean(errors.tcSunatCompra)}
                        className="font-tabular"
                        {...register("tcSunatCompra")}
                      />
                      {errors.tcSunatCompra ? (
                        <p role="alert" className="text-xs text-[#b91c1c]">
                          {errors.tcSunatCompra.message}
                        </p>
                      ) : null}
                    </div>

                    <div className="space-y-1.5">
                      <label
                        htmlFor="tcSunatVenta"
                        className="block text-sm font-semibold text-[var(--text-primary)]"
                      >
                        T.C. SUNAT Venta
                      </label>
                      <Input
                        id="tcSunatVenta"
                        type="number"
                        step="0.0001"
                        min="0.0001"
                        disabled={!puedeEditar}
                        hasError={Boolean(errors.tcSunatVenta)}
                        className="font-tabular"
                        {...register("tcSunatVenta")}
                      />
                      {errors.tcSunatVenta ? (
                        <p role="alert" className="text-xs text-[#b91c1c]">
                          {errors.tcSunatVenta.message}
                        </p>
                      ) : null}
                    </div>

                    <div className="space-y-1.5">
                      <label
                        htmlFor="tcTiendaVenta"
                        className="block text-sm font-semibold text-[var(--brand-crimson)]"
                      >
                        T.C. Tienda Venta
                      </label>
                      <Input
                        id="tcTiendaVenta"
                        type="number"
                        step="0.0001"
                        min="0.0001"
                        disabled={!puedeEditar}
                        hasError={Boolean(errors.tcTiendaVenta)}
                        className="font-tabular font-bold"
                        {...register("tcTiendaVenta")}
                      />
                      {errors.tcTiendaVenta ? (
                        <p role="alert" className="text-xs text-[#b91c1c]">
                          {errors.tcTiendaVenta.message}
                        </p>
                      ) : null}
                    </div>
                  </div>

                  {/* Motivo */}
                  <div className="space-y-1.5">
                    <label
                      htmlFor="motivo"
                      className="block text-sm font-semibold text-[var(--text-primary)]"
                    >
                      Motivo de apertura o ajuste
                    </label>
                    <Input
                      id="motivo"
                      type="text"
                      disabled={!puedeEditar}
                      placeholder="Indique el motivo operativo del registro o cambio de tasa"
                      hasError={Boolean(errors.motivo)}
                      {...register("motivo")}
                    />
                    {errors.motivo ? (
                      <p role="alert" className="text-xs text-[#b91c1c]">
                        {errors.motivo.message}
                      </p>
                    ) : null}
                  </div>

                  {/* PIN Supervisor (exigido si ya existe T.C. hoy y se modifica) */}
                  <div
                    className={`space-y-1.5 rounded-[var(--radius-control)] border p-3.5 ${
                      tcModificadoHoy
                        ? "border-[var(--status-warning-border)] bg-[var(--status-warning-bg)]"
                        : "border-[var(--border-subtle)] bg-[var(--bg-muted)]/60"
                    }`}
                  >
                    <label
                      htmlFor="pinSupervisor"
                      className="flex items-center gap-1.5 text-sm font-semibold text-[var(--text-primary)]"
                    >
                      <KeyRound className="h-4 w-4" aria-hidden="true" />
                      <span>
                        PIN de Supervisor{" "}
                        {tcModificadoHoy
                          ? "(Obligatorio al modificar T.C. vigente)"
                          : "(Opcional para primera apertura)"}
                      </span>
                    </label>
                    <Input
                      id="pinSupervisor"
                      type="password"
                      autoComplete="off"
                      disabled={!puedeEditar}
                      placeholder="Ingrese PIN de supervisor (ej. 1234)"
                      hasError={Boolean(errors.pinSupervisor)}
                      className="bg-[var(--bg-surface)]"
                      {...register("pinSupervisor")}
                    />
                    <p className="text-xs text-[var(--text-secondary)]">
                      Por auditoria, cualquier modificacion posterior sobre un
                      Tipo de Cambio ya fijado en el dia requiere autorizacion
                      con PIN.
                    </p>
                  </div>

                  {puedeEditar ? (
                    <div className="flex flex-col-reverse gap-2.5 pt-2 sm:flex-row sm:justify-end">
                      <Button
                        type="button"
                        variant="outline"
                        size="md"
                        onClick={() => {
                          setErrorAccion(null);
                          setResultadoGuardado(null);
                          reset(valoresDefecto);
                        }}
                      >
                        <RotateCcw className="h-4 w-4" aria-hidden="true" />
                        Restablecer
                      </Button>
                      <Button
                        type="submit"
                        variant="brand"
                        size="md"
                        loading={isSubmitting}
                        disabled={!contexto.almacenActivo}
                      >
                        <Coins className="h-4 w-4" aria-hidden="true" />
                        {isSubmitting
                          ? "Guardando..."
                          : "Actualizar Caja y T.C."}
                      </Button>
                    </div>
                  ) : null}
                </form>
              </CardContent>
            </Card>

            {/* Resumen del estado actual del dia */}
            <Card className="lg:col-span-4 h-fit">
              <CardHeader>
                <CardTitle className="text-base">Estado Actual del Dia</CardTitle>
                <CardDescription>
                  Informacion vigente en base de datos para su sede.
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-3 text-sm">
                <div className="flex items-center justify-between border-b border-[var(--border-subtle)] pb-2.5">
                  <span className="text-[var(--text-secondary)]">Caja hoy</span>
                  {contexto.aperturaCajaHoy ? (
                    <Badge variant="success">
                      {contexto.aperturaCajaHoy.estado}
                    </Badge>
                  ) : (
                    <Badge variant="warning">SIN APERTURA</Badge>
                  )}
                </div>

                <div className="flex items-center justify-between border-b border-[var(--border-subtle)] pb-2.5">
                  <span className="text-[var(--text-secondary)]">
                    Monto apertura
                  </span>
                  <span className="font-tabular font-bold">
                    {contexto.aperturaCajaHoy
                      ? `S/ ${contexto.aperturaCajaHoy.monto_apertura_pen.toFixed(2)}`
                      : "S/ 0.00"}
                  </span>
                </div>

                <div className="flex items-center justify-between border-b border-[var(--border-subtle)] pb-2.5">
                  <span className="text-[var(--text-secondary)]">
                    T.C. Tienda vigente
                  </span>
                  <span className="font-tabular font-bold text-[var(--brand-crimson)]">
                    {contexto.tcVigente
                      ? `S/ ${contexto.tcVigente.tc_tienda_venta.toFixed(4)}`
                      : "No definido"}
                  </span>
                </div>

                <div className="flex items-center justify-between border-b border-[var(--border-subtle)] pb-2.5">
                  <span className="text-[var(--text-secondary)]">
                    SUNAT Compra / Venta
                  </span>
                  <span className="font-tabular font-semibold">
                    {contexto.tcVigente
                      ? `${contexto.tcVigente.tc_sunat_compra.toFixed(4)} / ${contexto.tcVigente.tc_sunat_venta.toFixed(4)}`
                      : "Sin registro"}
                  </span>
                </div>

                {contexto.tcVigente?.motivo_cambio ? (
                  <div className="rounded-md bg-[var(--bg-muted)] p-3 text-xs text-[var(--text-secondary)]">
                    <p className="font-semibold text-[var(--text-primary)]">
                      Ultimo motivo registrado:
                    </p>
                    <p className="mt-0.5">{contexto.tcVigente.motivo_cambio}</p>
                  </div>
                ) : null}
              </CardContent>
            </Card>
          </div>
        </TabsContent>

        {/* Pestana 2: Cierre de Caja y Arqueo */}
        <TabsContent value="cierre-caja" className="space-y-4">
          {!puedeEditar ? (
            <div
              role="status"
              className="rounded-[var(--radius-surface)] border border-[var(--status-warning-border)] bg-[var(--status-warning-bg)] p-4 text-sm text-[var(--status-warning-fg)]"
            >
              Solo ADMIN o CAJA_CREDITOS pueden ejecutar el cierre y arqueo de caja.
            </div>
          ) : (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="text-base font-bold text-[var(--text-primary)]">
                    Consolidado del Dia ({fechaHoyLima})
                  </h2>
                  <p className="text-xs text-[var(--text-secondary)]">
                    Ingresos en PEN y USD desglosados por contado efectivo, transferencia/Yape/Plin, tarjeta, letras cobradas y credito emitido.
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <Input
                    type="date"
                    value={fechaCierre}
                    onChange={(e) => {
                      if (e.target.value) setFechaCierre(e.target.value);
                    }}
                    className="w-36 text-xs"
                    aria-label="Fecha de cierre de caja"
                  />
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => recargarCierre()}
                  >
                    <RotateCcw className="h-4 w-4" aria-hidden="true" />
                    <span>Actualizar Totales</span>
                  </Button>
                  {contexto.almacenActivo?.id ? (
                    <>
                      <a
                        href={`/api/caja/cierre/pdf?almacenId=${encodeURIComponent(contexto.almacenActivo.id)}&fecha=${encodeURIComponent(fechaCierre)}`}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex min-h-10 items-center gap-1.5 rounded-[var(--radius-control)] border border-[var(--border-control)] bg-[var(--bg-surface)] px-3 text-xs font-semibold text-[var(--text-primary)] hover:bg-[var(--bg-muted)]"
                      >
                        <Printer className="h-4 w-4" aria-hidden="true" />
                        <span>Vista Imprimible</span>
                      </a>
                      <a
                        href={`/api/caja/cierre/pdf?almacenId=${encodeURIComponent(contexto.almacenActivo.id)}&fecha=${encodeURIComponent(fechaCierre)}&download=1`}
                        className="inline-flex min-h-10 items-center gap-1.5 rounded-[var(--radius-control)] border border-[var(--brand-steel)] bg-[var(--brand-steel-soft)] px-3 text-xs font-semibold text-[var(--brand-steel)] hover:bg-[var(--bg-subtle)]"
                      >
                        <FileDown className="h-4 w-4" aria-hidden="true" />
                        <span>Descargar PDF</span>
                      </a>
                    </>
                  ) : null}
                </div>
              </div>

              {cierreData?.aperturasAbiertasAnteriores &&
              cierreData.aperturasAbiertasAnteriores.length > 0 ? (
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-[var(--radius-control)] border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-900">
                  <span>
                    Cajas de dias anteriores aun en estado <strong>ABIERTA</strong>:{" "}
                    {cierreData.aperturasAbiertasAnteriores
                      .map((a) => a.fecha)
                      .join(", ")}
                  </span>
                  <div className="flex flex-wrap gap-1.5">
                    {cierreData.aperturasAbiertasAnteriores.map((a) => (
                      <Button
                        key={a.id}
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() => setFechaCierre(a.fecha)}
                        className="h-7 border-amber-400 bg-white px-2 text-[11px]"
                      >
                        Cerrar {a.fecha}
                      </Button>
                    ))}
                  </div>
                </div>
              ) : null}

              {errorCierreQuery ? (
                <div
                  role="alert"
                  className="rounded-[var(--radius-control)] border border-[var(--status-danger-border)] bg-[var(--status-danger-bg)] px-4 py-3 text-xs font-medium text-[var(--status-danger-fg)]"
                >
                  {errorCierreQuery instanceof Error
                    ? errorCierreQuery.message
                    : "Error cargando cierre de caja"}
                </div>
              ) : null}

              {cargandoCierre || !cierreData ? (
                <Card>
                  <CardContent className="py-8 text-center text-sm text-[var(--text-secondary)]">
                    Calculando movimientos del dia...
                  </CardContent>
                </Card>
              ) : (
                <>
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
                    <Card>
                      <CardContent className="p-4 space-y-1 font-tabular">
                        <p className="text-xs font-semibold uppercase tracking-wider text-[var(--text-secondary)]">
                          Fondo Apertura
                        </p>
                        <p className="text-lg font-bold text-[var(--text-primary)]">
                          S/ {cierreData.aperturaPen.toFixed(2)}
                        </p>
                        <p className="text-xs text-[var(--text-secondary)]">
                          US$ {cierreData.aperturaUsd.toFixed(2)}
                        </p>
                      </CardContent>
                    </Card>

                    <Card>
                      <CardContent className="p-4 space-y-1 font-tabular">
                        <p className="text-xs font-semibold uppercase tracking-wider text-[var(--text-secondary)]">
                          Contado Efectivo
                        </p>
                        <p className="text-lg font-bold text-[var(--status-success-fg)]">
                          S/ {cierreData.contadoEfectivoPen.toFixed(2)}
                        </p>
                        <p className="text-xs text-[var(--text-secondary)]">
                          US$ {cierreData.contadoEfectivoUsd.toFixed(2)}
                        </p>
                      </CardContent>
                    </Card>

                    <Card>
                      <CardContent className="p-4 space-y-1 font-tabular">
                        <p className="text-xs font-semibold uppercase tracking-wider text-[var(--text-secondary)]">
                          Transferencia / Yape / Plin
                        </p>
                        <p className="text-lg font-bold text-[var(--brand-steel)]">
                          S/ {cierreData.transferenciaYapePlinPen.toFixed(2)}
                        </p>
                        <p className="text-xs text-[var(--text-secondary)]">
                          US$ {cierreData.transferenciaYapePlinUsd.toFixed(2)}
                        </p>
                      </CardContent>
                    </Card>

                    <Card>
                      <CardContent className="p-4 space-y-1 font-tabular">
                        <p className="text-xs font-semibold uppercase tracking-wider text-[var(--text-secondary)]">
                          Tarjeta (POS)
                        </p>
                        <p className="text-lg font-bold text-[var(--text-primary)]">
                          S/ {cierreData.tarjetaPen.toFixed(2)}
                        </p>
                        <p className="text-xs text-[var(--text-secondary)]">
                          US$ {cierreData.tarjetaUsd.toFixed(2)}
                        </p>
                      </CardContent>
                    </Card>

                    <Card>
                      <CardContent className="p-4 space-y-1 font-tabular">
                        <p className="text-xs font-semibold uppercase tracking-wider text-[var(--text-secondary)]">
                          Credito Emitido (Por Cobrar)
                        </p>
                        <p className="text-lg font-bold text-[var(--status-warning-fg)]">
                          S/ {cierreData.creditoPen.toFixed(2)}
                        </p>
                        <p className="text-xs text-[var(--text-secondary)]">
                          US$ {cierreData.creditoUsd.toFixed(2)}
                        </p>
                      </CardContent>
                    </Card>

                    <Card>
                      <CardContent className="p-4 space-y-1 font-tabular">
                        <p className="text-xs font-semibold uppercase tracking-wider text-[var(--text-secondary)]">
                          Letras Cobradas
                        </p>
                        <p className="text-lg font-bold text-[var(--text-primary)]">
                          S/ {cierreData.letrasCobradasPen.toFixed(2)}
                        </p>
                        <p className="text-xs text-[var(--text-secondary)]">
                          US$ {cierreData.letrasCobradasUsd.toFixed(2)}
                        </p>
                      </CardContent>
                    </Card>
                  </div>

                  <Card>
                    <CardHeader>
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <CardTitle className="text-base">
                            Arqueo Fisico de Efectivo y Cierre
                          </CardTitle>
                          <CardDescription>
                            Efectivo esperado = Fondo Apertura + Ventas Contado Efectivo + Abonos Efectivo ({cierreData.cantidadComprobantes} comprobante(s), {cierreData.cantidadPagos} abono(s) hoy).
                          </CardDescription>
                        </div>
                        <Badge
                          variant={
                            cierreData.cajaEstado === "CERRADA"
                              ? "success"
                              : cierreData.cajaEstado === "ABIERTA"
                                ? "steel"
                                : "warning"
                          }
                        >
                          {cierreData.cajaEstado}
                        </Badge>
                      </div>
                    </CardHeader>
                    <CardContent>
                      <form onSubmit={ejecutarCierreCaja} className="space-y-4">
                        {errorCierre ? (
                          <div
                            role="alert"
                            className="rounded-[var(--radius-control)] border border-[var(--status-danger-border)] bg-[var(--status-danger-bg)] px-4 py-3 text-sm font-medium text-[var(--status-danger-fg)]"
                          >
                            {errorCierre}
                          </div>
                        ) : null}
                        {okCierre ? (
                          <div
                            role="status"
                            className="rounded-[var(--radius-control)] border border-[var(--status-success-border)] bg-[var(--status-success-bg)] px-4 py-3 text-sm font-medium text-[var(--status-success-fg)]"
                          >
                            {okCierre}
                          </div>
                        ) : null}

                        <div className="grid grid-cols-1 gap-4 rounded-[var(--radius-control)] border border-[var(--border-subtle)] bg-[var(--bg-muted)] p-4 sm:grid-cols-2">
                          <div>
                            <p className="text-xs text-[var(--text-secondary)]">
                              Efectivo Esperado en Caja (PEN)
                            </p>
                            <p className="font-tabular text-xl font-bold text-[var(--text-primary)]">
                              S/ {cierreData.esperadoEfectivoPen.toFixed(2)}
                            </p>
                          </div>
                          <div>
                            <p className="text-xs text-[var(--text-secondary)]">
                              Efectivo Esperado en Caja (USD)
                            </p>
                            <p className="font-tabular text-xl font-bold text-[var(--text-primary)]">
                              US$ {cierreData.esperadoEfectivoUsd.toFixed(2)}
                            </p>
                            <p className="font-tabular text-[11px] text-[var(--text-secondary)]">
                              Incluye adelantos pedidos: US${" "}
                              {cierreData.adelantosPedidosUsd.toFixed(2)}
                            </p>
                          </div>
                        </div>

                        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                          <div className="space-y-1.5">
                            <label
                              htmlFor="cierre-fisico-pen"
                              className="text-sm font-semibold text-[var(--text-primary)]"
                            >
                              Efectivo Fisico Contado (S/ PEN) *
                            </label>
                            <Input
                              id="cierre-fisico-pen"
                              type="number"
                              min={0}
                              step="0.01"
                              value={efectivoFisicoPenInput}
                              onChange={(e) => setEfectivoFisicoPenInput(e.target.value)}
                              className="font-tabular"
                              required
                            />
                            <p className="font-tabular text-xs font-semibold">
                              Diferencia PEN:{" "}
                              <span
                                className={
                                  difPenCalc === 0
                                    ? "text-[var(--status-success-fg)]"
                                    : difPenCalc > 0
                                      ? "text-[var(--brand-steel)]"
                                      : "text-[var(--status-danger-fg)]"
                                }
                              >
                                {difPenCalc > 0
                                  ? `Sobrante +S/ ${difPenCalc.toFixed(2)}`
                                  : difPenCalc < 0
                                    ? `Faltante -S/ ${Math.abs(difPenCalc).toFixed(2)}`
                                    : "Cuadre exacto (S/ 0.00)"}
                              </span>
                            </p>
                          </div>

                          <div className="space-y-1.5">
                            <label
                              htmlFor="cierre-fisico-usd"
                              className="text-sm font-semibold text-[var(--text-primary)]"
                            >
                              Efectivo Fisico Contado (US$ USD)
                            </label>
                            <Input
                              id="cierre-fisico-usd"
                              type="number"
                              min={0}
                              step="0.01"
                              value={efectivoFisicoUsdInput}
                              onChange={(e) => setEfectivoFisicoUsdInput(e.target.value)}
                              className="font-tabular"
                              required
                            />
                            <p className="font-tabular text-xs font-semibold">
                              Diferencia USD:{" "}
                              <span
                                className={
                                  difUsdCalc === 0
                                    ? "text-[var(--status-success-fg)]"
                                    : difUsdCalc > 0
                                      ? "text-[var(--brand-steel)]"
                                      : "text-[var(--status-danger-fg)]"
                                }
                              >
                                {difUsdCalc > 0
                                  ? `Sobrante +US$ ${difUsdCalc.toFixed(2)}`
                                  : difUsdCalc < 0
                                    ? `Faltante -US$ ${Math.abs(difUsdCalc).toFixed(2)}`
                                    : "Cuadre exacto (US$ 0.00)"}
                              </span>
                            </p>
                          </div>
                        </div>

                        <div className="space-y-1.5">
                          <label
                            htmlFor="cierre-observaciones"
                            className="text-sm font-semibold text-[var(--text-primary)]"
                          >
                            Observaciones del Arqueo
                          </label>
                          <Input
                            id="cierre-observaciones"
                            value={observacionesCierre}
                            onChange={(e) => setObservacionesCierre(e.target.value)}
                            placeholder="Ej: Arqueo de cierre turno tarde sin observaciones"
                            maxLength={500}
                          />
                        </div>

                        <div className="flex flex-wrap justify-end gap-2">
                          <Button
                            type="submit"
                            variant="brand"
                            loading={cerrandoCaja}
                            disabled={cierreData.cajaEstado === "SIN_APERTURA"}
                          >
                            <Lock className="h-4 w-4" aria-hidden="true" />
                            <span>
                              {cierreData.cajaEstado === "CERRADA"
                                ? "Actualizar Cierre y Arqueo"
                                : "Cerrar Caja y Registrar Arqueo"}
                            </span>
                          </Button>
                        </div>
                      </form>
                    </CardContent>
                  </Card>
                </>
              )}
            </div>
          )}
        </TabsContent>

        {/* Pestana 3: Tipo de Cambio Historico */}
        <TabsContent value="historico" className="space-y-4">
          <Card>
            <CardHeader>
              <CardTitle className="text-base">
                Consulta Historica de Tipos de Cambio
              </CardTitle>
              <CardDescription>
                Busque por fecha exacta o rango de fechas y ajuste el tamano de
                pagina.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              {/* Filtros responsivos */}
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
                <div className="space-y-1">
                  <label
                    htmlFor="filtro-busqueda-fecha"
                    className="block text-xs font-semibold text-[var(--text-secondary)]"
                  >
                    Fecha exacta (YYYY-MM-DD)
                  </label>
                  <div className="relative">
                    <Search
                      aria-hidden="true"
                      className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--text-secondary)]"
                    />
                    <Input
                      id="filtro-busqueda-fecha"
                      type="date"
                      value={busquedaFecha}
                      onChange={(e) => {
                        setBusquedaFecha(e.target.value);
                        setPage(1);
                      }}
                      className="pl-9 font-tabular"
                    />
                  </div>
                </div>

                <div className="space-y-1">
                  <label
                    htmlFor="filtro-fecha-desde"
                    className="block text-xs font-semibold text-[var(--text-secondary)]"
                  >
                    Desde
                  </label>
                  <Input
                    id="filtro-fecha-desde"
                    type="date"
                    value={fechaDesde}
                    onChange={(e) => {
                      setFechaDesde(e.target.value);
                      setPage(1);
                    }}
                    className="font-tabular"
                  />
                </div>

                <div className="space-y-1">
                  <label
                    htmlFor="filtro-fecha-hasta"
                    className="block text-xs font-semibold text-[var(--text-secondary)]"
                  >
                    Hasta
                  </label>
                  <Input
                    id="filtro-fecha-hasta"
                    type="date"
                    value={fechaHasta}
                    onChange={(e) => {
                      setFechaHasta(e.target.value);
                      setPage(1);
                    }}
                    className="font-tabular"
                  />
                </div>

                <div className="space-y-1">
                  <label
                    htmlFor="filtro-page-size"
                    className="block text-xs font-semibold text-[var(--text-secondary)]"
                  >
                    Registros por pagina
                  </label>
                  <Select
                    id="filtro-page-size"
                    value={String(pageSize)}
                    onChange={(e) => {
                      setPageSize(Number(e.target.value));
                      setPage(1);
                    }}
                  >
                    <option value="10">10 registros</option>
                    <option value="25">25 registros</option>
                    <option value="50">50 registros</option>
                    <option value="100">100 registros</option>
                  </Select>
                </div>
              </div>

              {busquedaFecha || fechaDesde || fechaHasta ? (
                <div className="flex justify-end">
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={() => {
                      setBusquedaFecha("");
                      setFechaDesde("");
                      setFechaHasta("");
                      setPage(1);
                    }}
                  >
                    Limpiar filtros
                  </Button>
                </div>
              ) : null}

              <ResponsiveDataGrid
                data={registros}
                columns={columnasHistorico}
                getRowId={(row) => row.id}
                isLoading={cargandoHistorico}
                loadingLabel="Cargando historico de tipos de cambio..."
                error={
                  errorHistoricoQuery || errorHistoricoInicial
                    ? {
                        message:
                          errorHistoricoQuery instanceof Error
                            ? errorHistoricoQuery.message
                            : errorHistoricoInicial ??
                              "Error al cargar historico.",
                        onRetry: () => void recargarHistorico(),
                      }
                    : null
                }
                empty={{
                  title: "Sin registros de tipo de cambio",
                  description:
                    "No se encontraron tasas de cambio para los filtros de fecha indicados.",
                  actionLabel:
                    busquedaFecha || fechaDesde || fechaHasta
                      ? "Limpiar filtros"
                      : undefined,
                  onAction:
                    busquedaFecha || fechaDesde || fechaHasta
                      ? () => {
                          setBusquedaFecha("");
                          setFechaDesde("");
                          setFechaHasta("");
                          setPage(1);
                        }
                      : undefined,
                }}
                caption="Historico de tipos de cambio SUNAT y Tienda"
                renderMobileCard={(item) => (
                  <div className="space-y-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-tabular text-sm font-bold text-[var(--text-primary)]">
                        {item.fecha}
                      </span>
                      {item.vigente && item.fecha === fechaHoyLima ? (
                        <Badge variant="success">Vigente Hoy</Badge>
                      ) : item.vigente ? (
                        <Badge variant="warning">Ultimo (Dia anterior)</Badge>
                      ) : (
                        <Badge variant="neutral">Historico</Badge>
                      )}
                    </div>

                    <div className="grid grid-cols-3 gap-2 rounded-md bg-[var(--bg-muted)] p-2.5 text-xs">
                      <div>
                        <p className="text-[var(--text-secondary)]">Compra</p>
                        <p className="font-tabular font-semibold">
                          S/ {item.tc_sunat_compra.toFixed(4)}
                        </p>
                      </div>
                      <div>
                        <p className="text-[var(--text-secondary)]">Venta</p>
                        <p className="font-tabular font-semibold">
                          S/ {item.tc_sunat_venta.toFixed(4)}
                        </p>
                      </div>
                      <div>
                        <p className="text-[var(--text-secondary)]">Tienda</p>
                        <p className="font-tabular font-bold text-[var(--brand-crimson)]">
                          S/ {item.tc_tienda_venta.toFixed(4)}
                        </p>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[var(--text-secondary)]">
                      <span>{item.almacen_nombre ?? "GLOBAL EMPRESA"}</span>
                      <span>{item.autorizado_por_nombre ?? "Sistema"}</span>
                    </div>
                    {item.motivo_cambio ? (
                      <p className="text-xs text-[var(--text-secondary)]">
                        {item.motivo_cambio}
                      </p>
                    ) : null}
                  </div>
                )}
              />

              {/* Paginacion accesible */}
              {totalRegistros > 0 ? (
                <div className="flex flex-col items-center justify-between gap-3 border-t border-[var(--border-subtle)] pt-3 sm:flex-row">
                  <p className="text-xs text-[var(--text-secondary)] font-tabular">
                    Pagina {page} de {totalPaginas} ({totalRegistros} registros)
                  </p>
                  <div className="flex items-center gap-2">
                    <Button
                      variant="outline"
                      size="sm"
                      disabled={page <= 1}
                      onClick={() => setPage((p) => Math.max(1, p - 1))}
                    >
                      <ChevronLeft className="h-4 w-4" aria-hidden="true" />
                      Anterior
                    </Button>
                    <Button
                      variant="outline"
                      size="sm"
                      disabled={page >= totalPaginas}
                      onClick={() =>
                        setPage((p) => Math.min(totalPaginas, p + 1))
                      }
                    >
                      Siguiente
                      <ChevronRight className="h-4 w-4" aria-hidden="true" />
                    </Button>
                  </div>
                </div>
              ) : null}
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>
    </div>
  );
}
