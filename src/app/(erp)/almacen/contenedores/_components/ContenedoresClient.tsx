"use client";

import { useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import type { ColumnDef } from "@tanstack/react-table";
import {
  Camera,
  CheckCircle2,
  Clock,
  Container,
  Lock,
  Plus,
  Search,
  UserCheck,
} from "lucide-react";
import {
  listarControlContenedoresAction,
  type ControlContenedorDTO,
} from "@/features/almacen-contenedores/actions";
import type { ContextoOperativoDTO } from "@/server/security/redact";
import {
  ACCEPT_IMAGENES_ESTANDAR,
  convertirArchivoAWebp,
} from "@/lib/imagen-webp";
import { ResponsiveDataGrid } from "@/components/data-display/ResponsiveDataGrid";
import { Badge, type BadgeVariant } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Dialog } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";

function formatearFechaHoraLima(iso: string | null | undefined): string {
  if (!iso) return "-";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return new Intl.DateTimeFormat("es-PE", {
    timeZone: "America/Lima",
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(d);
}

function calcularDuracion(inicio: string | null, fin: string | null): string {
  if (!inicio || !fin) return "-";
  const ms = new Date(fin).getTime() - new Date(inicio).getTime();
  if (Number.isNaN(ms) || ms < 0) return "-";
  const mins = Math.round(ms / 60000);
  if (mins < 60) return `${mins} min`;
  const hrs = Math.floor(mins / 60);
  const rem = mins % 60;
  return `${hrs}h ${rem}m`;
}

const BADGE_ESTADO: Record<ControlContenedorDTO["estado"], BadgeVariant> = {
  RECEPCION: "warning",
  EN_DESCARGA: "steel",
  COMPLETADO: "success",
};

export function ContenedoresClient({
  contextoInicial,
  datosIniciales,
  errorInicial,
}: {
  contextoInicial: ContextoOperativoDTO;
  datosIniciales: ControlContenedorDTO[];
  errorInicial: string | null;
}) {
  const queryClient = useQueryClient();
  const esAdmin = contextoInicial.perfil.rol === "ADMIN";
  const puedeRegistrar =
    esAdmin || contextoInicial.perfil.rol === "ALMACENERO";

  const [almacenId, setAlmacenId] = useState<string>(
    esAdmin ? "" : contextoInicial.almacenActivo?.id ?? ""
  );
  const [busqueda, setBusqueda] = useState("");
  const [mensajeOk, setMensajeOk] = useState<string | null>(null);

  // Modal registro / subida de fotos
  const [modalAbierto, setModalAbierto] = useState(false);
  const [contenedorEditando, setContenedorEditando] =
    useState<ControlContenedorDTO | null>(null);
  const [codigoContenedor, setCodigoContenedor] = useState("");
  const [almacenFormId, setAlmacenFormId] = useState(
    contextoInicial.almacenActivo?.id ??
      contextoInicial.almacenesAutorizados[0]?.id ??
      ""
  );
  const [observaciones, setObservaciones] = useState("");
  const [fotoCandado, setFotoCandado] = useState<File | null>(null);
  const [fotoVoucher, setFotoVoucher] = useState<File | null>(null);
  const [fotoApertura, setFotoApertura] = useState<File | null>(null);
  const [fotoDescarga, setFotoDescarga] = useState<File | null>(null);
  const [guardando, setGuardando] = useState(false);
  const [errorForm, setErrorForm] = useState<string | null>(null);

  // Modal visor rapido de imagen
  const [visorFoto, setVisorFoto] = useState<{
    titulo: string;
    url: string;
  } | null>(null);

  const esInicial =
    almacenId === (esAdmin ? "" : contextoInicial.almacenActivo?.id ?? "");

  const {
    data: registros = [],
    isLoading,
    error,
    refetch,
  } = useQuery({
    queryKey: ["control-contenedores", almacenId || "all"],
    queryFn: async () => {
      const res = await listarControlContenedoresAction(almacenId || null);
      if (!res.ok) throw new Error(res.error.mensajeUsuario);
      return res.datos;
    },
    initialData: esInicial ? datosIniciales : undefined,
  });

  const filtrados = useMemo(() => {
    const q = busqueda.trim().toUpperCase();
    if (!q) return registros;
    return registros.filter(
      (r) =>
        r.codigo_contenedor.toUpperCase().includes(q) ||
        r.registrado_por_nombre.toUpperCase().includes(q) ||
        (r.almacen_nombre ?? "").toUpperCase().includes(q)
    );
  }, [registros, busqueda]);

  const conteos = useMemo(() => {
    let enDescarga = 0;
    let completados = 0;
    for (const r of registros) {
      if (r.estado === "COMPLETADO") completados += 1;
      else enDescarga += 1;
    }
    return {
      total: registros.length,
      enDescarga,
      completados,
    };
  }, [registros]);

  const abrirNuevo = () => {
    setContenedorEditando(null);
    setCodigoContenedor("");
    setAlmacenFormId(
      contextoInicial.almacenActivo?.id ??
        contextoInicial.almacenesAutorizados[0]?.id ??
        ""
    );
    setObservaciones("");
    setFotoCandado(null);
    setFotoVoucher(null);
    setFotoApertura(null);
    setFotoDescarga(null);
    setErrorForm(null);
    setModalAbierto(true);
  };

  const abrirEditar = (item: ControlContenedorDTO) => {
    setContenedorEditando(item);
    setCodigoContenedor(item.codigo_contenedor);
    setAlmacenFormId(item.almacen_id);
    setObservaciones(item.observaciones ?? "");
    setFotoCandado(null);
    setFotoVoucher(null);
    setFotoApertura(null);
    setFotoDescarga(null);
    setErrorForm(null);
    setModalAbierto(true);
  };

  const guardarSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorForm(null);
    setMensajeOk(null);

    if (!contenedorEditando && codigoContenedor.trim().length < 3) {
      setErrorForm("Ingresa el codigo del contenedor (min. 3 caracteres).");
      return;
    }
    if (!contenedorEditando && !almacenFormId) {
      setErrorForm("Selecciona la sede de recepcion.");
      return;
    }

    setGuardando(true);
    try {
      const codigoFinal = codigoContenedor.trim().toUpperCase();
      const obsFinal = observaciones.trim();
      const paresConArchivo: Array<[string, File]> = (
        [
          ["fotoCandado", fotoCandado],
          ["fotoVoucher", fotoVoucher],
          ["fotoApertura", fotoApertura],
          ["fotoDescarga", fotoDescarga],
        ] as Array<[string, File | null]>
      ).filter((par): par is [string, File] => par[1] !== null);

      const enviarContenedor = async (fd: FormData) => {
        const resp = await fetch("/api/almacen/contenedores/evidencia", {
          method: "POST",
          body: fd,
        });
        const json = (await resp.json()) as {
          ok: boolean;
          datos?: { id: string };
          error?: { mensajeUsuario?: string };
        };
        if (!resp.ok || !json.ok || !json.datos?.id) {
          throw new Error(
            json.error?.mensajeUsuario ??
              "No se pudo guardar el control del contenedor."
          );
        }
        return json.datos.id;
      };

      // Subida secuencial (1 foto por request) para respetar el limite de 4.5 MB de Vercel Serverless.
      const fdBase = new FormData();
      if (contenedorEditando) {
        fdBase.set("contenedorId", contenedorEditando.id);
      } else {
        fdBase.set("almacenId", almacenFormId);
      }
      fdBase.set("codigoContenedor", codigoFinal);
      if (obsFinal) {
        fdBase.set("observaciones", obsFinal);
      }

      if (paresConArchivo.length > 0) {
        const [campoInicial, archivoInicial] = paresConArchivo[0];
        const webpInicial = await convertirArchivoAWebp(archivoInicial, {
          maxAncho: 1600,
          maxAlto: 1800,
          calidad: 0.85,
        });
        fdBase.set(campoInicial, webpInicial.file);
      }

      const registroId = await enviarContenedor(fdBase);

      for (let i = 1; i < paresConArchivo.length; i++) {
        const [campo, archivo] = paresConArchivo[i];
        const webp = await convertirArchivoAWebp(archivo, {
          maxAncho: 1600,
          maxAlto: 1800,
          calidad: 0.85,
        });
        const fdExtra = new FormData();
        fdExtra.set("contenedorId", registroId);
        fdExtra.set("codigoContenedor", codigoFinal);
        fdExtra.set(campo, webp.file);
        await enviarContenedor(fdExtra);
      }

      setModalAbierto(false);
      setMensajeOk(
        `Control de contenedor ${codigoContenedor.trim().toUpperCase()} guardado en formato WebP.`
      );
      await queryClient.invalidateQueries({ queryKey: ["control-contenedores"] });
    } catch (err) {
      setErrorForm(
        err instanceof Error
          ? err.message
          : "Error al procesar o subir las fotografias."
      );
    } finally {
      setGuardando(false);
    }
  };

  const columnas: ColumnDef<ControlContenedorDTO, unknown>[] = [
    {
      id: "contenedor",
      header: "Contenedor / Sede",
      cell: ({ row }) => {
        const r = row.original;
        return (
          <div className="space-y-0.5">
            <p className="font-tabular text-sm font-bold text-[var(--text-primary)]">
              {r.codigo_contenedor}
            </p>
            <p className="text-xs text-[var(--text-secondary)]">
              {r.almacen_nombre ?? "-"}
            </p>
            {r.observaciones ? (
              <p className="text-[11px] text-[var(--text-secondary)]">
                {r.observaciones}
              </p>
            ) : null}
          </div>
        );
      },
    },
    {
      id: "responsable",
      header: "Responsable y Tiempos",
      cell: ({ row }) => {
        const r = row.original;
        return (
          <div className="space-y-1 text-xs">
            <p className="inline-flex items-center gap-1 font-semibold text-[var(--text-primary)]">
              <UserCheck
                className="h-3.5 w-3.5 text-[var(--brand-steel)]"
                aria-hidden="true"
              />
              <span>{r.registrado_por_nombre}</span>
            </p>
            <p className="font-tabular text-[var(--text-secondary)]">
              Inicio: <strong>{formatearFechaHoraLima(r.hora_inicio)}</strong>
            </p>
            <p className="font-tabular text-[var(--text-secondary)]">
              Fin: <strong>{formatearFechaHoraLima(r.hora_fin)}</strong>
              {r.hora_inicio && r.hora_fin
                ? ` (${calcularDuracion(r.hora_inicio, r.hora_fin)})`
                : ""}
            </p>
          </div>
        );
      },
    },
    {
      id: "evidencias",
      header: "Evidencias (WebP)",
      cell: ({ row }) => {
        const r = row.original;
        const etapas = [
          { label: "Candado", url: r.url_foto_candado },
          { label: "Voucher", url: r.url_foto_voucher },
          { label: "Apertura", url: r.url_foto_apertura },
          { label: "Descarga", url: r.url_foto_descarga_completa },
        ];
        return (
          <div className="flex flex-wrap gap-1.5">
            {etapas.map((et) =>
              et.url ? (
                <button
                  key={et.label}
                  type="button"
                  onClick={() =>
                    setVisorFoto({
                      titulo: `${r.codigo_contenedor} — ${et.label}`,
                      url: et.url!,
                    })
                  }
                  className="inline-flex items-center gap-1 rounded border border-[var(--status-success-border)] bg-[var(--status-success-bg)] px-2 py-1 text-[11px] font-semibold text-[var(--status-success-fg)] cursor-pointer hover:opacity-90"
                >
                  <CheckCircle2 className="h-3 w-3" aria-hidden="true" />
                  <span>{et.label}</span>
                </button>
              ) : (
                <span
                  key={et.label}
                  className="inline-flex items-center rounded border border-[var(--border-subtle)] bg-[var(--bg-muted)] px-2 py-1 text-[11px] text-[var(--text-secondary)]"
                >
                  {et.label}: Pend.
                </span>
              )
            )}
          </div>
        );
      },
    },
    {
      id: "estado",
      header: "Estado",
      cell: ({ row }) => (
        <Badge variant={BADGE_ESTADO[row.original.estado]}>
          {row.original.estado.replace("_", " ")}
        </Badge>
      ),
    },
    {
      id: "acciones",
      header: "Acciones",
      cell: ({ row }) =>
        puedeRegistrar ? (
          <Button
            size="sm"
            variant="outline"
            onClick={() => abrirEditar(row.original)}
          >
            <Camera className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Subir / Editar</span>
          </Button>
        ) : null,
    },
  ];

  return (
    <div className="space-y-5">
      <section className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wider text-[var(--brand-crimson)]">
            Almacen y Recepcion
          </p>
          <h1 className="text-xl font-bold tracking-tight text-[var(--text-primary)] sm:text-2xl">
            Control de Contenedores
          </h1>
          <p className="text-xs sm:text-sm text-[var(--text-secondary)]">
            Registro fotografico de llegada, candado, voucher del proveedor, apertura y descarga completa.
          </p>
        </div>

        {puedeRegistrar ? (
          <Button variant="brand" onClick={abrirNuevo}>
            <Plus className="h-4 w-4" aria-hidden="true" />
            <span>Registrar Contenedor</span>
          </Button>
        ) : null}
      </section>

      {/* Panel de Control Visual para Administracion y Supervisores */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <Card>
          <CardContent className="flex items-center justify-between p-4">
            <div>
              <p className="text-xs text-[var(--text-secondary)]">
                Contenedores Registrados
              </p>
              <p className="mt-1 font-tabular text-2xl font-bold">
                {conteos.total}
              </p>
            </div>
            <Container
              className="h-6 w-6 text-[var(--brand-steel)]"
              aria-hidden="true"
            />
          </CardContent>
        </Card>
        <Card>
          <CardContent className="flex items-center justify-between p-4">
            <div>
              <p className="text-xs text-[var(--text-secondary)]">
                En Recepcion / Descarga
              </p>
              <p className="mt-1 font-tabular text-2xl font-bold text-[var(--status-warning-fg)]">
                {conteos.enDescarga}
              </p>
            </div>
            <Clock
              className="h-6 w-6 text-[var(--status-warning-fg)]"
              aria-hidden="true"
            />
          </CardContent>
        </Card>
        <Card>
          <CardContent className="flex items-center justify-between p-4">
            <div>
              <p className="text-xs text-[var(--text-secondary)]">
                Descarga Completa
              </p>
              <p className="mt-1 font-tabular text-2xl font-bold text-[var(--status-success-fg)]">
                {conteos.completados}
              </p>
            </div>
            <CheckCircle2
              className="h-6 w-6 text-[var(--status-success-fg)]"
              aria-hidden="true"
            />
          </CardContent>
        </Card>
      </div>

      {mensajeOk ? (
        <div
          role="status"
          className="rounded-[var(--radius-control)] border border-[var(--status-success-border)] bg-[var(--status-success-bg)] px-4 py-2.5 text-sm font-medium text-[var(--status-success-fg)]"
        >
          {mensajeOk}
        </div>
      ) : null}

      <Card>
        <CardContent className="grid grid-cols-1 gap-3 p-4 sm:grid-cols-3">
          <div className="relative sm:col-span-2">
            <Search
              className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--text-secondary)]"
              aria-hidden="true"
            />
            <Input
              type="search"
              value={busqueda}
              onChange={(e) => setBusqueda(e.target.value)}
              placeholder="Buscar por codigo de contenedor, usuario o sede..."
              className="pl-9"
            />
          </div>
          <Select
            value={almacenId}
            onChange={(e) => setAlmacenId(e.target.value)}
            aria-label="Filtrar por sede"
          >
            {esAdmin ? <option value="">Todas las sedes</option> : null}
            {contextoInicial.almacenesAutorizados.map((a) => (
              <option key={a.id} value={a.id}>
                {a.codigo_tienda}:{a.nombre}
              </option>
            ))}
          </Select>
        </CardContent>
      </Card>

      <ResponsiveDataGrid
        data={filtrados}
        columns={columnas}
        getRowId={(r) => r.id}
        isLoading={isLoading}
        loadingLabel="Cargando control de contenedores..."
        error={
          error || errorInicial
            ? {
                title: "Error al cargar contenedores",
                message:
                  error instanceof Error
                    ? error.message
                    : errorInicial ?? "Error desconocido",
                onRetry: () => {
                  void refetch();
                },
              }
            : null
        }
        empty={{
          title: "Sin contenedores registrados",
          description:
            "Registra la llegada de un contenedor con sus fotos de candado, voucher, apertura y descarga.",
        }}
        renderMobileCard={(r) => (
          <div className="space-y-2.5">
            <div className="flex items-start justify-between gap-2">
              <div>
                <p className="font-tabular text-base font-bold text-[var(--text-primary)]">
                  {r.codigo_contenedor}
                </p>
                <p className="text-xs text-[var(--text-secondary)]">
                  {r.almacen_nombre ?? "-"}
                </p>
              </div>
              <Badge variant={BADGE_ESTADO[r.estado]}>
                {r.estado.replace("_", " ")}
              </Badge>
            </div>
            <div className="space-y-0.5 text-xs text-[var(--text-secondary)]">
              <p>
                Subido por:{" "}
                <strong className="text-[var(--text-primary)]">
                  {r.registrado_por_nombre}
                </strong>
              </p>
              <p className="font-tabular">
                Inicio: {formatearFechaHoraLima(r.hora_inicio)}
              </p>
              <p className="font-tabular">
                Fin: {formatearFechaHoraLima(r.hora_fin)}
              </p>
            </div>
            {puedeRegistrar ? (
              <Button
                size="sm"
                variant="outline"
                onClick={() => abrirEditar(r)}
                className="w-full"
              >
                <Camera className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Subir / Editar Fotos</span>
              </Button>
            ) : null}
          </div>
        )}
      />

      {/* Modal Registro / Subida de Fotos por Etapa */}
      <Dialog
        open={modalAbierto}
        onClose={() => setModalAbierto(false)}
        title={
          contenedorEditando
            ? `Control Contenedor ${contenedorEditando.codigo_contenedor}`
            : "Registrar Llegada de Contenedor"
        }
        description="Todas las fotos (PNG/JPG/JPEG) se convierten automaticamente a WebP."
        className="md:max-w-2xl"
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
              form="form-control-contenedor"
              variant="brand"
              loading={guardando}
            >
              Guardar Control
            </Button>
          </>
        }
      >
        <form
          id="form-control-contenedor"
          onSubmit={guardarSubmit}
          className="space-y-4"
        >
          {errorForm ? (
            <div
              role="alert"
              className="rounded-[var(--radius-control)] border border-[var(--status-danger-border)] bg-[var(--status-danger-bg)] px-3 py-2 text-xs font-medium text-[var(--status-danger-fg)]"
            >
              {errorForm}
            </div>
          ) : null}

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="space-y-1">
              <label
                htmlFor="cc-codigo"
                className="text-xs font-semibold text-[var(--text-secondary)]"
              >
                Codigo del Contenedor *
              </label>
              <Input
                id="cc-codigo"
                value={codigoContenedor}
                onChange={(e) =>
                  setCodigoContenedor(e.target.value.toUpperCase())
                }
                placeholder="Ej: MSCU-901234-5"
                maxLength={60}
                required
              />
            </div>

            <div className="space-y-1">
              <label
                htmlFor="cc-sede"
                className="text-xs font-semibold text-[var(--text-secondary)]"
              >
                Sede de Recepcion *
              </label>
              <Select
                id="cc-sede"
                value={almacenFormId}
                onChange={(e) => setAlmacenFormId(e.target.value)}
                disabled={Boolean(contenedorEditando)}
              >
                {contextoInicial.almacenesAutorizados.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.codigo_tienda}:{a.nombre}
                  </option>
                ))}
              </Select>
            </div>
          </div>

          <div className="space-y-1">
            <label
              htmlFor="cc-obs"
              className="text-xs font-semibold text-[var(--text-secondary)]"
            >
              Observaciones
            </label>
            <Input
              id="cc-obs"
              value={observaciones}
              onChange={(e) => setObservaciones(e.target.value)}
              placeholder="Notas de precinto, estado de carga, incidencias..."
            />
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="space-y-1.5 rounded-[var(--radius-control)] border border-[var(--border-subtle)] p-3">
              <label
                htmlFor="cc-foto-candado"
                className="flex items-center gap-1.5 text-xs font-semibold text-[var(--text-primary)]"
              >
                <Lock className="h-3.5 w-3.5 text-[var(--brand-steel)]" aria-hidden="true" />
                <span>1. Foto Candado / Precinto</span>
              </label>
              {contenedorEditando?.url_foto_candado ? (
                <a
                  href={contenedorEditando.url_foto_candado}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="block text-[11px] font-semibold text-[var(--status-success-fg)] underline"
                >
                  Ver foto actual
                </a>
              ) : null}
              <Input
                id="cc-foto-candado"
                type="file"
                accept={ACCEPT_IMAGENES_ESTANDAR}
                onChange={(e) => setFotoCandado(e.target.files?.[0] ?? null)}
              />
            </div>

            <div className="space-y-1.5 rounded-[var(--radius-control)] border border-[var(--border-subtle)] p-3">
              <label
                htmlFor="cc-foto-voucher"
                className="text-xs font-semibold text-[var(--text-primary)]"
              >
                2. Voucher / Ficha del Proveedor
              </label>
              {contenedorEditando?.url_foto_voucher ? (
                <a
                  href={contenedorEditando.url_foto_voucher}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="block text-[11px] font-semibold text-[var(--status-success-fg)] underline"
                >
                  Ver foto actual
                </a>
              ) : null}
              <Input
                id="cc-foto-voucher"
                type="file"
                accept={ACCEPT_IMAGENES_ESTANDAR}
                onChange={(e) => setFotoVoucher(e.target.files?.[0] ?? null)}
              />
            </div>

            <div className="space-y-1.5 rounded-[var(--radius-control)] border border-[var(--border-subtle)] p-3">
              <label
                htmlFor="cc-foto-apertura"
                className="text-xs font-semibold text-[var(--text-primary)]"
              >
                3. Foto al Abrir Contenedor
              </label>
              {contenedorEditando?.url_foto_apertura ? (
                <a
                  href={contenedorEditando.url_foto_apertura}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="block text-[11px] font-semibold text-[var(--status-success-fg)] underline"
                >
                  Ver foto actual
                </a>
              ) : null}
              <Input
                id="cc-foto-apertura"
                type="file"
                accept={ACCEPT_IMAGENES_ESTANDAR}
                onChange={(e) => setFotoApertura(e.target.files?.[0] ?? null)}
              />
            </div>

            <div className="space-y-1.5 rounded-[var(--radius-control)] border border-[var(--border-subtle)] p-3">
              <label
                htmlFor="cc-foto-descarga"
                className="text-xs font-semibold text-[var(--text-primary)]"
              >
                4. Foto al Terminar Descarga Completa
              </label>
              {contenedorEditando?.url_foto_descarga_completa ? (
                <a
                  href={contenedorEditando.url_foto_descarga_completa}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="block text-[11px] font-semibold text-[var(--status-success-fg)] underline"
                >
                  Ver foto actual
                </a>
              ) : null}
              <Input
                id="cc-foto-descarga"
                type="file"
                accept={ACCEPT_IMAGENES_ESTANDAR}
                onChange={(e) => setFotoDescarga(e.target.files?.[0] ?? null)}
              />
            </div>
          </div>
        </form>
      </Dialog>

      {/* Visor Rapido de Foto */}
      <Dialog
        open={Boolean(visorFoto)}
        onClose={() => setVisorFoto(null)}
        title={visorFoto?.titulo ?? "Evidencia Fotografica"}
        className="md:max-w-2xl"
      >
        {visorFoto ? (
          <div className="overflow-hidden rounded-[var(--radius-control)] border border-[var(--border-subtle)] bg-[var(--bg-muted)]">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={visorFoto.url}
              alt={visorFoto.titulo}
              className="max-h-[70vh] w-full object-contain"
            />
          </div>
        ) : null}
      </Dialog>
    </div>
  );
}
