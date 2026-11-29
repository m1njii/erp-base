"use client";

import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import type { ColumnDef } from "@tanstack/react-table";
import { Eye, RotateCcw, ScrollText, Search } from "lucide-react";
import {
  listarAuditoriaEventosAction,
  type AuditoriaEventoDTO,
} from "@/features/auditoria/actions";
import { ResponsiveDataGrid } from "@/components/data-display/ResponsiveDataGrid";
import { Badge, type BadgeVariant } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Dialog } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";

type TipoAccionFiltro = "TODOS" | "CREAR" | "EDITAR" | "ANULAR" | "LIBERAR";

function formatearFechaHoraLima(iso: string): string {
  return new Intl.DateTimeFormat("es-PE", {
    timeZone: "America/Lima",
    dateStyle: "short",
    timeStyle: "medium",
  }).format(new Date(iso));
}

function variantAccion(accion: string): BadgeVariant {
  const a = accion.toUpperCase();
  if (a.includes("ANUL") || a.includes("RECHAZ") || a.includes("DESACTIV") || a.includes("BLOQUE")) {
    return "danger";
  }
  if (a.includes("LIBER")) return "warning";
  if (a.includes("CREA") || a.includes("APERTURA") || a.includes("REGISTRAR")) {
    return "success";
  }
  return "steel";
}

export function AuditoriaClient({
  dataInicial,
  errorInicial,
}: {
  dataInicial: {
    eventos: AuditoriaEventoDTO[];
    usuarios: Array<{ id: string; nombres_completos: string; rol: string }>;
    modulos: string[];
  };
  errorInicial: string | null;
}) {
  const [usuarioInput, setUsuarioInput] = useState("");
  const [tipoInput, setTipoInput] = useState<TipoAccionFiltro>("TODOS");
  const [moduloInput, setModuloInput] = useState("");
  const [desdeInput, setDesdeInput] = useState("");
  const [hastaInput, setHastaInput] = useState("");
  const [qInput, setQInput] = useState("");

  const [filtros, setFiltros] = useState<{
    usuarioId?: string;
    tipoAccion: TipoAccionFiltro;
    modulo?: string;
    fechaDesde?: string;
    fechaHasta?: string;
    q?: string;
  }>({ tipoAccion: "TODOS" });

  const [eventoDetalle, setEventoDetalle] = useState<AuditoriaEventoDTO | null>(
    null
  );

  const esInicial =
    !filtros.usuarioId &&
    filtros.tipoAccion === "TODOS" &&
    !filtros.modulo &&
    !filtros.fechaDesde &&
    !filtros.fechaHasta &&
    !filtros.q;

  const { data, isLoading, isFetching, error, refetch } = useQuery({
    queryKey: ["auditoria-eventos", filtros],
    queryFn: async () => {
      const res = await listarAuditoriaEventosAction({
        usuarioId: filtros.usuarioId || undefined,
        tipoAccion: filtros.tipoAccion,
        modulo: filtros.modulo || undefined,
        fechaDesde: filtros.fechaDesde || undefined,
        fechaHasta: filtros.fechaHasta || undefined,
        q: filtros.q || undefined,
        limit: 100,
      });
      if (!res.ok) throw new Error(res.error.mensajeUsuario);
      return res.datos;
    },
    initialData: esInicial && !errorInicial ? dataInicial : undefined,
    staleTime: 15_000,
  });

  const aplicarFiltros = (e: React.FormEvent) => {
    e.preventDefault();
    setFiltros({
      usuarioId: usuarioInput || undefined,
      tipoAccion: tipoInput,
      modulo: moduloInput || undefined,
      fechaDesde: desdeInput || undefined,
      fechaHasta: hastaInput || undefined,
      q: qInput.trim() || undefined,
    });
  };

  const limpiarFiltros = () => {
    setUsuarioInput("");
    setTipoInput("TODOS");
    setModuloInput("");
    setDesdeInput("");
    setHastaInput("");
    setQInput("");
    setFiltros({ tipoAccion: "TODOS" });
  };

  const columns: ColumnDef<AuditoriaEventoDTO, unknown>[] = [
    {
      accessorKey: "ocurrido_en",
      header: "Fecha / Hora",
      cell: ({ row }) => (
        <span className="font-tabular text-xs font-semibold text-[var(--text-primary)] whitespace-nowrap">
          {formatearFechaHoraLima(row.original.ocurrido_en)}
        </span>
      ),
    },
    {
      id: "usuario",
      header: "Usuario / Rol",
      cell: ({ row }) => (
        <div className="space-y-0.5 text-xs">
          <p className="font-semibold text-[var(--text-primary)]">
            {row.original.usuario_nombre ?? "Sistema / Anonimo"}
          </p>
          <p className="text-[var(--text-secondary)]">
            {row.original.rol_ejecutor ?? "-"}
            {row.original.almacen_nombre ? ` · ${row.original.almacen_nombre}` : ""}
          </p>
        </div>
      ),
    },
    {
      accessorKey: "modulo",
      header: "Modulo / Accion",
      cell: ({ row }) => (
        <div className="space-y-1 text-xs">
          <p className="font-bold text-[var(--text-secondary)]">
            {row.original.modulo}
          </p>
          <Badge variant={variantAccion(row.original.accion)}>
            {row.original.accion}
          </Badge>
        </div>
      ),
    },
    {
      id: "motivo",
      header: "Entidad / Motivo",
      cell: ({ row }) => (
        <div className="max-w-xs space-y-0.5 text-xs">
          <p className="font-tabular font-semibold text-[var(--text-primary)]">
            {row.original.entidad_tabla}
          </p>
          <p className="text-[var(--text-secondary)]">
            {row.original.motivo ?? "-"}
          </p>
        </div>
      ),
    },
    {
      id: "detalle",
      header: "Cambios",
      cell: ({ row }) => (
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() => setEventoDetalle(row.original)}
        >
          <Eye className="h-3.5 w-3.5" aria-hidden="true" />
          <span>Ver</span>
        </Button>
      ),
    },
  ];

  const eventos = data?.eventos ?? [];
  const usuarios = data?.usuarios ?? dataInicial.usuarios;
  const modulos = data?.modulos ?? dataInicial.modulos;

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wider text-[var(--brand-crimson)]">
            Seguridad y Trazabilidad (Solo Admin)
          </p>
          <h1 className="text-xl font-bold tracking-tight text-[var(--text-primary)] sm:text-2xl">
            Visor de Auditoria Inmutable
          </h1>
          <p className="text-sm text-[var(--text-secondary)]">
            Consulta eventos de creacion, edicion, anulacion, liberacion y seguridad en auditoria_eventos.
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

      <Card>
        <CardContent className="pt-4">
          <form
            onSubmit={aplicarFiltros}
            className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-6"
          >
            <div className="space-y-1">
              <label
                htmlFor="aud-usuario"
                className="text-xs font-semibold text-[var(--text-secondary)]"
              >
                Usuario
              </label>
              <Select
                id="aud-usuario"
                value={usuarioInput}
                onChange={(e) => setUsuarioInput(e.target.value)}
              >
                <option value="">Todos los usuarios</option>
                {usuarios.map((u) => (
                  <option key={u.id} value={u.id}>
                    {u.nombres_completos} ({u.rol})
                  </option>
                ))}
              </Select>
            </div>

            <div className="space-y-1">
              <label
                htmlFor="aud-accion"
                className="text-xs font-semibold text-[var(--text-secondary)]"
              >
                Tipo de Accion
              </label>
              <Select
                id="aud-accion"
                value={tipoInput}
                onChange={(e) =>
                  setTipoInput(e.target.value as TipoAccionFiltro)
                }
              >
                <option value="TODOS">Todas</option>
                <option value="CREAR">Creo / Registro</option>
                <option value="EDITAR">Edito / Actualizo</option>
                <option value="ANULAR">Anulo / Rechazo</option>
                <option value="LIBERAR">Libero Stock</option>
              </Select>
            </div>

            <div className="space-y-1">
              <label
                htmlFor="aud-modulo"
                className="text-xs font-semibold text-[var(--text-secondary)]"
              >
                Modulo
              </label>
              <Select
                id="aud-modulo"
                value={moduloInput}
                onChange={(e) => setModuloInput(e.target.value)}
              >
                <option value="">Todos los modulos</option>
                {modulos.map((m) => (
                  <option key={m} value={m}>
                    {m}
                  </option>
                ))}
              </Select>
            </div>

            <div className="space-y-1">
              <label
                htmlFor="aud-desde"
                className="text-xs font-semibold text-[var(--text-secondary)]"
              >
                Desde (Fecha/Hora)
              </label>
              <Input
                id="aud-desde"
                type="datetime-local"
                value={desdeInput}
                onChange={(e) => setDesdeInput(e.target.value)}
              />
            </div>

            <div className="space-y-1">
              <label
                htmlFor="aud-hasta"
                className="text-xs font-semibold text-[var(--text-secondary)]"
              >
                Hasta (Fecha/Hora)
              </label>
              <Input
                id="aud-hasta"
                type="datetime-local"
                value={hastaInput}
                onChange={(e) => setHastaInput(e.target.value)}
              />
            </div>

            <div className="space-y-1">
              <label
                htmlFor="aud-q"
                className="text-xs font-semibold text-[var(--text-secondary)]"
              >
                Buscar motivo / tabla
              </label>
              <Input
                id="aud-q"
                value={qInput}
                onChange={(e) => setQInput(e.target.value)}
                placeholder="Motivo o accion..."
              />
            </div>

            <div className="flex flex-wrap gap-2 sm:col-span-2 lg:col-span-6 lg:justify-end">
              <Button type="button" variant="outline" onClick={limpiarFiltros}>
                Limpiar
              </Button>
              <Button type="submit" variant="primary" loading={isFetching}>
                <Search className="h-4 w-4" aria-hidden="true" />
                <span>Filtrar Auditoria</span>
              </Button>
            </div>
          </form>
        </CardContent>
      </Card>

      <ResponsiveDataGrid
        data={eventos}
        columns={columns}
        getRowId={(r) => r.id}
        isLoading={isLoading}
        error={
          error
            ? {
                title: "Error en auditoria",
                message: error.message,
                onRetry: () => refetch(),
              }
            : null
        }
        empty={{
          title: "Sin eventos coincidentes",
          description:
            "No existen registros de auditoria para los filtros aplicados.",
          icon: <ScrollText className="h-6 w-6" aria-hidden="true" />,
        }}
        caption="Eventos de auditoria inmutable"
        renderMobileCard={(row) => (
          <div className="space-y-2 text-xs">
            <div className="flex items-start justify-between gap-2">
              <div>
                <p className="font-bold text-[var(--text-primary)]">
                  {row.modulo} · {row.accion}
                </p>
                <p className="font-tabular text-[var(--text-secondary)]">
                  {formatearFechaHoraLima(row.ocurrido_en)}
                </p>
              </div>
              <Badge variant={variantAccion(row.accion)}>{row.accion}</Badge>
            </div>
            <p className="font-semibold">
              {row.usuario_nombre ?? "Sistema"} ({row.rol_ejecutor ?? "-"})
            </p>
            <p className="text-[var(--text-secondary)]">
              {row.entidad_tabla}: {row.motivo ?? "-"}
            </p>
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="min-h-11 w-full"
              onClick={() => setEventoDetalle(row)}
            >
              <Eye className="h-4 w-4" aria-hidden="true" />
              <span>Ver Valores Anterior / Nuevo</span>
            </Button>
          </div>
        )}
      />

      <Dialog
        open={Boolean(eventoDetalle)}
        onClose={() => setEventoDetalle(null)}
        title={
          eventoDetalle
            ? `Evento: ${eventoDetalle.modulo} / ${eventoDetalle.accion}`
            : "Detalle de Auditoria"
        }
        description={
          eventoDetalle
            ? `${formatearFechaHoraLima(eventoDetalle.ocurrido_en)} · ${eventoDetalle.usuario_nombre ?? "Sistema"}`
            : undefined
        }
        className="md:max-w-2xl"
        footer={
          <Button
            type="button"
            variant="outline"
            onClick={() => setEventoDetalle(null)}
          >
            Cerrar
          </Button>
        }
      >
        {eventoDetalle ? (
          <div className="space-y-3 text-xs">
            <p>
              <strong>Entidad:</strong> {eventoDetalle.entidad_tabla} (
              <span className="font-tabular">{eventoDetalle.entidad_id}</span>)
            </p>
            <p>
              <strong>Motivo:</strong> {eventoDetalle.motivo ?? "-"}
            </p>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="rounded-[var(--radius-control)] border border-[var(--border-subtle)] bg-[var(--bg-muted)] p-3">
                <p className="mb-1.5 font-bold text-[var(--text-secondary)]">
                  Estado Anterior
                </p>
                <pre className="max-h-60 overflow-auto font-mono text-[11px] whitespace-pre-wrap">
                  {eventoDetalle.estado_anterior
                    ? JSON.stringify(eventoDetalle.estado_anterior, null, 2)
                    : "null"}
                </pre>
              </div>
              <div className="rounded-[var(--radius-control)] border border-[var(--border-subtle)] bg-[var(--bg-muted)] p-3">
                <p className="mb-1.5 font-bold text-[var(--brand-steel)]">
                  Estado Nuevo
                </p>
                <pre className="max-h-60 overflow-auto font-mono text-[11px] whitespace-pre-wrap">
                  {eventoDetalle.estado_nuevo
                    ? JSON.stringify(eventoDetalle.estado_nuevo, null, 2)
                    : "null"}
                </pre>
              </div>
            </div>
          </div>
        ) : null}
      </Dialog>
    </div>
  );
}
