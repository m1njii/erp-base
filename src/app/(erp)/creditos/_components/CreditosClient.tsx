"use client";

import { useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import type { ColumnDef } from "@tanstack/react-table";
import {
  CheckCircle2,
  CreditCard,
  Edit3,
  RotateCcw,
  Search,
  ShieldAlert,
} from "lucide-react";
import {
  actualizarCreditoClienteAction,
  buscarClientesAction,
  type ClienteMaestroDTO,
} from "@/features/creditos-clientes/actions";
import type { ContextoOperativoDTO } from "@/server/security/redact";
import { ResponsiveDataGrid } from "@/components/data-display/ResponsiveDataGrid";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Dialog } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { cn } from "@/components/ui/cn";

type FiltroEstadoCredito = "TODOS" | "CREDITO" | "MOROSOS" | "BLOQUEADOS";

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
    ...(puedeEditarCredito
      ? [
          {
            id: "acciones",
            header: "Acciones",
            cell: ({ row }: { row: { original: ClienteMaestroDTO } }) => (
              <Button
                variant="outline"
                size="sm"
                onClick={() => abrirModalEditar(row.original)}
              >
                <Edit3 className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Editar Credito</span>
              </Button>
            ),
          } satisfies ColumnDef<ClienteMaestroDTO, unknown>,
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

        <Button
          type="button"
          variant="outline"
          loading={isFetching}
          onClick={() => refetch()}
        >
          <RotateCcw className="h-4 w-4" aria-hidden="true" />
          <span>Actualizar</span>
        </Button>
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

            {puedeEditarCredito ? (
              <Button
                variant="outline"
                size="sm"
                className="w-full"
                onClick={() => abrirModalEditar(row)}
              >
                <CreditCard className="h-4 w-4" aria-hidden="true" />
                <span>Editar Linea de Credito</span>
              </Button>
            ) : null}
          </div>
        )}
      />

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
    </div>
  );
}
