"use client";

import { useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import type { ColumnDef } from "@tanstack/react-table";
import {
  AlertTriangle,
  Camera,
  CheckCircle2,
  Eye,
  FileText,
  Printer,
  RotateCcw,
  Search,
  Trash2,
  Truck,
  Upload,
} from "lucide-react";
import {
  ACCEPT_IMAGENES_ESTANDAR,
  convertirArchivoAWebp,
} from "@/lib/imagen-webp";
import {
  actualizarEstadoDespachoGuiaAction,
  listarDespachosYFlotaAction,
  marcarPedidoEnRutaAction,
} from "@/features/almacen-zonas/actions";
import type { EstadoDespachoGuia } from "@/lib/validaciones/almacen";
import type { ContextoOperativoDTO, GuiaRemisionDTO } from "@/server/security/redact";
import { ResponsiveDataGrid } from "@/components/data-display/ResponsiveDataGrid";
import { Badge, type BadgeVariant } from "@/components/ui/badge";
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

export interface GuiaDespachoItem {
  guia: GuiaRemisionDTO;
  almacenOrigenNombre: string | null;
  agenciaRazonSocial: string | null;
  choferConductor: string | null;
  choferPlaca: string | null;
  pedidoNumero: number | null;
}

export interface ChoferFlotaDTO {
  id: string;
  dni_conductor: string;
  nombres_conductor: string;
  licencia_conducir: string;
  placa_tracto: string;
  placa_carreta: string | null;
  marca_vehiculo: string | null;
  carga_util_kg: number | null;
  certificado_habilitacion: string | null;
}

export interface AgenciaFlotaDTO {
  id: string;
  ruc: string;
  razon_social: string;
  direccion_agencia: string;
  telefono: string | null;
  registro_mtc: string | null;
}

export interface PedidoPendienteDespachoDTO {
  id: string;
  numero_pedido: number;
  estado: string;
  fecha_emision: string;
  fecha_despacho_programada: string | null;
  nota_ruta: string | null;
  despachado_ruta_en: string | null;
  peso_total_kg: number;
  punto_entrega_direccion: string | null;
  receptor_nombre: string | null;
  cliente_razon_social: string | null;
}

export interface DespachosData {
  guias: GuiaDespachoItem[];
  choferes: ChoferFlotaDTO[];
  agencias: AgenciaFlotaDTO[];
  pedidosPendientesDespacho: PedidoPendienteDespachoDTO[];
}

const BADGE_ESTADO_DESPACHO: Record<string, BadgeVariant> = {
  PENDIENTE: "warning",
  EN_RUTA: "steel",
  ENTREGADO: "success",
  ANULADO: "danger",
};

function formatearModalidadTransporte(modalidad: string): string {
  return modalidad === "01"
    ? "Transporte Publico (01)"
    : "Transporte Privado (02)";
}

export function DespachosClient({
  contextoInicial,
  dataInicial,
  errorInicial,
}: {
  contextoInicial: ContextoOperativoDTO;
  dataInicial: DespachosData;
  errorInicial: string | null;
}) {
  const queryClient = useQueryClient();
  const rol = contextoInicial.perfil.rol;
  const puedeCambiarEstado = rol === "ADMIN" || rol === "ALMACENERO";

  const [almacenId, setAlmacenId] = useState<string>(
    contextoInicial.almacenActivo?.id ?? ""
  );
  const [estadoFiltro, setEstadoFiltro] = useState<string>("TODOS");
  const [q, setQ] = useState<string>("");
  const [tabActivo, setTabActivo] = useState<string>("guias");
  const [actualizandoId, setActualizandoId] = useState<string | null>(null);
  const [marcandoRutaId, setMarcandoRutaId] = useState<string | null>(null);
  const [notaRutaModal, setNotaRutaModal] =
    useState<PedidoPendienteDespachoDTO | null>(null);
  const [errorAccion, setErrorAccion] = useState<string | null>(null);
  const [mensajeOk, setMensajeOk] = useState<string | null>(null);

  const hoyLima = useMemo(
    () =>
      new Intl.DateTimeFormat("en-CA", {
        timeZone: "America/Lima",
      }).format(new Date()),
    []
  );

  const marcarEnRuta = async (row: PedidoPendienteDespachoDTO) => {
    setErrorAccion(null);
    setMensajeOk(null);
    setMarcandoRutaId(row.id);
    try {
      const res = await marcarPedidoEnRutaAction({ pedidoId: row.id });
      if (!res.ok) {
        setErrorAccion(res.error.mensajeUsuario);
        return;
      }
      await queryClient.invalidateQueries({
        queryKey: ["almacen", "despachos", almacenId],
      });
      setMensajeOk(
        `Pedido #${row.numero_pedido} registrado como salido a ruta.`
      );
      if (notaRutaModal?.id === row.id) {
        setNotaRutaModal({
          ...notaRutaModal,
          despachado_ruta_en: res.datos.despachadoRutaEn,
        });
      }
    } finally {
      setMarcandoRutaId(null);
    }
  };

  // Modal Evidencia Fotografica Unificada (Ticket + Guia firmada + Fotos de mercaderia en tienda)
  const [guiaEvidencia, setGuiaEvidencia] = useState<GuiaDespachoItem | null>(null);
  const [archivoFotoDoc, setArchivoFotoDoc] = useState<File | null>(null);
  const [archivosMercaderia, setArchivosMercaderia] = useState<File[]>([]);
  const [fotosAEliminar, setFotosAEliminar] = useState<string[]>([]);
  const [subiendoEvidencia, setSubiendoEvidencia] = useState(false);
  const [errorEvidencia, setErrorEvidencia] = useState<string | null>(null);

  const abrirModalEvidencia = (item: GuiaDespachoItem) => {
    setErrorEvidencia(null);
    setArchivoFotoDoc(null);
    setArchivosMercaderia([]);
    setFotosAEliminar([]);
    setGuiaEvidencia(item);
  };

  const subirEvidenciaSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!guiaEvidencia) return;
    if (
      !archivoFotoDoc &&
      archivosMercaderia.length === 0 &&
      fotosAEliminar.length === 0
    ) {
      setErrorEvidencia(
        "Selecciona el documento (ticket/guia) o al menos una foto de la mercaderia entregada."
      );
      return;
    }

    setErrorEvidencia(null);
    setSubiendoEvidencia(true);
    try {
      type EvidenciaResp = {
        ok: boolean;
        datos?: {
          guiaId: string;
          urlFotoGuia: string | null;
          urlFotoTicket: string | null;
          fotosEntregaUrls?: string[];
          evidenciaSubidaEn: string;
        };
        error?: { mensajeUsuario?: string };
      };

      const enviarLote = async (fd: FormData) => {
        const resp = await fetch("/api/almacen/despachos/evidencia", {
          method: "POST",
          body: fd,
        });
        const json = (await resp.json()) as EvidenciaResp;
        if (!resp.ok || !json.ok || !json.datos) {
          throw new Error(
            json.error?.mensajeUsuario ?? "No se pudo subir la evidencia."
          );
        }
        return json.datos;
      };

      let actualizados: EvidenciaResp["datos"] | undefined;

      // Subida secuencial (1 foto por request) para no superar el limite de 4.5 MB de Vercel Serverless.
      if (archivoFotoDoc || fotosAEliminar.length > 0) {
        const fdBase = new FormData();
        fdBase.set("guiaId", guiaEvidencia.guia.id);
        if (archivoFotoDoc) {
          const webpDoc = await convertirArchivoAWebp(archivoFotoDoc, {
            maxAncho: 1600,
            maxAlto: 1800,
            calidad: 0.85,
          });
          fdBase.set("fotoGuia", webpDoc.file);
        }
        if (fotosAEliminar.length > 0) {
          fdBase.set("eliminarFotosMercaderia", JSON.stringify(fotosAEliminar));
        }
        actualizados = await enviarLote(fdBase);
      }

      for (const foto of archivosMercaderia) {
        const webpFoto = await convertirArchivoAWebp(foto, {
          maxAncho: 1600,
          maxAlto: 1800,
          calidad: 0.85,
        });
        const fdFoto = new FormData();
        fdFoto.set("guiaId", guiaEvidencia.guia.id);
        fdFoto.append("fotosMercaderia", webpFoto.file);
        actualizados = await enviarLote(fdFoto);
      }

      if (!actualizados) {
        setErrorEvidencia("No se pudo subir la evidencia.");
        return;
      }
      setGuiaEvidencia((prev) =>
        prev
          ? {
              ...prev,
              guia: {
                ...prev.guia,
                url_foto_guia: actualizados.urlFotoGuia,
                url_foto_ticket: actualizados.urlFotoTicket,
                fotos_entrega_urls: actualizados.fotosEntregaUrls ?? [],
                evidencia_subida_en: actualizados.evidenciaSubidaEn,
              },
            }
          : null
      );
      setArchivoFotoDoc(null);
      setArchivosMercaderia([]);
      setFotosAEliminar([]);
      setMensajeOk(
        `Evidencia fotografica WebP guardada para guia ${guiaEvidencia.guia.serie}-${guiaEvidencia.guia.correlativo}.`
      );
      await queryClient.invalidateQueries({ queryKey: ["despachos-flota"] });
    } catch (err) {
      setErrorEvidencia(
        err instanceof Error
          ? err.message
          : "Error al convertir o subir la evidencia fotografica."
      );
    } finally {
      setSubiendoEvidencia(false);
    }
  };

  const esInicial = almacenId === (contextoInicial.almacenActivo?.id ?? "");

  const {
    data,
    isLoading,
    isFetching,
    error,
    refetch,
  } = useQuery({
    queryKey: ["despachos-flota", almacenId || "all"],
    queryFn: async () => {
      const res = await listarDespachosYFlotaAction(almacenId || null);
      if (!res.ok) throw new Error(res.error.mensajeUsuario);
      return res.datos;
    },
    initialData: esInicial && !errorInicial ? dataInicial : undefined,
    staleTime: 20_000,
  });

  const guiasFiltradas = useMemo(() => {
    const lista = data?.guias ?? [];
    const term = q.trim().toUpperCase();
    return lista.filter((item) => {
      if (
        estadoFiltro !== "TODOS" &&
        item.guia.estado_despacho !== estadoFiltro
      ) {
        return false;
      }
      if (!term) return true;
      const doc = `${item.guia.serie}-${item.guia.correlativo}`.toUpperCase();
      return (
        doc.includes(term) ||
        (item.guia.receptor_nombre ?? "").toUpperCase().includes(term) ||
        item.guia.punto_llegada_direccion.toUpperCase().includes(term) ||
        (item.choferConductor ?? "").toUpperCase().includes(term) ||
        (item.choferPlaca ?? "").toUpperCase().includes(term) ||
        (item.agenciaRazonSocial ?? "").toUpperCase().includes(term) ||
        String(item.pedidoNumero ?? "").includes(term)
      );
    });
  }, [data, estadoFiltro, q]);

  const cambiarEstadoGuia = async (
    guiaId: string,
    nuevoEstado: EstadoDespachoGuia
  ) => {
    setErrorAccion(null);
    setMensajeOk(null);
    setActualizandoId(guiaId);
    try {
      const res = await actualizarEstadoDespachoGuiaAction(guiaId, nuevoEstado);
      if (!res.ok) {
        setErrorAccion(res.error.mensajeUsuario);
        return;
      }
      setMensajeOk(`Estado de guia actualizado a ${res.datos.estadoDespacho}.`);
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["despachos-flota"] }),
        queryClient.invalidateQueries({ queryKey: ["bandeja-ventas"] }),
      ]);
    } finally {
      setActualizandoId(null);
    }
  };

  const columnsGuias: ColumnDef<GuiaDespachoItem, unknown>[] = [
    {
      id: "documento",
      header: "Guia Remision",
      cell: ({ row }) => (
        <div className="space-y-0.5">
          <p className="font-tabular font-bold text-[var(--text-primary)]">
            {row.original.guia.serie}-
            {String(row.original.guia.correlativo).padStart(6, "0")}
          </p>
          <p className="text-xs text-[var(--text-secondary)]">
            {row.original.pedidoNumero
              ? `Pedido #${row.original.pedidoNumero}`
              : "Traslado Interno"}
            {row.original.guia.es_despacho_parcial
              ? ` | Fracc. ${row.original.guia.numero_fraccion}`
              : ""}
          </p>
        </div>
      ),
    },
    {
      id: "fechas",
      header: "Emision / Traslado",
      cell: ({ row }) => (
        <div className="space-y-0.5 text-xs font-tabular">
          <p className="font-medium text-[var(--text-primary)]">
            Emi: {row.original.guia.fecha_emision.slice(0, 10)}
          </p>
          <p className="text-[var(--text-secondary)]">
            Trasl: {row.original.guia.fecha_inicio_traslado.slice(0, 10)}
          </p>
        </div>
      ),
    },
    {
      id: "destino",
      header: "Destino / Receptor",
      cell: ({ row }) => (
        <div className="min-w-[200px] space-y-0.5 text-xs">
          <p className="font-semibold text-[var(--text-primary)]">
            {row.original.guia.punto_llegada_direccion}
          </p>
          <p className="text-[var(--text-secondary)]">
            Rec.: {row.original.guia.receptor_nombre ?? "Sin especificar"}
            {row.original.guia.receptor_dni
              ? ` (${row.original.guia.receptor_dni})`
              : ""}
          </p>
        </div>
      ),
    },
    {
      id: "flota",
      header: "Transporte / Modalidad / Evidencia",
      cell: ({ row }) => {
        const g = row.original.guia;
        const fotosEntrega = g.fotos_entrega_urls ?? [];
        const fotosCount =
          (g.url_foto_guia ? 1 : 0) +
          (g.url_foto_ticket ? 1 : 0) +
          fotosEntrega.length;
        return (
          <div className="space-y-1 text-xs">
            <Badge variant={g.modalidad_transporte === "01" ? "steel" : "neutral"}>
              {formatearModalidadTransporte(g.modalidad_transporte)}
            </Badge>
            <p className="font-medium text-[var(--text-primary)]">
              {row.original.choferConductor
                ? `${row.original.choferConductor} (${row.original.choferPlaca ?? "-"})`
                : row.original.agenciaRazonSocial ?? "Transporte por asignar"}
            </p>
            <p className="font-tabular text-[var(--text-secondary)]">
              {g.numero_bultos} bultos |{" "}
              {g.peso_bruto_total_kg.toFixed(2)} kg
            </p>
            {fotosCount > 0 ? (
              <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                {g.url_foto_guia ? (
                  <button
                    type="button"
                    onClick={() => abrirModalEvidencia(row.original)}
                    className="inline-flex items-center gap-1 rounded border border-[var(--status-success-border)] bg-[var(--status-success-bg)] px-1.5 py-0.5 text-[11px] font-semibold text-[var(--status-success-fg)] cursor-pointer"
                  >
                    <img
                      src={g.url_foto_guia}
                      alt={`Documento ${g.serie}-${g.correlativo}`}
                      className="h-5 w-5 rounded object-cover"
                    />
                    <span>Guia/Ticket OK</span>
                  </button>
                ) : null}
                {fotosEntrega.length > 0 ? (
                  <button
                    type="button"
                    onClick={() => abrirModalEvidencia(row.original)}
                    className="inline-flex items-center gap-1 rounded border border-[var(--status-success-border)] bg-[var(--status-success-bg)] px-1.5 py-0.5 text-[11px] font-semibold text-[var(--status-success-fg)] cursor-pointer"
                  >
                    <Camera className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>{fotosEntrega.length} foto(s) entrega</span>
                  </button>
                ) : null}
              </div>
            ) : (
              <span className="inline-block text-[11px] text-[var(--text-secondary)]">
                Sin evidencia fotografica
              </span>
            )}
          </div>
        );
      },
    },
    {
      id: "estado",
      header: "Estado",
      cell: ({ row }) => (
        <Badge
          variant={
            BADGE_ESTADO_DESPACHO[row.original.guia.estado_despacho] ?? "neutral"
          }
        >
          {row.original.guia.estado_despacho}
        </Badge>
      ),
    },
    {
      id: "acciones",
      header: "Despacho, Fotos y PDF",
      cell: ({ row }) => {
        const g = row.original.guia;
        const busy = actualizandoId === g.id;
        const tieneFotos = Boolean(
          g.url_foto_guia ||
            g.url_foto_ticket ||
            (g.fotos_entrega_urls?.length ?? 0) > 0
        );
        return (
          <div className="flex flex-wrap items-center gap-1.5">
            {puedeCambiarEstado && g.estado_despacho === "PENDIENTE" ? (
              <Button
                size="sm"
                variant="primary"
                loading={busy}
                onClick={() => cambiarEstadoGuia(g.id, "EN_RUTA")}
              >
                <Truck className="h-3.5 w-3.5" aria-hidden="true" />
                <span>En Ruta</span>
              </Button>
            ) : null}
            {puedeCambiarEstado && g.estado_despacho === "EN_RUTA" ? (
              <Button
                size="sm"
                variant="brand"
                loading={busy}
                onClick={() => cambiarEstadoGuia(g.id, "ENTREGADO")}
              >
                <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Entregado</span>
              </Button>
            ) : null}
            <Button
              type="button"
              size="sm"
              variant={tieneFotos ? "outline" : "secondary"}
              onClick={() => abrirModalEvidencia(row.original)}
            >
              {tieneFotos ? (
                <Eye className="h-3.5 w-3.5" aria-hidden="true" />
              ) : (
                <Camera className="h-3.5 w-3.5" aria-hidden="true" />
              )}
              <span>{tieneFotos ? "Ver / Subir Fotos" : "Subir Fotos"}</span>
            </Button>
            <a
              href={`/api/documentos/guia/${g.id}/pdf`}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex min-h-9 items-center gap-1 rounded-[var(--radius-control)] border border-[var(--border-control)] bg-[var(--bg-surface)] px-2.5 py-1.5 text-xs font-semibold text-[var(--text-primary)] hover:bg-[var(--bg-muted)]"
            >
              <FileText className="h-3.5 w-3.5" aria-hidden="true" />
              <span>A4</span>
            </a>
            <a
              href={`/api/documentos/guia/${g.id}/pdf?formato=ticket`}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex min-h-9 items-center gap-1 rounded-[var(--radius-control)] border border-[var(--border-control)] bg-[var(--bg-surface)] px-2.5 py-1.5 text-xs font-semibold text-[var(--text-primary)] hover:bg-[var(--bg-muted)]"
            >
              <Printer className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Ticket</span>
            </a>
          </div>
        );
      },
    },
  ];

  const columnsPedidos: ColumnDef<PedidoPendienteDespachoDTO, unknown>[] = [
    {
      accessorKey: "numero_pedido",
      header: "Pedido",
      cell: ({ row }) => (
        <span className="font-tabular font-bold text-[var(--text-primary)]">
          #{row.original.numero_pedido}
        </span>
      ),
    },
    {
      accessorKey: "cliente_razon_social",
      header: "Cliente / Destino",
      cell: ({ row }) => (
        <div className="space-y-0.5 text-xs">
          <p className="font-semibold text-[var(--text-primary)]">
            {row.original.cliente_razon_social ?? "-"}
          </p>
          <p className="text-[var(--text-secondary)]">
            {row.original.punto_entrega_direccion ?? "Recojo en tienda"}
          </p>
        </div>
      ),
    },
    {
      accessorKey: "peso_total_kg",
      header: "Peso Total",
      cell: ({ row }) => (
        <span className="font-tabular text-xs font-semibold">
          {row.original.peso_total_kg.toFixed(2)} kg
        </span>
      ),
    },
    {
      accessorKey: "estado",
      header: "Estado",
      cell: ({ row }) => <Badge variant="steel">{row.original.estado}</Badge>,
    },
    {
      id: "programacion_ruta",
      header: "Programacion / Nota",
      cell: ({ row }) => {
        const p = row.original;
        const vencidoOHoy =
          Boolean(p.fecha_despacho_programada) &&
          p.fecha_despacho_programada! <= hoyLima &&
          !p.despachado_ruta_en;
        return (
          <div className="flex flex-wrap items-center gap-1.5 text-xs">
            {p.fecha_despacho_programada ? (
              <Badge variant={vencidoOHoy ? "warning" : "steel"}>
                {vencidoOHoy ? "¡Ruta hoy! " : ""}
                {p.fecha_despacho_programada}
              </Badge>
            ) : (
              <span className="text-[var(--text-muted)]">Sin fecha</span>
            )}
            {(p.nota_ruta || p.fecha_despacho_programada) ? (
              <button
                type="button"
                onClick={() => setNotaRutaModal(p)}
                title={p.nota_ruta ?? "Ver programacion de ruta"}
                className="inline-flex min-h-8 items-center gap-1 rounded border border-[var(--border-control)] bg-[var(--bg-surface)] px-2 text-xs font-semibold text-[var(--text-primary)] hover:bg-[var(--bg-muted)]"
              >
                <FileText className="h-3.5 w-3.5 text-[var(--brand-crimson)]" aria-hidden="true" />
                <span>{p.nota_ruta ? "Nota" : "Detalle"}</span>
              </button>
            ) : null}
          </div>
        );
      },
    },
    {
      id: "accion_ruta",
      header: "Salida a Ruta",
      cell: ({ row }) => {
        const p = row.original;
        if (p.despachado_ruta_en) {
          const horaLima = new Intl.DateTimeFormat("es-PE", {
            timeZone: "America/Lima",
            day: "2-digit",
            month: "2-digit",
            hour: "2-digit",
            minute: "2-digit",
            hour12: false,
          }).format(new Date(p.despachado_ruta_en));
          return (
            <Badge variant="success">
              En ruta · {horaLima}
            </Badge>
          );
        }
        if (!puedeCambiarEstado) {
          return (
            <span className="text-xs text-[var(--text-muted)]">Pendiente</span>
          );
        }
        return (
          <Button
            type="button"
            variant="outline"
            size="sm"
            loading={marcandoRutaId === p.id}
            disabled={Boolean(marcandoRutaId)}
            onClick={() => marcarEnRuta(p)}
          >
            <Truck className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Marcar ruta</span>
          </Button>
        );
      },
    },
  ];

  const columnsChoferes: ColumnDef<ChoferFlotaDTO, unknown>[] = [
    {
      accessorKey: "nombres_conductor",
      header: "Conductor",
      cell: ({ row }) => (
        <div>
          <p className="font-semibold text-[var(--text-primary)]">
            {row.original.nombres_conductor}
          </p>
          <p className="font-tabular text-xs text-[var(--text-secondary)]">
            DNI: {row.original.dni_conductor} | Lic.:{" "}
            {row.original.licencia_conducir}
          </p>
        </div>
      ),
    },
    {
      accessorKey: "placa_tracto",
      header: "Unidad / Placas",
      cell: ({ row }) => (
        <div className="font-tabular text-xs">
          <p className="font-bold text-[var(--text-primary)]">
            {row.original.placa_tracto}
            {row.original.placa_carreta ? ` / ${row.original.placa_carreta}` : ""}
          </p>
          <p className="text-[var(--text-secondary)]">
            {row.original.marca_vehiculo ?? "-"}
          </p>
        </div>
      ),
    },
    {
      accessorKey: "carga_util_kg",
      header: "Carga Util",
      cell: ({ row }) => (
        <span className="font-tabular text-xs">
          {row.original.carga_util_kg !== null
            ? `${row.original.carga_util_kg} kg`
            : "-"}
        </span>
      ),
    },
  ];

  const columnsAgencias: ColumnDef<AgenciaFlotaDTO, unknown>[] = [
    {
      accessorKey: "razon_social",
      header: "Agencia de Transporte",
      cell: ({ row }) => (
        <div>
          <p className="font-semibold text-[var(--text-primary)]">
            {row.original.razon_social}
          </p>
          <p className="font-tabular text-xs text-[var(--text-secondary)]">
            RUC: {row.original.ruc}
          </p>
        </div>
      ),
    },
    {
      accessorKey: "direccion_agencia",
      header: "Direccion / Telefono",
      cell: ({ row }) => (
        <div className="text-xs">
          <p>{row.original.direccion_agencia}</p>
          {row.original.telefono ? (
            <p className="font-tabular text-[var(--text-secondary)]">
              Tel: {row.original.telefono}
            </p>
          ) : null}
        </div>
      ),
    },
    {
      accessorKey: "registro_mtc",
      header: "Registro MTC",
      cell: ({ row }) => (
        <span className="font-tabular text-xs">
          {row.original.registro_mtc ?? "-"}
        </span>
      ),
    },
  ];

  const errorActual = error
    ? {
        title: "No se pudo cargar despachos",
        message: error.message,
        onRetry: () => refetch(),
      }
    : errorInicial && esInicial
      ? {
          title: "Error inicial en despachos",
          message: errorInicial,
          onRetry: () => refetch(),
        }
      : null;

  return (
    <div className="space-y-5">

      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wider text-[var(--brand-crimson)]">
            Almacen y Logistica
          </p>
          <h1 className="text-xl font-bold tracking-tight text-[var(--text-primary)] sm:text-2xl">
            Despachos, Guias de Remision y Flota
          </h1>
          <p className="text-sm text-[var(--text-secondary)]">
            Seguimiento de entregas, cambio de estado operativo e impresion de guias A4 y Ticket.
          </p>
        </div>

        <Button
          type="button"
          variant="outline"
          loading={isFetching}
          onClick={() => refetch()}
        >
          <RotateCcw className="h-4 w-4" aria-hidden="true" />
          <span>Actualizar Bandeja</span>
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

      {errorAccion ? (
        <div
          role="alert"
          className="rounded-[var(--radius-control)] border border-[var(--status-danger-border)] bg-[var(--status-danger-bg)] px-4 py-3 text-sm font-medium text-[var(--status-danger-fg)]"
        >
          {errorAccion}
        </div>
      ) : null}

      <Card>
        <CardContent className="grid grid-cols-1 gap-3 pt-4 sm:grid-cols-3">
          <div className="space-y-1">
            <label
              htmlFor="desp-almacen"
              className="text-xs font-semibold text-[var(--text-secondary)]"
            >
              Sede Origen
            </label>
            <Select
              id="desp-almacen"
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
              htmlFor="desp-estado"
              className="text-xs font-semibold text-[var(--text-secondary)]"
            >
              Estado de Despacho
            </label>
            <Select
              id="desp-estado"
              value={estadoFiltro}
              onChange={(e) => setEstadoFiltro(e.target.value)}
            >
              <option value="TODOS">Todos</option>
              <option value="PENDIENTE">Pendiente</option>
              <option value="EN_RUTA">En Ruta</option>
              <option value="ENTREGADO">Entregado</option>
              <option value="ANULADO">Anulado</option>
            </Select>
          </div>

          <div className="space-y-1">
            <label
              htmlFor="desp-q"
              className="text-xs font-semibold text-[var(--text-secondary)]"
            >
              Buscar Guia / Chofer / Destino
            </label>
            <div className="relative">
              <Search
                className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--text-secondary)]"
                aria-hidden="true"
              />
              <Input
                id="desp-q"
                value={q}
                onChange={(e) => setQ(e.target.value)}
                placeholder="Serie, receptor, placa, agencia..."
                className="pl-9"
              />
            </div>
          </div>
        </CardContent>
      </Card>

      <Tabs value={tabActivo} onValueChange={setTabActivo}>
        <TabsList ariaLabel="Secciones de despachos">
          <TabsTrigger value="guias">
            Guias de Remision ({guiasFiltradas.length})
          </TabsTrigger>
          <TabsTrigger value="pendientes">
            Pedidos por Despachar ({data?.pedidosPendientesDespacho.length ?? 0})
          </TabsTrigger>
          <TabsTrigger value="flota">
            Flota y Agencias ({(data?.choferes.length ?? 0) + (data?.agencias.length ?? 0)})
          </TabsTrigger>
        </TabsList>

        <TabsContent value="guias">
          <ResponsiveDataGrid
            data={guiasFiltradas}
            columns={columnsGuias}
            getRowId={(row) => row.guia.id}
            isLoading={isLoading}
            loadingLabel="Cargando guias de remision..."
            error={errorActual}
            empty={{
              title: "No hay guias de remision para mostrar",
              description:
                "Emita una guia desde la facturacion de pedidos o ajuste los filtros activos.",
            }}
            caption="Bandeja de guias de remision"
            renderMobileCard={(row) => {
              const g = row.guia;
              const busy = actualizandoId === g.id;
              return (
                <div className="space-y-3">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <p className="font-tabular text-sm font-bold text-[var(--text-primary)]">
                        {g.serie}-{String(g.correlativo).padStart(6, "0")}
                      </p>
                      <p className="text-xs text-[var(--text-secondary)]">
                        {row.pedidoNumero
                          ? `Pedido #${row.pedidoNumero}`
                          : "Traslado"}
                        {" | "}
                        {g.fecha_emision.slice(0, 10)}
                      </p>
                    </div>
                    <Badge
                      variant={
                        BADGE_ESTADO_DESPACHO[g.estado_despacho] ?? "neutral"
                      }
                    >
                      {g.estado_despacho}
                    </Badge>
                  </div>

                  <div className="space-y-1 text-xs">
                    <Badge variant={g.modalidad_transporte === "01" ? "steel" : "neutral"}>
                      {formatearModalidadTransporte(g.modalidad_transporte)}
                    </Badge>
                    <p className="font-semibold text-[var(--text-primary)]">
                      {g.punto_llegada_direccion}
                    </p>
                    <p className="text-[var(--text-secondary)]">
                      {row.choferConductor
                        ? `${row.choferConductor} (${row.choferPlaca ?? "-"})`
                        : row.agenciaRazonSocial ?? "Transporte por asignar"}
                      {" | "}
                      {g.numero_bultos} bultos ({g.peso_bruto_total_kg.toFixed(1)} kg)
                    </p>
                    {(g.url_foto_guia || g.url_foto_ticket) ? (
                      <div className="flex items-center gap-2 pt-1">
                        {g.url_foto_guia ? (
                          <img
                            src={g.url_foto_guia}
                            alt={`Guia ${g.serie}-${g.correlativo}`}
                            className="h-10 w-10 rounded border border-[var(--border-subtle)] object-cover"
                          />
                        ) : null}
                        {g.url_foto_ticket ? (
                          <img
                            src={g.url_foto_ticket}
                            alt={`Ticket ${g.serie}-${g.correlativo}`}
                            className="h-10 w-10 rounded border border-[var(--border-subtle)] object-cover"
                          />
                        ) : null}
                      </div>
                    ) : null}
                  </div>

                  <div className="flex flex-wrap gap-2">
                    {puedeCambiarEstado && g.estado_despacho === "PENDIENTE" ? (
                      <Button
                        size="sm"
                        variant="primary"
                        loading={busy}
                        onClick={() => cambiarEstadoGuia(g.id, "EN_RUTA")}
                      >
                        En Ruta
                      </Button>
                    ) : null}
                    {puedeCambiarEstado && g.estado_despacho === "EN_RUTA" ? (
                      <Button
                        size="sm"
                        variant="brand"
                        loading={busy}
                        onClick={() => cambiarEstadoGuia(g.id, "ENTREGADO")}
                      >
                        Entregado
                      </Button>
                    ) : null}
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      className="min-h-11"
                      onClick={() => abrirModalEvidencia(row)}
                    >
                      <Camera className="h-4 w-4" aria-hidden="true" />
                      <span>
                        {g.url_foto_guia || g.url_foto_ticket ? "Ver / Subir Fotos" : "Subir Fotos"}
                      </span>
                    </Button>
                    <a
                      href={`/api/documentos/guia/${g.id}/pdf`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex min-h-11 items-center gap-1.5 rounded-[var(--radius-control)] border border-[var(--border-control)] px-3 text-xs font-semibold"
                    >
                      <FileText className="h-4 w-4" aria-hidden="true" />
                      <span>PDF A4</span>
                    </a>
                    <a
                      href={`/api/documentos/guia/${g.id}/pdf?formato=ticket`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex min-h-11 items-center gap-1.5 rounded-[var(--radius-control)] border border-[var(--border-control)] px-3 text-xs font-semibold"
                    >
                      <Printer className="h-4 w-4" aria-hidden="true" />
                      <span>Ticket</span>
                    </a>
                  </div>
                </div>
              );
            }}
          />
        </TabsContent>

        <TabsContent value="pendientes" className="space-y-3">
          {(() => {
            const vencidos = (data?.pedidosPendientesDespacho ?? []).filter(
              (p) =>
                Boolean(p.fecha_despacho_programada) &&
                p.fecha_despacho_programada! <= hoyLima &&
                !p.despachado_ruta_en
            );
            if (vencidos.length === 0) return null;
            return (
              <div
                role="alert"
                className="flex items-start gap-2.5 rounded-lg border border-amber-500/40 bg-amber-50 p-3 text-xs text-amber-950"
              >
                <AlertTriangle
                  className="mt-0.5 h-4 w-4 shrink-0 text-amber-600"
                  aria-hidden="true"
                />
                <div>
                  <p className="font-semibold">
                    Tienes {vencidos.length} pedido(s) programado(s) para salir a
                    ruta hoy o con fecha vencida.
                  </p>
                  <p className="mt-0.5 text-amber-900/80">
                    Revisa el icono de Nota en cada pedido y marca su salida a
                    ruta cuando salga de almacen.
                  </p>
                </div>
              </div>
            );
          })()}
          <ResponsiveDataGrid
            data={data?.pedidosPendientesDespacho ?? []}
            columns={columnsPedidos}
            getRowId={(row) => row.id}
            isLoading={isLoading}
            error={errorActual}
            empty={{
              title: "Sin pedidos pendientes de despacho",
              description:
                "Todos los pedidos aprobados o facturados de esta sede han sido atendidos.",
            }}
            renderMobileCard={(row) => {
              const vencidoOHoy =
                Boolean(row.fecha_despacho_programada) &&
                row.fecha_despacho_programada! <= hoyLima &&
                !row.despachado_ruta_en;
              return (
                <div className="space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-tabular font-bold">
                      Pedido #{row.numero_pedido}
                    </span>
                    <div className="flex items-center gap-1.5">
                      {vencidoOHoy ? (
                        <Badge variant="warning">¡Ruta hoy!</Badge>
                      ) : null}
                      <Badge variant="steel">{row.estado}</Badge>
                    </div>
                  </div>
                  <p className="text-sm font-semibold">
                    {row.cliente_razon_social ?? "-"}
                  </p>
                  <p className="text-xs text-[var(--text-secondary)]">
                    {row.punto_entrega_direccion ?? "Recojo en tienda"} |{" "}
                    {row.peso_total_kg.toFixed(2)} kg
                  </p>
                  {row.nota_ruta ? (
                    <p className="rounded bg-[var(--bg-muted)] px-2 py-1 text-xs text-[var(--text-primary)]">
                      Nota: {row.nota_ruta}
                    </p>
                  ) : null}
                  <div className="flex flex-wrap items-center gap-2 pt-1">
                    {(row.nota_ruta || row.fecha_despacho_programada) ? (
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() => setNotaRutaModal(row)}
                      >
                        <FileText className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Ver Nota</span>
                      </Button>
                    ) : null}
                    {row.despachado_ruta_en ? (
                      <Badge variant="success">En ruta</Badge>
                    ) : puedeCambiarEstado ? (
                      <Button
                        type="button"
                        variant="primary"
                        size="sm"
                        loading={marcandoRutaId === row.id}
                        disabled={Boolean(marcandoRutaId)}
                        onClick={() => marcarEnRuta(row)}
                      >
                        <Truck className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Marcar salida a ruta</span>
                      </Button>
                    ) : null}
                  </div>
                </div>
              );
            }}
          />
        </TabsContent>

        <TabsContent value="flota" className="space-y-5">
          <Card>
            <CardHeader>
              <CardTitle className="text-base">
                Choferes y Unidades Propias
              </CardTitle>
              <CardDescription>
                Conductores y tractos habilitados para transporte privado.
              </CardDescription>
            </CardHeader>
            <CardContent>
              <ResponsiveDataGrid
                data={data?.choferes ?? []}
                columns={columnsChoferes}
                getRowId={(row) => row.id}
                isLoading={isLoading}
                empty={{
                  title: "Sin choferes registrados",
                  description: "No hay conductores activos en la flota.",
                }}
                renderMobileCard={(row) => (
                  <div className="space-y-1 text-xs">
                    <p className="text-sm font-semibold">
                      {row.nombres_conductor}
                    </p>
                    <p className="font-tabular text-[var(--text-secondary)]">
                      Placa: {row.placa_tracto} | DNI: {row.dni_conductor} |
                      Lic: {row.licencia_conducir}
                    </p>
                  </div>
                )}
              />
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="text-base">
                Agencias de Transporte Publico
              </CardTitle>
              <CardDescription>
                Empresas autorizadas para envios a provincia o terceros.
              </CardDescription>
            </CardHeader>
            <CardContent>
              <ResponsiveDataGrid
                data={data?.agencias ?? []}
                columns={columnsAgencias}
                getRowId={(row) => row.id}
                isLoading={isLoading}
                empty={{
                  title: "Sin agencias registradas",
                  description: "No hay agencias de transporte activas.",
                }}
                renderMobileCard={(row) => (
                  <div className="space-y-1 text-xs">
                    <p className="text-sm font-semibold">{row.razon_social}</p>
                    <p className="font-tabular text-[var(--text-secondary)]">
                      RUC: {row.ruc}
                    </p>
                    <p className="text-[var(--text-secondary)]">
                      {row.direccion_agencia}
                    </p>
                  </div>
                )}
              />
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>

      <Dialog
        open={Boolean(guiaEvidencia)}
        onClose={() => setGuiaEvidencia(null)}
        title={
          guiaEvidencia
            ? `Evidencia Fotografica - ${guiaEvidencia.guia.serie}-${guiaEvidencia.guia.correlativo}`
            : "Evidencia Fotografica"
        }
        description="Sube o visualiza la foto de la guia firmada/sellada por el cliente y la foto del ticket de entrega."
        className="md:max-w-2xl"
        footer={
          <>
            <Button
              type="button"
              variant="outline"
              onClick={() => setGuiaEvidencia(null)}
            >
              Cerrar
            </Button>
            {puedeCambiarEstado ? (
              <Button
                type="submit"
                form="form-evidencia-guia"
                variant="brand"
                loading={subiendoEvidencia}
              >
                <Upload className="h-4 w-4" aria-hidden="true" />
                <span>Guardar Fotos</span>
              </Button>
            ) : null}
          </>
        }
      >
        {guiaEvidencia ? (
          <form
            id="form-evidencia-guia"
            onSubmit={subirEvidenciaSubmit}
            className="space-y-4"
          >
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-[var(--radius-control)] border border-[var(--border-subtle)] bg-[var(--bg-muted)] px-3 py-2 text-xs">
              <span className="font-semibold text-[var(--text-primary)]">
                Modalidad: {formatearModalidadTransporte(guiaEvidencia.guia.modalidad_transporte)}
              </span>
              <span className="text-[var(--text-secondary)]">
                Receptor: {guiaEvidencia.guia.receptor_nombre ?? "-"}
              </span>
            </div>

            {errorEvidencia ? (
              <div
                role="alert"
                className="rounded-[var(--radius-control)] border border-[var(--status-danger-border)] bg-[var(--status-danger-bg)] px-3 py-2 text-xs font-medium text-[var(--status-danger-fg)]"
              >
                {errorEvidencia}
              </div>
            ) : null}

            <div className="space-y-4">
              <div className="space-y-2 rounded-[var(--radius-card)] border border-[var(--border-subtle)] p-3">
                <p className="text-xs font-semibold text-[var(--text-primary)]">
                  1. Ticket + Guia Firmada y Sellada (Flujo Unificado)
                </p>
                {guiaEvidencia.guia.url_foto_guia ? (
                  <a
                    href={guiaEvidencia.guia.url_foto_guia}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="block overflow-hidden rounded-[var(--radius-control)] border border-[var(--border-subtle)]"
                  >
                    <img
                      src={guiaEvidencia.guia.url_foto_guia}
                      alt="Documento unificado ticket y guia firmada"
                      className="h-44 w-full object-contain bg-[var(--bg-muted)]"
                    />
                  </a>
                ) : (
                  <div className="flex h-36 items-center justify-center rounded-[var(--radius-control)] border border-dashed border-[var(--border-subtle)] bg-[var(--bg-muted)] text-xs text-[var(--text-secondary)]">
                    Aun sin foto de ticket / guia firmada
                  </div>
                )}
                {guiaEvidencia.guia.url_foto_ticket ? (
                  <p className="text-[11px] text-[var(--text-secondary)]">
                    Ticket previo registrado:{" "}
                    <a
                      href={guiaEvidencia.guia.url_foto_ticket}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="font-semibold text-[var(--brand-steel)] underline"
                    >
                      Ver ticket anterior
                    </a>
                  </p>
                ) : null}
                {puedeCambiarEstado ? (
                  <div className="space-y-1">
                    <label
                      htmlFor="input-foto-guia"
                      className="text-xs font-medium text-[var(--text-secondary)]"
                    >
                      {guiaEvidencia.guia.url_foto_guia
                        ? "Reemplazar foto de ticket y guia firmada (PNG/JPG -> WebP)"
                        : "Subir foto de ticket + guia firmada/sellada (PNG/JPG -> WebP)"}
                    </label>
                    <Input
                      id="input-foto-guia"
                      type="file"
                      accept={ACCEPT_IMAGENES_ESTANDAR}
                      onChange={(e) =>
                        setArchivoFotoDoc(e.target.files?.[0] ?? null)
                      }
                    />
                  </div>
                ) : null}
              </div>

              <div className="space-y-2 rounded-[var(--radius-card)] border border-[var(--border-subtle)] p-3">
                <p className="text-xs font-semibold text-[var(--text-primary)]">
                  2. Fotos de Mercaderia Entregada en Tienda
                </p>
                {(guiaEvidencia.guia.fotos_entrega_urls ?? []).filter(
                  (u) => !fotosAEliminar.includes(u)
                ).length > 0 ? (
                  <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                    {(guiaEvidencia.guia.fotos_entrega_urls ?? [])
                      .filter((u) => !fotosAEliminar.includes(u))
                      .map((url, idx) => (
                        <div
                          key={url}
                          className="group relative overflow-hidden rounded-[var(--radius-control)] border border-[var(--border-subtle)] bg-[var(--bg-muted)]"
                        >
                          <a href={url} target="_blank" rel="noopener noreferrer">
                            <img
                              src={url}
                              alt={`Mercaderia entregada ${idx + 1}`}
                              className="h-28 w-full object-cover"
                            />
                          </a>
                          {puedeCambiarEstado ? (
                            <button
                              type="button"
                              onClick={() =>
                                setFotosAEliminar((prev) => [...prev, url])
                              }
                              aria-label={`Quitar foto ${idx + 1}`}
                              className="absolute right-1 top-1 rounded bg-black/70 p-1 text-white hover:bg-[var(--brand-crimson)] cursor-pointer"
                            >
                              <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                            </button>
                          ) : null}
                        </div>
                      ))}
                  </div>
                ) : (
                  <div className="flex h-28 items-center justify-center rounded-[var(--radius-control)] border border-dashed border-[var(--border-subtle)] bg-[var(--bg-muted)] text-xs text-[var(--text-secondary)]">
                    Sin fotos de mercaderia entregada en tienda
                  </div>
                )}

                {puedeCambiarEstado ? (
                  <div className="space-y-1">
                    <label
                      htmlFor="input-fotos-mercaderia"
                      className="text-xs font-medium text-[var(--text-secondary)]"
                    >
                      Adjuntar una o varias fotos de la entrega (PNG/JPG -&gt; WebP)
                    </label>
                    <Input
                      id="input-fotos-mercaderia"
                      type="file"
                      multiple
                      accept={ACCEPT_IMAGENES_ESTANDAR}
                      onChange={(e) =>
                        setArchivosMercaderia(Array.from(e.target.files ?? []))
                      }
                    />
                    {archivosMercaderia.length > 0 ? (
                      <p className="text-[11px] font-medium text-[var(--brand-steel)]">
                        {archivosMercaderia.length} foto(s) lista(s) para convertir a WebP y subir.
                      </p>
                    ) : null}
                  </div>
                ) : null}
              </div>
            </div>
          </form>
        ) : null}
      </Dialog>

      <Dialog
        open={Boolean(notaRutaModal)}
        onClose={() => setNotaRutaModal(null)}
        title={
          notaRutaModal
            ? `Programacion de Ruta · Pedido #${notaRutaModal.numero_pedido}`
            : "Programacion de Ruta"
        }
        description={notaRutaModal?.cliente_razon_social ?? undefined}
        footer={
          notaRutaModal &&
          !notaRutaModal.despachado_ruta_en &&
          puedeCambiarEstado ? (
            <Button
              type="button"
              variant="brand"
              loading={marcandoRutaId === notaRutaModal.id}
              onClick={() => marcarEnRuta(notaRutaModal)}
            >
              <Truck className="h-4 w-4" aria-hidden="true" />
              <span>Marcar Salida a Ruta</span>
            </Button>
          ) : (
            <Button
              type="button"
              variant="outline"
              onClick={() => setNotaRutaModal(null)}
            >
              Cerrar
            </Button>
          )
        }
      >
        {notaRutaModal ? (
          <div className="space-y-3 text-sm">
            <div className="grid grid-cols-2 gap-2 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-muted)] p-3 text-xs">
              <div>
                <p className="text-[var(--text-secondary)]">Fecha programada</p>
                <p className="font-semibold text-[var(--text-primary)]">
                  {notaRutaModal.fecha_despacho_programada ?? "No definida"}
                </p>
              </div>
              <div>
                <p className="text-[var(--text-secondary)]">Salida a ruta</p>
                <p className="font-semibold text-[var(--text-primary)]">
                  {notaRutaModal.despachado_ruta_en
                    ? new Intl.DateTimeFormat("es-PE", {
                        timeZone: "America/Lima",
                        day: "2-digit",
                        month: "2-digit",
                        year: "numeric",
                        hour: "2-digit",
                        minute: "2-digit",
                        hour12: false,
                      }).format(new Date(notaRutaModal.despachado_ruta_en))
                    : "Pendiente de salida"}
                </p>
              </div>
            </div>
            <div className="space-y-1">
              <p className="text-xs font-semibold text-[var(--text-secondary)]">
                Nota de Ventas / Motivo de ruta
              </p>
              <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-3 text-xs text-[var(--text-primary)] whitespace-pre-wrap">
                {notaRutaModal.nota_ruta ?? "Sin observaciones registradas."}
              </div>
            </div>
          </div>
        ) : null}
      </Dialog>
    </div>
  );
}
