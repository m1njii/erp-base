"use client";

import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import type { ColumnDef } from "@tanstack/react-table";
import { BookOpen, CheckCircle2, Plus, RotateCcw } from "lucide-react";
import {
  listarBitacoraAction,
  registrarBitacoraAction,
  type BitacoraRegistroDTO,
  type ClienteMaestroDTO,
} from "@/features/creditos-clientes/actions";
import type { ContextoOperativoDTO } from "@/server/security/redact";
import { ResponsiveDataGrid } from "@/components/data-display/ResponsiveDataGrid";
import { Badge, type BadgeVariant } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Dialog } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";

type TipoInteraccion =
  | "LLAMADA"
  | "VISITA"
  | "WHATSAPP"
  | "COTIZACION"
  | "COBRANZA"
  | "RECLAMO";

const TIPOS_INTERACCION: TipoInteraccion[] = [
  "LLAMADA",
  "VISITA",
  "WHATSAPP",
  "COTIZACION",
  "COBRANZA",
  "RECLAMO",
];

const BADGE_TIPO: Record<string, BadgeVariant> = {
  LLAMADA: "steel",
  VISITA: "brand",
  WHATSAPP: "success",
  COTIZACION: "neutral",
  COBRANZA: "warning",
  RECLAMO: "danger",
};

function formatearFechaLima(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso.slice(0, 10);
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Lima",
  }).format(d);
}

function formatearHoraLima(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso.slice(11, 16);
  return new Intl.DateTimeFormat("es-PE", {
    timeZone: "America/Lima",
    hour: "2-digit",
    minute: "2-digit",
    hour12: true,
  }).format(d);
}

export function BitacoraClient({
  contextoInicial,
  clientesIniciales,
  bitacoraInicial,
  errorInicial,
}: {
  contextoInicial: ContextoOperativoDTO;
  clientesIniciales: ClienteMaestroDTO[];
  bitacoraInicial: BitacoraRegistroDTO[];
  errorInicial: string | null;
}) {
  const queryClient = useQueryClient();
  const rol = contextoInicial.perfil.rol;
  const accesoRestringido = rol === "ALMACENERO" || rol === "CLIENTE";

  const [clienteFiltro, setClienteFiltro] = useState<string>("");
  const [tipoFiltro, setTipoFiltro] = useState<string>("");

  // Modal Nueva Gestion
  const [modalAbierto, setModalAbierto] = useState(false);
  const [clienteFormId, setClienteFormId] = useState<string>(
    clientesIniciales[0]?.id ?? ""
  );
  const [contactoNombre, setContactoNombre] = useState<string>("");
  const [tipoForm, setTipoForm] = useState<TipoInteraccion>("LLAMADA");
  const [resumenGestion, setResumenGestion] = useState<string>("");
  const [proximaAccionFecha, setProximaAccionFecha] = useState<string>("");
  const [guardando, setGuardando] = useState(false);
  const [errorModal, setErrorModal] = useState<string | null>(null);
  const [mensajeOk, setMensajeOk] = useState<string | null>(null);

  const esInicial = clienteFiltro === "" && tipoFiltro === "";

  const {
    data: registros = [],
    isLoading,
    isFetching,
    error,
    refetch,
  } = useQuery({
    queryKey: ["bitacora-crm", clienteFiltro, tipoFiltro],
    queryFn: async () => {
      const res = await listarBitacoraAction({
        clienteId: clienteFiltro || undefined,
        tipoInteraccion: (tipoFiltro as TipoInteraccion) || undefined,
        limit: 100,
      });
      if (!res.ok) throw new Error(res.error.mensajeUsuario);
      return res.datos;
    },
    initialData: esInicial && !errorInicial ? bitacoraInicial : undefined,
    enabled: !accesoRestringido,
    staleTime: 20_000,
  });

  const abrirModal = () => {
    setErrorModal(null);
    setClienteFormId(clienteFiltro || clientesIniciales[0]?.id || "");
    setContactoNombre("");
    setTipoForm("LLAMADA");
    setResumenGestion("");
    setProximaAccionFecha("");
    setModalAbierto(true);
  };

  const guardarGestion = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorModal(null);

    if (!clienteFormId) {
      setErrorModal("Seleccione un cliente.");
      return;
    }
    if (contactoNombre.trim().length < 2) {
      setErrorModal("Indique el nombre del contacto.");
      return;
    }
    if (resumenGestion.trim().length < 5) {
      setErrorModal("El resumen de gestion debe tener al menos 5 caracteres.");
      return;
    }

    setGuardando(true);
    try {
      const res = await registrarBitacoraAction({
        clienteId: clienteFormId,
        contactoNombre: contactoNombre.trim(),
        tipoInteraccion: tipoForm,
        resumenGestion: resumenGestion.trim(),
        proximaAccionFecha: proximaAccionFecha || null,
      });

      if (!res.ok) {
        setErrorModal(res.error.mensajeUsuario);
        return;
      }

      setMensajeOk("Gestion registrada en bitacora CRM correctamente.");
      setModalAbierto(false);
      await queryClient.invalidateQueries({ queryKey: ["bitacora-crm"] });
    } finally {
      setGuardando(false);
    }
  };

  const columns: ColumnDef<BitacoraRegistroDTO, unknown>[] = [
    {
      accessorKey: "creado_en",
      header: "Fecha",
      cell: ({ row }) => (
        <div className="space-y-0.5 font-tabular text-xs whitespace-nowrap">
          <p className="font-semibold text-[var(--text-primary)]">
            {formatearFechaLima(row.original.creado_en)}
          </p>
          <p className="text-[var(--text-secondary)]">
            {formatearHoraLima(row.original.creado_en)}
          </p>
        </div>
      ),
    },
    {
      id: "cliente",
      header: "Cliente / Contacto",
      cell: ({ row }) => (
        <div className="min-w-[200px] space-y-0.5 text-xs">
          <p className="font-semibold text-[var(--text-primary)]">
            {row.original.cliente_razon_social ?? row.original.cliente_id}
          </p>
          <p className="text-[var(--text-secondary)]">
            Contacto: <strong>{row.original.contacto_nombre}</strong>
            {row.original.cliente_documento
              ? ` | ${row.original.cliente_documento}`
              : ""}
          </p>
        </div>
      ),
    },
    {
      accessorKey: "tipo_interaccion",
      header: "Tipo",
      cell: ({ row }) => (
        <Badge variant={BADGE_TIPO[row.original.tipo_interaccion] ?? "neutral"}>
          {row.original.tipo_interaccion}
        </Badge>
      ),
    },
    {
      accessorKey: "resumen_gestion",
      header: "Resumen de Gestion",
      cell: ({ row }) => (
        <p className="max-w-md text-xs text-[var(--text-primary)]">
          {row.original.resumen_gestion}
        </p>
      ),
    },
    {
      id: "seguimiento",
      header: "Prox. Accion / Asesor",
      cell: ({ row }) => (
        <div className="space-y-0.5 text-xs">
          <p className="font-tabular font-medium text-[var(--text-primary)]">
            {row.original.proxima_accion_fecha
              ? `Prox: ${row.original.proxima_accion_fecha}`
              : "Sin fecha prox."}
          </p>
          <p className="text-[var(--text-secondary)]">
            {row.original.vendedor_nombre ?? "-"}
          </p>
        </div>
      ),
    },
  ];

  const errorActual = error
    ? {
        title: "No se pudo consultar la bitacora",
        message: error.message,
        onRetry: () => refetch(),
      }
    : errorInicial && esInicial
      ? {
          title: "Error inicial en bitacora",
          message: errorInicial,
          onRetry: () => refetch(),
        }
      : null;

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wider text-[var(--brand-crimson)]">
            Seguimiento Comercial y Cobranza
          </p>
          <h1 className="text-xl font-bold tracking-tight text-[var(--text-primary)] sm:text-2xl">
            Bitacora CRM de Clientes
          </h1>
          <p className="text-sm text-[var(--text-secondary)]">
            Registro de llamadas, visitas, cotizaciones y gestiones de cobranza por cliente.
          </p>
        </div>

        {!accesoRestringido ? (
          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              variant="outline"
              loading={isFetching}
              onClick={() => refetch()}
            >
              <RotateCcw className="h-4 w-4" aria-hidden="true" />
              <span>Actualizar</span>
            </Button>
            <Button type="button" variant="brand" onClick={abrirModal}>
              <Plus className="h-4 w-4" aria-hidden="true" />
              <span>Registrar Gestion</span>
            </Button>
          </div>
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
              Su rol ({rol}) no tiene acceso al modulo CRM de bitacora comercial.
            </p>
          </CardContent>
        </Card>
      ) : (
        <>
          <Card>
            <CardContent className="grid grid-cols-1 gap-3 pt-4 sm:grid-cols-2">
              <div className="space-y-1">
                <label
                  htmlFor="bit-cliente"
                  className="text-xs font-semibold text-[var(--text-secondary)]"
                >
                  Filtrar por Cliente
                </label>
                <Select
                  id="bit-cliente"
                  value={clienteFiltro}
                  onChange={(e) => setClienteFiltro(e.target.value)}
                >
                  <option value="">Todos los clientes</option>
                  {clientesIniciales.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.numero_documento} - {c.razon_social}
                    </option>
                  ))}
                </Select>
              </div>

              <div className="space-y-1">
                <label
                  htmlFor="bit-tipo"
                  className="text-xs font-semibold text-[var(--text-secondary)]"
                >
                  Tipo de Interaccion
                </label>
                <Select
                  id="bit-tipo"
                  value={tipoFiltro}
                  onChange={(e) => setTipoFiltro(e.target.value)}
                >
                  <option value="">Todas las interacciones</option>
                  {TIPOS_INTERACCION.map((t) => (
                    <option key={t} value={t}>
                      {t}
                    </option>
                  ))}
                </Select>
              </div>
            </CardContent>
          </Card>

          <ResponsiveDataGrid
            data={registros}
            columns={columns}
            getRowId={(row) => row.id}
            isLoading={isLoading}
            loadingLabel="Cargando registros de bitacora..."
            error={errorActual}
            empty={{
              title: "Sin gestiones registradas",
              description:
                "Registre la primera llamada, visita o gestion de cobranza para iniciar el historial.",
              actionLabel: "Registrar Gestion",
              onAction: abrirModal,
              icon: <BookOpen className="h-6 w-6" aria-hidden="true" />,
            }}
            caption="Bitacora de gestiones CRM"
            renderMobileCard={(row) => (
              <div className="space-y-2">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <p className="text-sm font-semibold text-[var(--text-primary)]">
                      {row.cliente_razon_social ?? row.cliente_id}
                    </p>
                    <p className="font-tabular text-xs text-[var(--text-secondary)]">
                      {formatearFechaLima(row.creado_en)}{" "}
                      {formatearHoraLima(row.creado_en)} | Contacto:{" "}
                      {row.contacto_nombre}
                    </p>
                  </div>
                  <Badge variant={BADGE_TIPO[row.tipo_interaccion] ?? "neutral"}>
                    {row.tipo_interaccion}
                  </Badge>
                </div>
                <p className="text-xs text-[var(--text-primary)]">
                  {row.resumen_gestion}
                </p>
                <p className="text-[11px] text-[var(--text-secondary)]">
                  {row.proxima_accion_fecha
                    ? `Prox. accion: ${row.proxima_accion_fecha} | `
                    : ""}
                  Asesor: {row.vendedor_nombre ?? "-"}
                </p>
              </div>
            )}
          />

          <Dialog
            open={modalAbierto}
            onClose={() => setModalAbierto(false)}
            title="Registrar Gestion en Bitacora"
            description="Documenta la interaccion comercial o de cobranza con el cliente."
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
                  form="form-nueva-bitacora"
                  variant="brand"
                  loading={guardando}
                >
                  Guardar Gestion
                </Button>
              </>
            }
          >
            <form
              id="form-nueva-bitacora"
              onSubmit={guardarGestion}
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

              <div className="space-y-1">
                <label
                  htmlFor="nb-cliente"
                  className="text-xs font-semibold text-[var(--text-secondary)]"
                >
                  Cliente *
                </label>
                <Select
                  id="nb-cliente"
                  value={clienteFormId}
                  onChange={(e) => setClienteFormId(e.target.value)}
                  required
                >
                  <option value="">Seleccione un cliente...</option>
                  {clientesIniciales.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.numero_documento} - {c.razon_social}
                    </option>
                  ))}
                </Select>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div className="space-y-1">
                  <label
                    htmlFor="nb-contacto"
                    className="text-xs font-semibold text-[var(--text-secondary)]"
                  >
                    Contacto *
                  </label>
                  <Input
                    id="nb-contacto"
                    value={contactoNombre}
                    onChange={(e) => setContactoNombre(e.target.value)}
                    placeholder="Nombre del contacto"
                    maxLength={150}
                    required
                  />
                </div>

                <div className="space-y-1">
                  <label
                    htmlFor="nb-tipo"
                    className="text-xs font-semibold text-[var(--text-secondary)]"
                  >
                    Tipo de Interaccion *
                  </label>
                  <Select
                    id="nb-tipo"
                    value={tipoForm}
                    onChange={(e) =>
                      setTipoForm(e.target.value as TipoInteraccion)
                    }
                  >
                    {TIPOS_INTERACCION.map((t) => (
                      <option key={t} value={t}>
                        {t}
                      </option>
                    ))}
                  </Select>
                </div>
              </div>

              <div className="space-y-1">
                <label
                  htmlFor="nb-resumen"
                  className="text-xs font-semibold text-[var(--text-secondary)]"
                >
                  Resumen de la Gestion *
                </label>
                <textarea
                  id="nb-resumen"
                  rows={3}
                  value={resumenGestion}
                  onChange={(e) => setResumenGestion(e.target.value)}
                  placeholder="Detalle acuerdos, requerimientos de maquinaria/herramientas o compromiso de pago..."
                  maxLength={2000}
                  required
                  className="w-full rounded-[var(--radius-control)] border border-[var(--border-control)] bg-[var(--bg-surface)] px-3 py-2 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-secondary)]"
                />
              </div>

              <div className="space-y-1">
                <label
                  htmlFor="nb-fecha"
                  className="text-xs font-semibold text-[var(--text-secondary)]"
                >
                  Fecha Proxima Accion (opcional)
                </label>
                <Input
                  id="nb-fecha"
                  type="date"
                  value={proximaAccionFecha}
                  onChange={(e) => setProximaAccionFecha(e.target.value)}
                />
              </div>
            </form>
          </Dialog>
        </>
      )}
    </div>
  );
}
