"use client";

import { useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import type { ColumnDef } from "@tanstack/react-table";
import {
  Banknote,
  CheckCircle2,
  CreditCard,
  Edit3,
  Eye,
  History,
  RotateCcw,
  Search,
  ShieldAlert,
} from "lucide-react";
import {
  actualizarCreditoClienteAction,
  actualizarEstadoLetraAction,
  buscarClientesAction,
  listarCobranzasPendientesAction,
  listarHistorialCreditoClienteAction,
  registrarPagoCobranzaAction,
  revertirPagoCobranzaAction,
  type ClienteMaestroDTO,
  type ComprobantePendienteCobranzaDTO,
  type HistorialCreditoCambioDTO,
} from "@/features/creditos-clientes/actions";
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

type FiltroEstadoCredito = "TODOS" | "CREDITO" | "MOROSOS" | "BLOQUEADOS";

function formatearFechaHoraLima(iso: string | null | undefined): string {
  if (!iso) return "-";
  return new Intl.DateTimeFormat("es-PE", {
    timeZone: "America/Lima",
    dateStyle: "short",
    timeStyle: "short",
  }).format(new Date(iso));
}

function resumirValoresAuditoria(
  obj: Record<string, unknown> | null
): Array<[string, string]> {
  if (!obj) return [];
  const labels: Record<string, string> = {
    condicion_habitual: "Condicion",
    dias_credito_autorizados: "Dias",
    linea_credito_usd: "Linea USD",
    es_moroso: "Moroso",
    bloqueado_venta: "Bloqueado",
    deuda_actual_usd: "Deuda USD",
    saldo_comprobante_usd: "Saldo Comp.",
    abono_usd: "Abono USD",
    metodo_pago: "Metodo",
    numero_letra: "Letra",
    estado_letra: "Est. Letra",
    comprobante: "Doc.",
  };
  return Object.entries(obj)
    .filter(([, v]) => v !== null && v !== undefined)
    .map(([k, v]) => [
      labels[k] ?? k,
      typeof v === "boolean" ? (v ? "Si" : "No") : String(v),
    ]);
}

export function CreditosClient({
  contextoInicial,
  clientesIniciales,
  errorInicial,
}: {
  contextoInicial: ContextoOperativoDTO;
  clientesIniciales: ClienteMaestroDTO[];
  errorInicial: string | null;
}) {
  const queryClient = useQueryClient();
  const rol = contextoInicial.perfil.rol;
  const puedeEditarCredito = rol === "ADMIN" || rol === "CAJA_CREDITOS";

  const [qInput, setQInput] = useState("");
  const [qAplicada, setQAplicada] = useState("");
  const [tabActiva, setTabActiva] = useState<string>("cartera");
  const [filtroEstado, setFiltroEstado] =
    useState<FiltroEstadoCredito>("TODOS");

  // Modal Editar Credito
  const [clienteEdit, setClienteEdit] = useState<ClienteMaestroDTO | null>(null);
  const [condicionHabitual, setCondicionHabitual] = useState<
    "CONTADO" | "CREDITO"
  >("CONTADO");
  const [diasCredito, setDiasCredito] = useState("0");
  const [lineaCreditoUsd, setLineaCreditoUsd] = useState("0");
  const [esMoroso, setEsMoroso] = useState(false);
  const [bloqueadoVenta, setBloqueadoVenta] = useState(false);
  const [motivo, setMotivo] = useState("");
  const [guardando, setGuardando] = useState(false);
  const [errorModal, setErrorModal] = useState<string | null>(null);
  const [mensajeOk, setMensajeOk] = useState<string | null>(null);

  // Modal Ojito (Historial ultimos 10 cambios)
  const [clienteHistorial, setClienteHistorial] =
    useState<ClienteMaestroDTO | null>(null);
  const [historialCambios, setHistorialCambios] = useState<
    HistorialCreditoCambioDTO[]
  >([]);
  const [cargandoHistorial, setCargandoHistorial] = useState(false);
  const [errorHistorial, setErrorHistorial] = useState<string | null>(null);

  // Modal Registrar Pago / Abono y Gestion de Letras
  const [modalAbonoAbierto, setModalAbonoAbierto] = useState(false);
  const [comprobanteAbonoId, setComprobanteAbonoId] = useState("");
  const [metodoPago, setMetodoPago] = useState<
    "EFECTIVO" | "TRANSFERENCIA" | "YAPE_PLIN" | "TARJETA" | "LETRA"
  >("EFECTIVO");
  const [monedaAbono, setMonedaAbono] = useState<"USD" | "PEN">("USD");
  const [montoAbono, setMontoAbono] = useState("");
  const [numeroOperacion, setNumeroOperacion] = useState("");
  const [numeroLetra, setNumeroLetra] = useState("");
  const [fechaVencimientoLetra, setFechaVencimientoLetra] = useState("");
  const [estadoLetra, setEstadoLetra] = useState<
    "EMITIDA" | "POR_VENCER" | "COBRADA" | "PROTESTADA"
  >("COBRADA");
  const [observacionAbono, setObservacionAbono] = useState("");
  const [registrandoAbono, setRegistrandoAbono] = useState(false);
  const [errorAbono, setErrorAbono] = useState<string | null>(null);
  const [actualizandoLetraId, setActualizandoLetraId] = useState<string | null>(
    null
  );

  const {
    data: clientes = [],
    isLoading,
    isFetching,
    error,
    refetch,
  } = useQuery({
    queryKey: ["creditos-clientes", qAplicada],
    queryFn: async () => {
      const res = await buscarClientesAction(qAplicada);
      if (!res.ok) throw new Error(res.error.mensajeUsuario);
      return res.datos;
    },
    initialData:
      qAplicada === "" && !errorInicial ? clientesIniciales : undefined,
    staleTime: 20_000,
  });

  const {
    data: cobranzasData,
    isLoading: cargandoCobranzas,
    refetch: recargarCobranzas,
  } = useQuery({
    queryKey: ["cobranzas-pendientes"],
    queryFn: async () => {
      const res = await listarCobranzasPendientesAction();
      if (!res.ok) throw new Error(res.error.mensajeUsuario);
      return res.datos;
    },
    staleTime: 15_000,
  });

  const comprobantesPendientes = cobranzasData?.comprobantesPendientes ?? [];
  const pagosRecientes = cobranzasData?.pagosRecientes ?? [];

  const [pagoRevertirId, setPagoRevertirId] = useState<string | null>(null);
  const [motivoReversion, setMotivoReversion] = useState("");
  const [revirtiendoPago, setRevirtiendoPago] = useState(false);
  const [errorReversion, setErrorReversion] = useState<string | null>(null);

  const resumen = useMemo(() => {
    let conCredito = 0;
    let morosos = 0;
    let bloqueados = 0;
    let deudaTotalUsd = 0;

    for (const c of clientes) {
      if (c.condicion_habitual === "CREDITO" || c.linea_credito_usd > 0) {
        conCredito += 1;
      }
      if (c.es_moroso) morosos += 1;
      if (c.bloqueado_venta) bloqueados += 1;
      deudaTotalUsd += c.deuda_actual_usd;
    }

    return {
      total: clientes.length,
      conCredito,
      morosos,
      bloqueados,
      deudaTotalUsd,
    };
  }, [clientes]);

  const clientesFiltrados = useMemo(() => {
    return clientes.filter((c) => {
      if (filtroEstado === "CREDITO") {
        return c.condicion_habitual === "CREDITO" || c.linea_credito_usd > 0;
      }
      if (filtroEstado === "MOROSOS") return c.es_moroso;
      if (filtroEstado === "BLOQUEADOS") return c.bloqueado_venta;
      return true;
    });
  }, [clientes, filtroEstado]);

  const abrirModalEditar = (c: ClienteMaestroDTO) => {
    setErrorModal(null);
    setClienteEdit(c);
    setCondicionHabitual(c.condicion_habitual);
    setDiasCredito(String(c.dias_credito_autorizados));
    setLineaCreditoUsd(String(c.linea_credito_usd));
    setEsMoroso(c.es_moroso);
    setBloqueadoVenta(c.bloqueado_venta);
    setMotivo("");
  };

  const abrirModalHistorial = async (c: ClienteMaestroDTO) => {
    setClienteHistorial(c);
    setHistorialCambios([]);
    setErrorHistorial(null);
    setCargandoHistorial(true);
    try {
      const res = await listarHistorialCreditoClienteAction(c.id);
      if (!res.ok) {
        setErrorHistorial(res.error.mensajeUsuario);
        return;
      }
      setHistorialCambios(res.datos);
    } finally {
      setCargandoHistorial(false);
    }
  };

  const abrirModalAbono = (preset?: {
    comprobanteId?: string;
    clienteId?: string;
  }) => {
    setErrorAbono(null);
    let seleccionado: ComprobantePendienteCobranzaDTO | undefined;
    if (preset?.comprobanteId) {
      seleccionado = comprobantesPendientes.find(
        (cp) => cp.id === preset.comprobanteId
      );
    } else if (preset?.clienteId) {
      seleccionado = comprobantesPendientes.find(
        (cp) => cp.cliente_id === preset.clienteId
      );
    } else {
      seleccionado = comprobantesPendientes[0];
    }

    setComprobanteAbonoId(seleccionado?.id ?? "");
    setMetodoPago("EFECTIVO");
    setMonedaAbono("USD");
    setMontoAbono(
      seleccionado ? String(seleccionado.saldo_pendiente_usd.toFixed(2)) : ""
    );
    setNumeroOperacion("");
    setNumeroLetra("");
    setFechaVencimientoLetra("");
    setEstadoLetra("COBRADA");
    setObservacionAbono("");
    setModalAbonoAbierto(true);
  };

  const comprobanteAbonoActual = useMemo(
    () =>
      comprobantesPendientes.find((c) => c.id === comprobanteAbonoId) ?? null,
    [comprobantesPendientes, comprobanteAbonoId]
  );

  const registrarAbonoSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorAbono(null);

    if (!comprobanteAbonoId) {
      setErrorAbono("Seleccione un comprobante pendiente de cobro.");
      return;
    }
    const montoNum = Number(montoAbono);
    if (!Number.isFinite(montoNum) || montoNum <= 0) {
      setErrorAbono("Ingrese un monto valido mayor a 0.");
      return;
    }
    if (metodoPago === "LETRA" && !numeroLetra.trim()) {
      setErrorAbono("Ingrese el numero de letra.");
      return;
    }

    setRegistrandoAbono(true);
    try {
      const res = await registrarPagoCobranzaAction({
        comprobanteId: comprobanteAbonoId,
        metodoPago,
        moneda: monedaAbono,
        monto: montoNum,
        numeroOperacion: numeroOperacion.trim() || null,
        numeroLetra: metodoPago === "LETRA" ? numeroLetra.trim() : null,
        fechaVencimientoLetra:
          metodoPago === "LETRA" && fechaVencimientoLetra
            ? fechaVencimientoLetra
            : null,
        estadoLetra: metodoPago === "LETRA" ? estadoLetra : null,
        observacion: observacionAbono.trim() || null,
      });

      if (!res.ok) {
        setErrorAbono(res.error.mensajeUsuario);
        return;
      }

      const aplicadoUsd = Number(res.datos.monto_aplicado_usd ?? 0);
      const deudaNueva = Number(res.datos.deuda_actual_cliente_usd ?? 0);
      setMensajeOk(
        `Abono registrado (-US$ ${aplicadoUsd.toFixed(2)}). Nueva deuda del cliente: US$ ${deudaNueva.toFixed(2)}.`
      );
      setModalAbonoAbierto(false);
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["creditos-clientes"] }),
        queryClient.invalidateQueries({ queryKey: ["cobranzas-pendientes"] }),
        queryClient.invalidateQueries({ queryKey: ["cuenta-corriente"] }),
      ]);
    } finally {
      setRegistrandoAbono(false);
    }
  };

  const cambiarEstadoLetra = async (
    pagoId: string,
    nuevoEstado: "EMITIDA" | "POR_VENCER" | "COBRADA" | "PROTESTADA"
  ) => {
    setActualizandoLetraId(pagoId);
    try {
      const res = await actualizarEstadoLetraAction({
        pagoId,
        estadoLetra: nuevoEstado,
      });
      if (res.ok) {
        setMensajeOk(`Estado de letra actualizado a ${res.datos.estado_letra}.`);
        await Promise.all([
          queryClient.invalidateQueries({ queryKey: ["cobranzas-pendientes"] }),
          queryClient.invalidateQueries({ queryKey: ["creditos-clientes"] }),
        ]);
      }
    } finally {
      setActualizandoLetraId(null);
    }
  };

  const guardarCredito = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!clienteEdit) return;
    setErrorModal(null);

    const dias = Number.parseInt(diasCredito, 10);
    const linea = Number(lineaCreditoUsd);
    if (!Number.isFinite(dias) || dias < 0 || dias > 365) {
      setErrorModal("Los dias de credito deben estar entre 0 y 365.");
      return;
    }
    if (!Number.isFinite(linea) || linea < 0) {
      setErrorModal("La linea de credito USD debe ser mayor o igual a 0.");
      return;
    }
    if (motivo.trim().length < 5) {
      setErrorModal("Indique el motivo del cambio (minimo 5 caracteres).");
      return;
    }

    setGuardando(true);
    try {
      const res = await actualizarCreditoClienteAction({
        clienteId: clienteEdit.id,
        condicionHabitual,
        diasCreditoAutorizados: dias,
        lineaCreditoUsd: linea,
        esMoroso,
        bloqueadoVenta,
        motivo: motivo.trim(),
      });

      if (!res.ok) {
        setErrorModal(res.error.mensajeUsuario);
        return;
      }

      setMensajeOk(
        `Credito actualizado para ${clienteEdit.razon_social} (Linea: $${res.datos.lineaCreditoUsd.toFixed(2)}).`
      );
      setClienteEdit(null);
      await queryClient.invalidateQueries({ queryKey: ["creditos-clientes"] });
    } finally {
      setGuardando(false);
    }
  };

  const columns: ColumnDef<ClienteMaestroDTO, unknown>[] = [
    {
      accessorKey: "numero_documento",
      header: "Documento",
      cell: ({ row }) => (
        <div className="space-y-0.5 font-tabular text-xs">
          <p className="font-bold text-[var(--text-primary)]">
            {row.original.numero_documento}
          </p>
          <p className="text-[var(--text-secondary)]">
            {row.original.tipo_documento}
          </p>
        </div>
      ),
    },
    {
      accessorKey: "razon_social",
      header: "Cliente",
      cell: ({ row }) => (
        <div className="min-w-[220px] space-y-0.5">
          <p className="font-semibold text-[var(--text-primary)]">
            {row.original.razon_social}
          </p>
          <p className="text-xs text-[var(--text-secondary)]">
            {row.original.nombre_comercial ?? row.original.direccion_fiscal}
          </p>
        </div>
      ),
    },
    {
      id: "condicion",
      header: "Condicion",
      cell: ({ row }) => (
        <div className="space-y-0.5 text-xs">
          <Badge
            variant={
              row.original.condicion_habitual === "CREDITO"
                ? "steel"
                : "neutral"
            }
          >
            {row.original.condicion_habitual}
          </Badge>
          <p className="font-tabular text-[var(--text-secondary)]">
            {row.original.dias_credito_autorizados} dias
          </p>
        </div>
      ),
    },
    {
      accessorKey: "linea_credito_usd",
      header: "Linea USD",
      cell: ({ row }) => (
        <span className="font-tabular text-xs font-semibold">
          ${row.original.linea_credito_usd.toFixed(2)}
        </span>
      ),
    },
    {
      accessorKey: "deuda_actual_usd",
      header: "Deuda USD",
      cell: ({ row }) => (
        <span
          className={cn(
            "font-tabular text-xs font-bold",
            row.original.deuda_actual_usd > 0
              ? "text-[var(--status-danger-fg)]"
              : "text-[var(--text-primary)]"
          )}
        >
          ${row.original.deuda_actual_usd.toFixed(2)}
        </span>
      ),
    },
    {
      accessorKey: "credito_disponible_usd",
      header: "Disponible USD",
      cell: ({ row }) => (
        <span className="font-tabular text-xs font-semibold text-[var(--status-success-fg)]">
          ${row.original.credito_disponible_usd.toFixed(2)}
        </span>
      ),
    },
    {
      id: "estado_riesgo",
      header: "Estado",
      cell: ({ row }) => (
        <div className="flex flex-wrap gap-1">
          {row.original.bloqueado_venta ? (
            <Badge variant="danger">Bloqueado</Badge>
          ) : null}
          {row.original.es_moroso ? (
            <Badge variant="warning">Moroso</Badge>
          ) : null}
          {!row.original.bloqueado_venta && !row.original.es_moroso ? (
            <Badge variant="success">Habilitado</Badge>
          ) : null}
        </div>
      ),
    },
    {
      id: "ultima_actualizacion",
      header: "Ultima Actualizacion",
      cell: ({ row }) => {
        const ult = row.original.ultima_actualizacion_credito;
        if (!ult) {
          return (
            <span className="text-xs text-[var(--text-secondary)]">
              Sin cambios
            </span>
          );
        }
        return (
          <div className="max-w-[190px] space-y-0.5 text-xs">
            <p className="font-tabular font-semibold text-[var(--text-primary)]">
              {formatearFechaHoraLima(ult.ocurrido_en)}
            </p>
            <p className="truncate text-[var(--text-secondary)]" title={ult.motivo ?? ult.accion}>
              {ult.usuario_nombre ?? "Sistema"} · {ult.motivo ?? ult.accion}
            </p>
          </div>
        );
      },
    },
    {
      id: "acciones",
      header: "Acciones",
      cell: ({ row }) => (
        <div className="flex flex-wrap items-center gap-1.5">
          <Button
            type="button"
            variant="outline"
            size="sm"
            aria-label={`Ver ultimos 10 cambios de ${row.original.razon_social}`}
            title="Ver ultimos 10 cambios"
            onClick={() => abrirModalHistorial(row.original)}
          >
            <Eye className="h-3.5 w-3.5" aria-hidden="true" />
          </Button>
          {puedeEditarCredito ? (
            <>
              <Button
                type="button"
                variant="outline"
                size="sm"
                aria-label={`Editar credito de ${row.original.razon_social}`}
                title="Editar credito"
                onClick={() => abrirModalEditar(row.original)}
              >
                <Edit3 className="h-3.5 w-3.5" aria-hidden="true" />
              </Button>
              {row.original.deuda_actual_usd > 0 ? (
                <Button
                  type="button"
                  variant="brand"
                  size="sm"
                  onClick={() =>
                    abrirModalAbono({ clienteId: row.original.id })
                  }
                >
                  <Banknote className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Abonar</span>
                </Button>
              ) : null}
            </>
          ) : null}
        </div>
      ),
    },
  ];

  const columnasPendientes: ColumnDef<ComprobantePendienteCobranzaDTO, unknown>[] = [
    {
      accessorKey: "numero_formateado",
      header: "Comprobante",
      cell: ({ row }) => (
        <div className="space-y-0.5 text-xs">
          <p className="font-tabular text-sm font-bold text-[var(--text-primary)]">
            {row.original.numero_formateado}
          </p>
          <p className="text-[var(--text-secondary)]">{row.original.tipo}</p>
        </div>
      ),
    },
    {
      accessorKey: "cliente_razon_social",
      header: "Cliente",
      cell: ({ row }) => (
        <div className="space-y-0.5 text-xs">
          <p className="font-semibold text-[var(--text-primary)]">
            {row.original.cliente_razon_social}
          </p>
          <p className="font-tabular text-[var(--text-secondary)]">
            Doc: {row.original.cliente_documento}
          </p>
        </div>
      ),
    },
    {
      accessorKey: "fecha_vencimiento",
      header: "Vencimiento",
      cell: ({ row }) => (
        <span className="font-tabular text-xs">
          {row.original.fecha_vencimiento.slice(0, 10)}
        </span>
      ),
    },
    {
      accessorKey: "total_usd",
      header: "Total USD",
      cell: ({ row }) => (
        <span className="font-tabular text-xs">
          US$ {row.original.total_usd.toFixed(2)}
        </span>
      ),
    },
    {
      accessorKey: "saldo_pendiente_usd",
      header: "Saldo Pendiente",
      cell: ({ row }) => (
        <span className="font-tabular text-xs font-bold text-[var(--status-danger-fg)]">
          US$ {row.original.saldo_pendiente_usd.toFixed(2)}
        </span>
      ),
    },
    ...(puedeEditarCredito
      ? [
          {
            id: "cobrar",
            header: "Cobranza",
            cell: ({
              row,
            }: {
              row: { original: ComprobantePendienteCobranzaDTO };
            }) => (
              <Button
                type="button"
                size="sm"
                variant="brand"
                onClick={() =>
                  abrirModalAbono({ comprobanteId: row.original.id })
                }
              >
                <Banknote className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Registrar Pago / Abono</span>
              </Button>
            ),
          } satisfies ColumnDef<ComprobantePendienteCobranzaDTO, unknown>,
        ]
      : []),
  ];

  const errorActual = error
    ? {
        title: "No se pudo cargar clientes",
        message: error.message,
        onRetry: () => refetch(),
      }
    : errorInicial && qAplicada === ""
      ? {
          title: "Error inicial en creditos",
          message: errorInicial,
          onRetry: () => refetch(),
        }
      : null;

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wider text-[var(--brand-crimson)]">
            Cartera y Riesgo Comercial
          </p>
          <h1 className="text-xl font-bold tracking-tight text-[var(--text-primary)] sm:text-2xl">
            Clientes y Lineas de Credito
          </h1>
          <p className="text-sm text-[var(--text-secondary)]">
            Directorio de clientes, saldo por cobrar en USD, control de morosidad y bloqueo de despacho.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {puedeEditarCredito ? (
            <Button
              type="button"
              variant="brand"
              disabled={comprobantesPendientes.length === 0}
              onClick={() => abrirModalAbono()}
            >
              <Banknote className="h-4 w-4" aria-hidden="true" />
              <span>Registrar Pago / Abono</span>
            </Button>
          ) : null}
          <Button
            type="button"
            variant="outline"
            loading={isFetching}
            onClick={() => {
              refetch();
              recargarCobranzas();
            }}
          >
            <RotateCcw className="h-4 w-4" aria-hidden="true" />
            <span>Actualizar</span>
          </Button>
        </div>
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

      {/* Indicadores reales del directorio cargado */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Card>
          <CardContent className="p-4">
            <p className="text-xs font-medium text-[var(--text-secondary)]">
              Clientes en Directorio
            </p>
            <p className="mt-1 font-tabular text-2xl font-bold text-[var(--text-primary)]">
              {resumen.total}
            </p>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-4">
            <p className="text-xs font-medium text-[var(--text-secondary)]">
              Deuda Total USD
            </p>
            <p className="mt-1 font-tabular text-2xl font-bold text-[var(--brand-steel)]">
              ${resumen.deudaTotalUsd.toFixed(2)}
            </p>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-4">
            <p className="text-xs font-medium text-[var(--text-secondary)]">
              Clientes Morosos
            </p>
            <p className="mt-1 font-tabular text-2xl font-bold text-[var(--status-warning-fg)]">
              {resumen.morosos}
            </p>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-4">
            <p className="text-xs font-medium text-[var(--text-secondary)]">
              Bloqueados para Venta
            </p>
            <p className="mt-1 font-tabular text-2xl font-bold text-[var(--status-danger-fg)]">
              {resumen.bloqueados}
            </p>
          </CardContent>
        </Card>
      </div>

      <Tabs value={tabActiva} onValueChange={setTabActiva}>
        <TabsList ariaLabel="Secciones de creditos y cobranzas">
          <TabsTrigger value="cartera">
            Cartera y Lineas ({clientes.length})
          </TabsTrigger>
          <TabsTrigger value="cobranzas">
            Cobranzas y Letras ({comprobantesPendientes.length})
          </TabsTrigger>
        </TabsList>

        <TabsContent value="cartera" className="space-y-4">
      {/* Buscador y filtros */}
      <Card>
        <CardContent className="space-y-3 pt-4">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              setQAplicada(qInput.trim());
            }}
            className="flex flex-col gap-2 sm:flex-row"
          >
            <div className="relative flex-1">
              <Search
                className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--text-secondary)]"
                aria-hidden="true"
              />
              <Input
                value={qInput}
                onChange={(e) => setQInput(e.target.value)}
                placeholder="Buscar por RUC, DNI, razon social o nombre comercial..."
                className="pl-9"
              />
            </div>
            <Button type="submit" variant="primary" loading={isFetching}>
              Buscar Cliente
            </Button>
            {qAplicada ? (
              <Button
                type="button"
                variant="outline"
                onClick={() => {
                  setQInput("");
                  setQAplicada("");
                }}
              >
                Limpiar
              </Button>
            ) : null}
          </form>

          <div className="flex flex-wrap gap-1.5">
            {(
              [
                { id: "TODOS", label: `Todos (${clientes.length})` },
                { id: "CREDITO", label: `Con Credito (${resumen.conCredito})` },
                { id: "MOROSOS", label: `Morosos (${resumen.morosos})` },
                { id: "BLOQUEADOS", label: `Bloqueados (${resumen.bloqueados})` },
              ] as const
            ).map((f) => (
              <button
                key={f.id}
                type="button"
                onClick={() => setFiltroEstado(f.id)}
                className={cn(
                  "min-h-11 md:min-h-9 rounded-[var(--radius-control)] border px-3 py-1.5 text-xs font-semibold cursor-pointer transition-colors",
                  filtroEstado === f.id
                    ? "border-[var(--brand-crimson)] bg-[var(--brand-crimson)] text-white"
                    : "border-[var(--border-subtle)] bg-[var(--bg-muted)] text-[var(--text-primary)] hover:bg-[var(--bg-subtle)]"
                )}
              >
                {f.label}
              </button>
            ))}
          </div>
        </CardContent>
      </Card>

      <ResponsiveDataGrid
        data={clientesFiltrados}
        columns={columns}
        getRowId={(row) => row.id}
        isLoading={isLoading}
        loadingLabel="Cargando directorio de clientes..."
        error={errorActual}
        empty={{
          title: "Sin clientes coincidentes",
          description:
            "Pruebe cambiando el filtro de riesgo o el termino de busqueda.",
        }}
        caption="Directorio de clientes y creditos"
        renderMobileCard={(row) => (
          <div className="space-y-3">
            <div className="flex items-start justify-between gap-2">
              <div>
                <p className="text-sm font-semibold text-[var(--text-primary)]">
                  {row.razon_social}
                </p>
                <p className="font-tabular text-xs text-[var(--text-secondary)]">
                  {row.tipo_documento} {row.numero_documento}
                </p>
              </div>
              <div className="flex flex-wrap justify-end gap-1">
                {row.bloqueado_venta ? (
                  <Badge variant="danger">Bloqueado</Badge>
                ) : null}
                {row.es_moroso ? (
                  <Badge variant="warning">Moroso</Badge>
                ) : null}
                {!row.bloqueado_venta && !row.es_moroso ? (
                  <Badge variant="success">Habilitado</Badge>
                ) : null}
              </div>
            </div>

            <div className="grid grid-cols-3 gap-2 rounded-[var(--radius-control)] bg-[var(--bg-muted)] p-2.5 text-center font-tabular text-xs">
              <div>
                <span className="block text-[10px] text-[var(--text-secondary)]">
                  Linea
                </span>
                <span className="font-semibold">
                  ${row.linea_credito_usd.toFixed(2)}
                </span>
              </div>
              <div>
                <span className="block text-[10px] text-[var(--text-secondary)]">
                  Deuda
                </span>
                <span className="font-bold text-[var(--status-danger-fg)]">
                  ${row.deuda_actual_usd.toFixed(2)}
                </span>
              </div>
              <div>
                <span className="block text-[10px] text-[var(--text-secondary)]">
                  Disponible
                </span>
                <span className="font-bold text-[var(--status-success-fg)]">
                  ${row.credito_disponible_usd.toFixed(2)}
                </span>
              </div>
            </div>

            <div className="text-xs text-[var(--text-secondary)]">
              Ultima actualizacion:{" "}
              {row.ultima_actualizacion_credito
                ? `${formatearFechaHoraLima(row.ultima_actualizacion_credito.ocurrido_en)} (${row.ultima_actualizacion_credito.usuario_nombre ?? "Sistema"})`
                : "Sin cambios"}
            </div>

            <div className="flex flex-wrap gap-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="min-h-11"
                aria-label={`Ver ultimos 10 cambios de ${row.razon_social}`}
                onClick={() => abrirModalHistorial(row)}
              >
                <Eye className="h-4 w-4" aria-hidden="true" />
                <span>Historial (10)</span>
              </Button>
              {puedeEditarCredito ? (
                <>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="min-h-11 flex-1"
                    onClick={() => abrirModalEditar(row)}
                  >
                    <CreditCard className="h-4 w-4" aria-hidden="true" />
                    <span>Editar Credito</span>
                  </Button>
                  {row.deuda_actual_usd > 0 ? (
                    <Button
                      type="button"
                      variant="brand"
                      size="sm"
                      className="min-h-11 flex-1"
                      onClick={() => abrirModalAbono({ clienteId: row.id })}
                    >
                      <Banknote className="h-4 w-4" aria-hidden="true" />
                      <span>Abonar</span>
                    </Button>
                  ) : null}
                </>
              ) : null}
            </div>
          </div>
        )}
      />
        </TabsContent>

        <TabsContent value="cobranzas" className="space-y-5">
          <Card>
            <CardHeader>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <CardTitle className="text-base">
                    Comprobantes Pendientes de Cobro ({comprobantesPendientes.length})
                  </CardTitle>
                  <CardDescription>
                    Registra pagos parciales o totales en efectivo, transferencia, Yape/Plin, tarjeta o letra. Descuenta deuda_actual_usd y actualiza /portal/estado-cuenta.
                  </CardDescription>
                </div>
                {puedeEditarCredito ? (
                  <Button
                    type="button"
                    variant="brand"
                    size="sm"
                    disabled={comprobantesPendientes.length === 0}
                    onClick={() => abrirModalAbono()}
                  >
                    <Banknote className="h-4 w-4" aria-hidden="true" />
                    <span>Nuevo Pago / Abono</span>
                  </Button>
                ) : null}
              </div>
            </CardHeader>
            <CardContent>
              <ResponsiveDataGrid
                data={comprobantesPendientes}
                columns={columnasPendientes}
                getRowId={(r) => r.id}
                isLoading={cargandoCobranzas}
                loadingLabel="Cargando comprobantes por cobrar..."
                empty={{
                  title: "Sin comprobantes pendientes",
                  description: "No existen facturas ni boletas con saldo pendiente por cobrar.",
                }}
                caption="Comprobantes con saldo pendiente"
                renderMobileCard={(comp) => (
                  <div className="space-y-2 text-xs">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-tabular text-sm font-bold">
                        {comp.numero_formateado}
                      </span>
                      <span className="font-tabular font-bold text-[var(--status-danger-fg)]">
                        Saldo US$ {comp.saldo_pendiente_usd.toFixed(2)}
                      </span>
                    </div>
                    <p className="font-semibold">{comp.cliente_razon_social}</p>
                    <p className="font-tabular text-[var(--text-secondary)]">
                      Vence: {comp.fecha_vencimiento.slice(0, 10)} | Total US$ {comp.total_usd.toFixed(2)}
                    </p>
                    {puedeEditarCredito ? (
                      <Button
                        type="button"
                        size="sm"
                        variant="brand"
                        className="min-h-11 w-full"
                        onClick={() =>
                          abrirModalAbono({ comprobanteId: comp.id })
                        }
                      >
                        <Banknote className="h-4 w-4" aria-hidden="true" />
                        <span>Registrar Pago / Abono</span>
                      </Button>
                    ) : null}
                  </div>
                )}
              />
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="text-base">
                Pagos, Abonos y Gestion de Letras ({pagosRecientes.length})
              </CardTitle>
              <CardDescription>
                Historial de cobranzas aplicadas e instrumentos de letra registrados.
              </CardDescription>
            </CardHeader>
            <CardContent>
              {pagosRecientes.length === 0 ? (
                <p className="text-xs text-[var(--text-secondary)]">
                  Aun no hay pagos ni letras registradas.
                </p>
              ) : (
                <div className="divide-y divide-[var(--border-subtle)] rounded-[var(--radius-control)] border border-[var(--border-subtle)]">
                  {pagosRecientes.map((p) => (
                    <div
                      key={p.id}
                      className="flex flex-col gap-2 p-3 text-xs sm:flex-row sm:items-center sm:justify-between"
                    >
                      <div className="space-y-0.5">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="font-tabular font-bold text-[var(--text-primary)]">
                            {p.comprobante_numero}
                          </span>
                          <Badge variant="steel">
                            {p.metodo_pago.replace(/_/g, "/")}
                          </Badge>
                          {p.numero_letra ? (
                            <Badge variant="neutral">
                              Letra {p.numero_letra}
                            </Badge>
                          ) : null}
                        </div>
                        <p className="font-semibold text-[var(--text-primary)]">
                          {p.cliente_razon_social}
                        </p>
                        <p className="font-tabular text-[var(--text-secondary)]">
                          {formatearFechaHoraLima(p.fecha_pago)}
                          {p.numero_operacion ? ` · Op: ${p.numero_operacion}` : ""}
                          {p.registrado_por_nombre ? ` · Por: ${p.registrado_por_nombre}` : ""}
                        </p>
                      </div>

                      <div className="flex flex-wrap items-center gap-3">
                        <div className="text-right font-tabular">
                          <p className="font-bold text-[var(--status-success-fg)]">
                            -US$ {p.monto_usd_equivalente.toFixed(2)}
                          </p>
                          {p.moneda === "PEN" ? (
                            <p className="text-[11px] text-[var(--text-secondary)]">
                              S/ {p.monto_original.toFixed(2)} (TC {p.tc_aplicado.toFixed(4)})
                            </p>
                          ) : null}
                        </div>

                        {p.metodo_pago === "LETRA" && puedeEditarCredito ? (
                          <Select
                            aria-label={`Estado letra ${p.numero_letra ?? p.id}`}
                            value={p.estado_letra ?? "COBRADA"}
                            disabled={actualizandoLetraId === p.id}
                            onChange={(e) =>
                              cambiarEstadoLetra(
                                p.id,
                                e.target.value as
                                  | "EMITIDA"
                                  | "POR_VENCER"
                                  | "COBRADA"
                                  | "PROTESTADA"
                              )
                            }
                            className="w-36 text-xs"
                          >
                            <option value="EMITIDA">EMITIDA</option>
                            <option value="POR_VENCER">POR_VENCER</option>
                            <option value="COBRADA">COBRADA</option>
                            <option value="PROTESTADA">PROTESTADA</option>
                          </Select>
                        ) : null}

                        {puedeEditarCredito ? (
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            onClick={() => {
                              setPagoRevertirId(p.id);
                              setMotivoReversion("");
                              setErrorReversion(null);
                            }}
                            className="text-xs text-[var(--status-danger-fg)]"
                          >
                            <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                            <span>Revertir</span>
                          </Button>
                        ) : null}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>

      <Dialog
        open={Boolean(pagoRevertirId)}
        onClose={() => {
          if (!revirtiendoPago) setPagoRevertirId(null);
        }}
        title="Revertir Pago de Cobranza"
        description="Restaura el saldo pendiente del comprobante y la deuda del cliente dejando registro en auditoria."
        footer={
          <>
            <Button
              type="button"
              variant="outline"
              disabled={revirtiendoPago}
              onClick={() => setPagoRevertirId(null)}
            >
              Cancelar
            </Button>
            <Button
              type="button"
              variant="danger"
              loading={revirtiendoPago}
              onClick={async () => {
                if (!pagoRevertirId) return;
                if (motivoReversion.trim().length < 3) {
                  setErrorReversion("Ingresa un motivo (minimo 3 caracteres).");
                  return;
                }
                setErrorReversion(null);
                setRevirtiendoPago(true);
                try {
                  const res = await revertirPagoCobranzaAction({
                    pagoId: pagoRevertirId,
                    motivo: motivoReversion,
                  });
                  if (!res.ok) {
                    setErrorReversion(res.error.mensajeUsuario);
                    return;
                  }
                  setPagoRevertirId(null);
                  await Promise.all([
                    recargarCobranzas(),
                    refetch(),
                  ]);
                } finally {
                  setRevirtiendoPago(false);
                }
              }}
            >
              Confirmar Reversion
            </Button>
          </>
        }
      >
        <div className="space-y-3">
          <div>
            <label
              htmlFor="motivo-reversion-pago"
              className="mb-1 block text-xs font-semibold text-[var(--text-primary)]"
            >
              Motivo de reversion *
            </label>
            <Input
              id="motivo-reversion-pago"
              value={motivoReversion}
              onChange={(e) => setMotivoReversion(e.target.value)}
              placeholder="Ej: Pago registrado en comprobante equivocado"
              maxLength={250}
            />
          </div>
          {errorReversion ? (
            <p className="rounded-[var(--radius-control)] border border-[var(--status-danger-border)] bg-[var(--status-danger-bg)] px-3 py-2 text-xs text-[var(--status-danger-fg)]">
              {errorReversion}
            </p>
          ) : null}
        </div>
      </Dialog>

      <Dialog
        open={Boolean(clienteEdit)}
        onClose={() => setClienteEdit(null)}
        title={
          clienteEdit
            ? `Editar Credito: ${clienteEdit.razon_social}`
            : "Editar Credito"
        }
        description="Ajusta condicion habitual, linea de credito USD y estado de morosidad o bloqueo."
        footer={
          <>
            <Button
              type="button"
              variant="outline"
              onClick={() => setClienteEdit(null)}
            >
              Cancelar
            </Button>
            <Button
              type="submit"
              form="form-editar-credito"
              variant="brand"
              loading={guardando}
            >
              Guardar Cambios
            </Button>
          </>
        }
      >
        <form
          id="form-editar-credito"
          onSubmit={guardarCredito}
          className="space-y-3.5"
        >
          {errorModal ? (
            <div
              role="alert"
              className="rounded-[var(--radius-control)] border border-[var(--status-danger-border)] bg-[var(--status-danger-bg)] px-3 py-2 text-xs font-medium text-[var(--status-danger-fg)]"
            >
              {errorModal}
            </div>
          ) : null}

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="space-y-1">
              <label
                htmlFor="cred-condicion"
                className="text-xs font-semibold text-[var(--text-secondary)]"
              >
                Condicion Habitual
              </label>
              <Select
                id="cred-condicion"
                value={condicionHabitual}
                onChange={(e) =>
                  setCondicionHabitual(
                    e.target.value as "CONTADO" | "CREDITO"
                  )
                }
              >
                <option value="CONTADO">CONTADO</option>
                <option value="CREDITO">CREDITO</option>
              </Select>
            </div>

            <div className="space-y-1">
              <label
                htmlFor="cred-dias"
                className="text-xs font-semibold text-[var(--text-secondary)]"
              >
                Dias Autorizados
              </label>
              <Input
                id="cred-dias"
                type="number"
                min={0}
                max={365}
                value={diasCredito}
                onChange={(e) => setDiasCredito(e.target.value)}
                className="font-tabular"
              />
            </div>
          </div>

          <div className="space-y-1">
            <label
              htmlFor="cred-linea"
              className="text-xs font-semibold text-[var(--text-secondary)]"
            >
              Linea de Credito USD
            </label>
            <Input
              id="cred-linea"
              type="number"
              min={0}
              step="0.01"
              value={lineaCreditoUsd}
              onChange={(e) => setLineaCreditoUsd(e.target.value)}
              className="font-tabular"
            />
          </div>

          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            <label className="flex min-h-11 items-center gap-2.5 rounded-[var(--radius-control)] border border-[var(--border-subtle)] px-3 py-2 text-sm cursor-pointer">
              <input
                type="checkbox"
                checked={esMoroso}
                onChange={(e) => setEsMoroso(e.target.checked)}
                className="h-4 w-4"
              />
              <span className="font-medium">Marcar como Moroso</span>
            </label>

            <label className="flex min-h-11 items-center gap-2.5 rounded-[var(--radius-control)] border border-[var(--border-subtle)] px-3 py-2 text-sm cursor-pointer">
              <input
                type="checkbox"
                checked={bloqueadoVenta}
                onChange={(e) => setBloqueadoVenta(e.target.checked)}
                className="h-4 w-4"
              />
              <span className="inline-flex items-center gap-1 font-medium text-[var(--status-danger-fg)]">
                <ShieldAlert className="h-4 w-4" aria-hidden="true" />
                <span>Bloquear Venta</span>
              </span>
            </label>
          </div>

          <div className="space-y-1">
            <label
              htmlFor="cred-motivo"
              className="text-xs font-semibold text-[var(--text-secondary)]"
            >
              Motivo de Auditoria (min. 5 caracteres) *
            </label>
            <Input
              id="cred-motivo"
              value={motivo}
              onChange={(e) => setMotivo(e.target.value)}
              placeholder="Ej: Evaluacion comercial Q4 y ampliacion aprobada"
              maxLength={250}
              required
            />
          </div>
        </form>
      </Dialog>

      {/* Modal Historial (Ojito - Ultimos 10 cambios) */}
      <Dialog
        open={Boolean(clienteHistorial)}
        onClose={() => setClienteHistorial(null)}
        title={
          clienteHistorial
            ? `Historial Crediticio (Ultimos 10): ${clienteHistorial.razon_social}`
            : "Historial Crediticio"
        }
        description="Registro inmutable de auditoria: usuario responsable, fecha/hora y valores anteriores vs. nuevos."
        className="md:max-w-2xl"
        footer={
          <Button
            type="button"
            variant="outline"
            onClick={() => setClienteHistorial(null)}
          >
            Cerrar
          </Button>
        }
      >
        <div className="space-y-3">
          {cargandoHistorial ? (
            <p className="py-6 text-center text-sm text-[var(--text-secondary)]">
              Cargando ultimos 10 movimientos...
            </p>
          ) : errorHistorial ? (
            <div
              role="alert"
              className="rounded-[var(--radius-control)] border border-[var(--status-danger-border)] bg-[var(--status-danger-bg)] px-3 py-2 text-xs text-[var(--status-danger-fg)]"
            >
              {errorHistorial}
            </div>
          ) : historialCambios.length === 0 ? (
            <div className="flex flex-col items-center gap-2 py-8 text-center text-sm text-[var(--text-secondary)]">
              <History className="h-6 w-6 opacity-60" aria-hidden="true" />
              <p>Este cliente aun no registra modificaciones ni abonos auditados.</p>
            </div>
          ) : (
            <div className="max-h-[60vh] space-y-2.5 overflow-y-auto pr-1">
              {historialCambios.map((item) => {
                const antEntries = resumirValoresAuditoria(item.estado_anterior);
                const newEntries = resumirValoresAuditoria(item.estado_nuevo);
                return (
                  <div
                    key={item.id}
                    className="space-y-2 rounded-[var(--radius-control)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-3 text-xs"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <Badge variant="steel">{item.accion}</Badge>
                        <span className="font-semibold text-[var(--text-primary)]">
                          {item.usuario_nombre ?? "Sistema"}
                        </span>
                      </div>
                      <span className="font-tabular text-[var(--text-secondary)]">
                        {formatearFechaHoraLima(item.ocurrido_en)}
                      </span>
                    </div>
                    {item.motivo ? (
                      <p className="text-[var(--text-primary)]">
                        <strong>Motivo:</strong> {item.motivo}
                      </p>
                    ) : null}
                    <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                      <div className="rounded bg-[var(--bg-muted)] p-2">
                        <p className="mb-1 font-semibold text-[var(--text-secondary)]">
                          Valor Anterior
                        </p>
                        {antEntries.length === 0 ? (
                          <span className="text-[var(--text-secondary)]">-</span>
                        ) : (
                          antEntries.map(([k, v]) => (
                            <p key={k} className="font-tabular">
                              {k}: <strong>{v}</strong>
                            </p>
                          ))
                        )}
                      </div>
                      <div className="rounded bg-[var(--bg-muted)] p-2">
                        <p className="mb-1 font-semibold text-[var(--brand-steel)]">
                          Valor Nuevo
                        </p>
                        {newEntries.length === 0 ? (
                          <span className="text-[var(--text-secondary)]">-</span>
                        ) : (
                          newEntries.map(([k, v]) => (
                            <p key={k} className="font-tabular">
                              {k}: <strong>{v}</strong>
                            </p>
                          ))
                        )}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </Dialog>

      {/* Modal Registrar Pago / Abono */}
      <Dialog
        open={modalAbonoAbierto}
        onClose={() => setModalAbonoAbierto(false)}
        title="Registrar Pago / Abono o Letra"
        description="Aplica el cobro sobre un comprobante pendiente. Descuenta automaticamente deuda_actual_usd y actualiza /portal/estado-cuenta."
        footer={
          <>
            <Button
              type="button"
              variant="outline"
              onClick={() => setModalAbonoAbierto(false)}
            >
              Cancelar
            </Button>
            <Button
              type="submit"
              form="form-registrar-abono"
              variant="brand"
              loading={registrandoAbono}
            >
              Confirmar Pago / Abono
            </Button>
          </>
        }
      >
        <form
          id="form-registrar-abono"
          onSubmit={registrarAbonoSubmit}
          className="space-y-3.5"
        >
          {errorAbono ? (
            <div
              role="alert"
              className="rounded-[var(--radius-control)] border border-[var(--status-danger-border)] bg-[var(--status-danger-bg)] px-3 py-2 text-xs font-medium text-[var(--status-danger-fg)]"
            >
              {errorAbono}
            </div>
          ) : null}

          <div className="space-y-1">
            <label
              htmlFor="abono-comprobante"
              className="text-xs font-semibold text-[var(--text-secondary)]"
            >
              Comprobante Pendiente *
            </label>
            <Select
              id="abono-comprobante"
              value={comprobanteAbonoId}
              onChange={(e) => {
                const idSel = e.target.value;
                setComprobanteAbonoId(idSel);
                const found = comprobantesPendientes.find((c) => c.id === idSel);
                if (found) {
                  setMontoAbono(found.saldo_pendiente_usd.toFixed(2));
                  setMonedaAbono("USD");
                }
              }}
              required
            >
              <option value="">Seleccione comprobante...</option>
              {comprobantesPendientes.map((cp) => (
                <option key={cp.id} value={cp.id}>
                  {cp.numero_formateado} | {cp.cliente_razon_social} (Saldo: US${" "}
                  {cp.saldo_pendiente_usd.toFixed(2)})
                </option>
              ))}
            </Select>
          </div>

          {comprobanteAbonoActual ? (
            <div className="rounded-[var(--radius-control)] border border-[var(--border-subtle)] bg-[var(--bg-muted)] px-3 py-2 font-tabular text-xs">
              Saldo pendiente actual:{" "}
              <strong>
                US$ {comprobanteAbonoActual.saldo_pendiente_usd.toFixed(2)}
              </strong>{" "}
              (T.C. ref: S/ {comprobanteAbonoActual.tc_tienda.toFixed(4)})
            </div>
          ) : null}

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div className="space-y-1">
              <label
                htmlFor="abono-metodo"
                className="text-xs font-semibold text-[var(--text-secondary)]"
              >
                Metodo de Pago *
              </label>
              <Select
                id="abono-metodo"
                value={metodoPago}
                onChange={(e) =>
                  setMetodoPago(
                    e.target.value as
                      | "EFECTIVO"
                      | "TRANSFERENCIA"
                      | "YAPE_PLIN"
                      | "TARJETA"
                      | "LETRA"
                  )
                }
              >
                <option value="EFECTIVO">Efectivo</option>
                <option value="TRANSFERENCIA">Transferencia</option>
                <option value="YAPE_PLIN">Yape / Plin</option>
                <option value="TARJETA">Tarjeta</option>
                <option value="LETRA">Letra</option>
              </Select>
            </div>

            <div className="space-y-1">
              <label
                htmlFor="abono-moneda"
                className="text-xs font-semibold text-[var(--text-secondary)]"
              >
                Moneda
              </label>
              <Select
                id="abono-moneda"
                value={monedaAbono}
                onChange={(e) =>
                  setMonedaAbono(e.target.value as "USD" | "PEN")
                }
              >
                <option value="USD">USD (Dolares)</option>
                <option value="PEN">PEN (Soles)</option>
              </Select>
            </div>

            <div className="space-y-1">
              <label
                htmlFor="abono-monto"
                className="text-xs font-semibold text-[var(--text-secondary)]"
              >
                Monto ({monedaAbono}) *
              </label>
              <Input
                id="abono-monto"
                type="number"
                min={0.01}
                step="0.01"
                value={montoAbono}
                onChange={(e) => setMontoAbono(e.target.value)}
                className="font-tabular"
                required
              />
            </div>
          </div>

          {metodoPago === "LETRA" ? (
            <div className="grid grid-cols-1 gap-3 rounded-[var(--radius-control)] border border-[var(--border-subtle)] bg-[var(--bg-muted)] p-3 sm:grid-cols-3">
              <div className="space-y-1">
                <label
                  htmlFor="abono-num-letra"
                  className="text-xs font-semibold text-[var(--text-secondary)]"
                >
                  Nro. de Letra *
                </label>
                <Input
                  id="abono-num-letra"
                  value={numeroLetra}
                  onChange={(e) => setNumeroLetra(e.target.value)}
                  placeholder="Ej: LT-2026-0091"
                  maxLength={40}
                  required
                />
              </div>
              <div className="space-y-1">
                <label
                  htmlFor="abono-venc-letra"
                  className="text-xs font-semibold text-[var(--text-secondary)]"
                >
                  Vencimiento Letra
                </label>
                <Input
                  id="abono-venc-letra"
                  type="date"
                  value={fechaVencimientoLetra}
                  onChange={(e) => setFechaVencimientoLetra(e.target.value)}
                />
              </div>
              <div className="space-y-1">
                <label
                  htmlFor="abono-est-letra"
                  className="text-xs font-semibold text-[var(--text-secondary)]"
                >
                  Estado Letra
                </label>
                <Select
                  id="abono-est-letra"
                  value={estadoLetra}
                  onChange={(e) =>
                    setEstadoLetra(
                      e.target.value as
                        | "EMITIDA"
                        | "POR_VENCER"
                        | "COBRADA"
                        | "PROTESTADA"
                    )
                  }
                >
                  <option value="COBRADA">COBRADA</option>
                  <option value="EMITIDA">EMITIDA</option>
                  <option value="POR_VENCER">POR_VENCER</option>
                  <option value="PROTESTADA">PROTESTADA</option>
                </Select>
              </div>
            </div>
          ) : (
            <div className="space-y-1">
              <label
                htmlFor="abono-operacion"
                className="text-xs font-semibold text-[var(--text-secondary)]"
              >
                Nro. de Operacion / Voucher (opcional)
              </label>
              <Input
                id="abono-operacion"
                value={numeroOperacion}
                onChange={(e) => setNumeroOperacion(e.target.value)}
                placeholder="Ej: OP-994812 / YAPE-4412"
                maxLength={60}
              />
            </div>
          )}

          <div className="space-y-1">
            <label
              htmlFor="abono-obs"
              className="text-xs font-semibold text-[var(--text-secondary)]"
            >
              Observacion (opcional)
            </label>
            <Input
              id="abono-obs"
              value={observacionAbono}
              onChange={(e) => setObservacionAbono(e.target.value)}
              placeholder="Ej: Abono parcial factura vencida"
              maxLength={250}
            />
          </div>
        </form>
      </Dialog>
    </div>
  );
}
