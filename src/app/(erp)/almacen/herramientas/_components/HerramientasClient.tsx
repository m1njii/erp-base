"use client";

import { useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import type { ColumnDef } from "@tanstack/react-table";
import { CheckCircle2, RotateCcw, Search, Unlock } from "lucide-react";
import { liberarPedidoAction } from "@/features/almacen-zonas/actions";
import {
  listarBandejaVentasAction,
  type PedidoBandejaItemDTO,
} from "@/features/ventas-pedidos/actions";
import { queryKeys } from "@/lib/query-keys";
import type { ContextoOperativoDTO } from "@/server/security/redact";
import { ResponsiveDataGrid } from "@/components/data-display/ResponsiveDataGrid";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Dialog } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { AlmacenSubnav } from "../../_components/AlmacenSubnav";

export function HerramientasClient({
  contextoInicial,
  pedidosIniciales,
  errorInicial,
}: {
  contextoInicial: ContextoOperativoDTO;
  pedidosIniciales: PedidoBandejaItemDTO[];
  errorInicial: string | null;
}) {
  const queryClient = useQueryClient();
  const rol = contextoInicial.perfil.rol;
  const puedeLiberar =
    rol === "ADMIN" || rol === "ALMACENERO" || rol === "CAJA_CREDITOS";

  const [almacenId, setAlmacenId] = useState<string>(
    contextoInicial.almacenActivo?.id ?? ""
  );
  const [estadoFiltro, setEstadoFiltro] = useState<
    "TODOS" | "SEPARADO" | "APROBADO"
  >("TODOS");
  const [q, setQ] = useState<string>("");

  const [pedidoLiberar, setPedidoLiberar] =
    useState<PedidoBandejaItemDTO | null>(null);
  const [motivo, setMotivo] = useState<string>("");
  const [liberando, setLiberando] = useState(false);
  const [errorModal, setErrorModal] = useState<string | null>(null);
  const [mensajeOk, setMensajeOk] = useState<string | null>(null);

  const esInicial = almacenId === (contextoInicial.almacenActivo?.id ?? "");

  const {
    data: pedidos = [],
    isLoading,
    isFetching,
    error,
    refetch,
  } = useQuery({
    queryKey: ["almacen-herramientas-liberar", almacenId || "all"],
    queryFn: async () => {
      const [sepRes, aprRes] = await Promise.all([
        listarBandejaVentasAction({
          almacenId: almacenId || null,
          estado: "SEPARADO",
          limit: 100,
        }),
        listarBandejaVentasAction({
          almacenId: almacenId || null,
          estado: "APROBADO",
          limit: 100,
        }),
      ]);
      if (!sepRes.ok) throw new Error(sepRes.error.mensajeUsuario);
      if (!aprRes.ok) throw new Error(aprRes.error.mensajeUsuario);

      const combinados = [
        ...sepRes.datos.pedidos,
        ...aprRes.datos.pedidos,
      ];
      combinados.sort((a, b) =>
        b.pedido.fecha_emision.localeCompare(a.pedido.fecha_emision)
      );
      return combinados;
    },
    initialData: esInicial && !errorInicial ? pedidosIniciales : undefined,
    staleTime: 15_000,
  });

  const pedidosFiltrados = useMemo(() => {
    const term = q.trim().toUpperCase();
    return pedidos.filter((item) => {
      if (estadoFiltro !== "TODOS" && item.pedido.estado !== estadoFiltro) {
        return false;
      }
      if (!term) return true;
      return (
        String(item.pedido.numero_pedido).includes(term) ||
        (item.cliente?.razon_social ?? "").toUpperCase().includes(term) ||
        (item.cliente?.numero_documento ?? "").toUpperCase().includes(term)
      );
    });
  }, [pedidos, estadoFiltro, q]);

  const abrirModalLiberar = (item: PedidoBandejaItemDTO) => {
    setErrorModal(null);
    setMotivo("");
    setPedidoLiberar(item);
  };

  const confirmarLiberacion = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!pedidoLiberar) return;
    setErrorModal(null);

    if (motivo.trim().length < 5) {
      setErrorModal(
        "El motivo de liberacion debe tener al menos 5 caracteres."
      );
      return;
    }

    setLiberando(true);
    try {
      const res = await liberarPedidoAction({
        pedidoId: pedidoLiberar.pedido.id,
        motivo: motivo.trim(),
      });
      if (!res.ok) {
        setErrorModal(res.error.mensajeUsuario);
        return;
      }

      setMensajeOk(
        `Pedido #${pedidoLiberar.pedido.numero_pedido} liberado. Unidades devueltas a stock disponible: ${res.datos.unidadesLiberadas}.`
      );
      setPedidoLiberar(null);
      await Promise.all([
        queryClient.invalidateQueries({
          queryKey: ["almacen-herramientas-liberar"],
        }),
        queryClient.invalidateQueries({ queryKey: queryKeys.bandejaVentas() }),
        queryClient.invalidateQueries({ queryKey: queryKeys.stockGlobal() }),
        queryClient.invalidateQueries({ queryKey: queryKeys.stockZonas() }),
      ]);
    } finally {
      setLiberando(false);
    }
  };

  const columns: ColumnDef<PedidoBandejaItemDTO, unknown>[] = [
    {
      id: "numero",
      header: "Pedido",
      cell: ({ row }) => (
        <div className="space-y-0.5">
          <p className="font-tabular font-bold text-[var(--text-primary)]">
            #{row.original.pedido.numero_pedido}
          </p>
          <p className="text-xs text-[var(--text-secondary)]">
            {row.original.pedido.tipo}
          </p>
        </div>
      ),
    },
    {
      id: "cliente",
      header: "Cliente",
      cell: ({ row }) => (
        <div className="min-w-[200px] space-y-0.5 text-xs">
          <p className="font-semibold text-[var(--text-primary)]">
            {row.original.cliente?.razon_social ?? "-"}
          </p>
          <p className="font-tabular text-[var(--text-secondary)]">
            {row.original.cliente?.tipo_documento}{" "}
            {row.original.cliente?.numero_documento}
          </p>
        </div>
      ),
    },
    {
      id: "sede",
      header: "Sede / Emision",
      cell: ({ row }) => (
        <div className="space-y-0.5 text-xs">
          <p className="font-medium text-[var(--text-primary)]">
            {row.original.almacen?.nombre ?? "-"}
          </p>
          <p className="font-tabular text-[var(--text-secondary)]">
            {row.original.pedido.fecha_emision.slice(0, 10)}
          </p>
        </div>
      ),
    },
    {
      id: "estado",
      header: "Estado",
      cell: ({ row }) => (
        <Badge
          variant={
            row.original.pedido.estado === "SEPARADO" ? "warning" : "steel"
          }
        >
          {row.original.pedido.estado}
        </Badge>
      ),
    },
    {
      id: "total",
      header: "Total",
      cell: ({ row }) => (
        <span className="font-tabular text-xs font-bold text-[var(--text-primary)]">
          {row.original.pedido.moneda_facturacion === "PEN"
            ? `S/ ${row.original.pedido.total_pen.toFixed(2)}`
            : `$ ${row.original.pedido.total_usd.toFixed(2)}`}
        </span>
      ),
    },
    ...(puedeLiberar
      ? [
          {
            id: "acciones",
            header: "Acciones",
            cell: ({
              row,
            }: {
              row: { original: PedidoBandejaItemDTO };
            }) => (
              <Button
                variant="danger"
                size="sm"
                onClick={() => abrirModalLiberar(row.original)}
              >
                <Unlock className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Liberar Pedido</span>
              </Button>
            ),
          } satisfies ColumnDef<PedidoBandejaItemDTO, unknown>,
        ]
      : []),
  ];

  const errorActual = error
    ? {
        title: "No se pudieron consultar pedidos reservados",
        message: error.message,
        onRetry: () => refetch(),
      }
    : errorInicial && esInicial
      ? {
          title: "Error inicial",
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
            Almacen y Reservas
          </p>
          <h1 className="text-xl font-bold tracking-tight text-[var(--text-primary)] sm:text-2xl">
            Herramientas de Liberacion de Stock
          </h1>
          <p className="text-sm text-[var(--text-secondary)]">
            Libere reservas de pedidos en estado SEPARADO o APROBADO con motivo auditado para retornar unidades al stock disponible.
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

      <Card>
        <CardContent className="grid grid-cols-1 gap-3 pt-4 sm:grid-cols-3">
          <div className="space-y-1">
            <label
              htmlFor="herr-alm"
              className="text-xs font-semibold text-[var(--text-secondary)]"
            >
              Sede
            </label>
            <Select
              id="herr-alm"
              value={almacenId}
              onChange={(e) => setAlmacenId(e.target.value)}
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
              htmlFor="herr-estado"
              className="text-xs font-semibold text-[var(--text-secondary)]"
            >
              Estado de Reserva
            </label>
            <Select
              id="herr-estado"
              value={estadoFiltro}
              onChange={(e) =>
                setEstadoFiltro(
                  e.target.value as "TODOS" | "SEPARADO" | "APROBADO"
                )
              }
            >
              <option value="TODOS">SEPARADO y APROBADO</option>
              <option value="SEPARADO">Solo SEPARADO</option>
              <option value="APROBADO">Solo APROBADO</option>
            </Select>
          </div>

          <div className="space-y-1">
            <label
              htmlFor="herr-q"
              className="text-xs font-semibold text-[var(--text-secondary)]"
            >
              Buscar Pedido o Cliente
            </label>
            <div className="relative">
              <Search
                className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--text-secondary)]"
                aria-hidden="true"
              />
              <Input
                id="herr-q"
                value={q}
                onChange={(e) => setQ(e.target.value)}
                placeholder="Numero, RUC o razon social..."
                className="pl-9"
              />
            </div>
          </div>
        </CardContent>
      </Card>

      <ResponsiveDataGrid
        data={pedidosFiltrados}
        columns={columns}
        getRowId={(row) => row.pedido.id}
        isLoading={isLoading}
        loadingLabel="Cargando pedidos separados y aprobados..."
        error={errorActual}
        empty={{
          title: "Sin pedidos reservados para liberar",
          description:
            "No hay pedidos en estado SEPARADO o APROBADO con los filtros seleccionados.",
        }}
        caption="Pedidos con stock reservado"
        renderMobileCard={(row) => (
          <div className="space-y-2.5">
            <div className="flex items-start justify-between gap-2">
              <div>
                <p className="font-tabular text-sm font-bold">
                  Pedido #{row.pedido.numero_pedido}
                </p>
                <p className="text-xs text-[var(--text-secondary)]">
                  {row.pedido.tipo} | {row.pedido.fecha_emision.slice(0, 10)}
                </p>
              </div>
              <Badge
                variant={
                  row.pedido.estado === "SEPARADO" ? "warning" : "steel"
                }
              >
                {row.pedido.estado}
              </Badge>
            </div>
            <div>
              <p className="text-sm font-semibold">
                {row.cliente?.razon_social ?? "-"}
              </p>
              <p className="font-tabular text-xs text-[var(--text-secondary)]">
                {row.almacen?.nombre ?? "-"} |{" "}
                {row.pedido.moneda_facturacion === "PEN"
                  ? `S/ ${row.pedido.total_pen.toFixed(2)}`
                  : `$ ${row.pedido.total_usd.toFixed(2)}`}
              </p>
            </div>
            {puedeLiberar ? (
              <Button
                variant="danger"
                size="sm"
                className="w-full"
                onClick={() => abrirModalLiberar(row)}
              >
                <Unlock className="h-4 w-4" aria-hidden="true" />
                <span>Liberar Pedido</span>
              </Button>
            ) : null}
          </div>
        )}
      />

      <Dialog
        open={Boolean(pedidoLiberar)}
        onClose={() => setPedidoLiberar(null)}
        title={
          pedidoLiberar
            ? `Liberar Pedido #${pedidoLiberar.pedido.numero_pedido}`
            : "Liberar Pedido"
        }
        description="Esta accion devuelve todas las unidades reservadas al stock disponible de tienda y zonas."
        footer={
          <>
            <Button
              type="button"
              variant="outline"
              onClick={() => setPedidoLiberar(null)}
            >
              Cancelar
            </Button>
            <Button
              type="submit"
              form="form-liberar-pedido"
              variant="danger"
              loading={liberando}
            >
              Confirmar Liberacion
            </Button>
          </>
        }
      >
        <form
          id="form-liberar-pedido"
          onSubmit={confirmarLiberacion}
          className="space-y-3"
        >
          {errorModal ? (
            <div
              role="alert"
              className="rounded-[var(--radius-control)] border border-[var(--status-danger-border)] bg-[var(--status-danger-bg)] px-3 py-2 text-xs font-medium text-[var(--status-danger-fg)]"
            >
              {errorModal}
            </div>
          ) : null}

          {pedidoLiberar ? (
            <div className="rounded-[var(--radius-control)] border border-[var(--border-subtle)] bg-[var(--bg-muted)] p-3 text-xs space-y-1">
              <p className="font-semibold text-[var(--text-primary)]">
                {pedidoLiberar.cliente?.razon_social ?? "-"}
              </p>
              <p className="text-[var(--text-secondary)]">
                Estado actual: <strong>{pedidoLiberar.pedido.estado}</strong> |
                Sede: {pedidoLiberar.almacen?.nombre ?? "-"}
              </p>
            </div>
          ) : null}

          <div className="space-y-1">
            <label
              htmlFor="lib-motivo"
              className="text-xs font-semibold text-[var(--text-secondary)]"
            >
              Motivo de Liberacion (obligatorio, min. 5 caracteres) *
            </label>
            <Input
              id="lib-motivo"
              value={motivo}
              onChange={(e) => setMotivo(e.target.value)}
              placeholder="Ej: Separacion vencida sin confirmacion de pago del cliente"
              maxLength={250}
              required
            />
          </div>
        </form>
      </Dialog>
    </div>
  );
}
