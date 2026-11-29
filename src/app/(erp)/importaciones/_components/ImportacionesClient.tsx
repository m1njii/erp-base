"use client";

import { useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import type { ColumnDef } from "@tanstack/react-table";
import {
  CheckCircle2,
  ExternalLink,
  Eye,
  Pencil,
  Plus,
  RotateCcw,
  Search,
  Ship,
} from "lucide-react";
import {
  guardarImportacionAction,
  listarImportacionesViajandoAction,
} from "@/features/almacen-zonas/actions";
import type { ContextoOperativoDTO } from "@/server/security/redact";
import { ResponsiveDataGrid } from "@/components/data-display/ResponsiveDataGrid";
import { Badge, type BadgeVariant } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Dialog } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";

export interface ImportacionRow {
  importacion: {
    id: string;
    empresa_id: string;
    codigo_carpeta: string;
    almacen_destino_id: string;
    fecha_embarque: string | null;
    fecha_arribo_estimada: string;
    estado: string;
    certificado_homologacion_nro: string | null;
    certificado_tecnico_nro: string | null;
    url_pdf_homologacion: string | null;
    marca?: string | null;
    pais_origen?: string | null;
    codigo_importacion?: string | null;
    numero_contenedor?: string | null;
    codigo_folder_sunat?: string | null;
    color_contenedor?: string | null;
    items_viajando: Array<Record<string, unknown>>;
    proveedor_exterior?: string;
    numero_invoice_ci?: string | null;
    costos_importacion_privado?: Record<string, unknown>;
  };
  almacenDestinoNombre: string | null;
}

const BADGE_ESTADO_IMP: Record<string, BadgeVariant> = {
  PROFORMA: "neutral",
  VIAJANDO: "steel",
  EN_ADUANA: "warning",
  INGRESADO_ALMACEN: "success",
  CANCELADO: "danger",
};

const ORIGENES_CODIGO: Array<{ label: string; cod: string }> = [
  { label: "CHINA", cod: "CN" },
  { label: "ALEMANIA", cod: "DE" },
  { label: "BRASIL", cod: "BR" },
  { label: "JAPON", cod: "JP" },
  { label: "MEXICO", cod: "MX" },
  { label: "USA", cod: "US" },
  { label: "TAIWAN", cod: "TW" },
];

const COLORES_CONTENEDOR: Array<{ label: string; hex: string }> = [
  { label: "AZUL MARINO", hex: "#1e3a8a" },
  { label: "ROJO OXIDO", hex: "#991b1b" },
  { label: "VERDE BOTELLA", hex: "#166534" },
  { label: "GRIS ACERO", hex: "#475569" },
  { label: "NARANJA", hex: "#c2410c" },
  { label: "AMARILLO", hex: "#ca8a04" },
];

function hexPorColorContenedor(color?: string | null): string {
  const norm = (color ?? "").trim().toUpperCase();
  const found = COLORES_CONTENEDOR.find((c) => c.label === norm);
  if (found) return found.hex;
  if (norm.includes("AZUL")) return "#1e3a8a";
  if (norm.includes("ROJO")) return "#991b1b";
  if (norm.includes("VERDE")) return "#166534";
  if (norm.includes("NARANJA")) return "#c2410c";
  if (norm.includes("AMARILLO")) return "#ca8a04";
  return "#475569";
}

function sugerirCodigoImportacion(marca: string, origen: string): string {
  const mClean = marca
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, "")
    .slice(0, 3);
  const oNorm = origen.trim().toUpperCase();
  const oFound = ORIGENES_CODIGO.find((o) => oNorm.includes(o.label));
  const oClean =
    oFound?.cod ??
    (oNorm.replace(/[^A-Z]/g, "").slice(0, 2) || "GL");
  const anio = new Date().getFullYear();
  return `${mClean || "IMP"}-${oClean}-${anio}`;
}

export function ImportacionesClient({
  contextoInicial,
  importacionesIniciales,
  errorInicial,
}: {
  contextoInicial: ContextoOperativoDTO;
  importacionesIniciales: ImportacionRow[];
  errorInicial: string | null;
}) {
  const queryClient = useQueryClient();
  const rol = contextoInicial.perfil.rol;
  const esAdmin = rol === "ADMIN";
  const puedeGestionar = rol === "ADMIN" || rol === "ALMACENERO";
  const [estadoFiltro, setEstadoFiltro] = useState("TODOS");
  const [q, setQ] = useState("");
  const [detalleImp, setDetalleImp] = useState<ImportacionRow | null>(null);
  const [mensajeOk, setMensajeOk] = useState<string | null>(null);

  // Modal Crear / Editar Importacion por Contenedor
  const [modalFormAbierto, setModalFormAbierto] = useState(false);
  const [impEditId, setImpEditId] = useState<string | null>(null);
  const [codigoCarpeta, setCodigoCarpeta] = useState("");
  const [almacenDestinoId, setAlmacenDestinoId] = useState(
    contextoInicial.almacenActivo?.id ??
      contextoInicial.almacenesAutorizados[0]?.id ??
      ""
  );
  const [estadoForm, setEstadoForm] = useState("VIAJANDO");
  const [fechaEmbarque, setFechaEmbarque] = useState("");
  const [fechaArriboEstimada, setFechaArriboEstimada] = useState("");
  const [marca, setMarca] = useState("BOSCH");
  const [paisOrigen, setPaisOrigen] = useState("CHINA");
  const [codigoImportacion, setCodigoImportacion] = useState(() =>
    sugerirCodigoImportacion("BOSCH", "CHINA")
  );
  const [codigoManual, setCodigoManual] = useState(false);
  const [numeroContenedor, setNumeroContenedor] = useState("");
  const [codigoFolderSunat, setCodigoFolderSunat] = useState("");
  const [colorContenedor, setColorContenedor] = useState("AZUL MARINO");
  const [proveedorExterior, setProveedorExterior] = useState("");
  const [numeroInvoiceCi, setNumeroInvoiceCi] = useState("");
  const [certHomologacion, setCertHomologacion] = useState("");
  const [certTecnico, setCertTecnico] = useState("");
  const [guardandoForm, setGuardandoForm] = useState(false);
  const [errorForm, setErrorForm] = useState<string | null>(null);

  const abrirModalNuevaImp = () => {
    setErrorForm(null);
    setImpEditId(null);
    setCodigoCarpeta(`IMP-${new Date().getFullYear()}-${String(Math.floor(100 + Math.random() * 899))}`);
    setAlmacenDestinoId(
      contextoInicial.almacenActivo?.id ??
        contextoInicial.almacenesAutorizados[0]?.id ??
        ""
    );
    setEstadoForm("VIAJANDO");
    setFechaEmbarque(new Date().toISOString().slice(0, 10));
    setFechaArriboEstimada(
      new Date(Date.now() + 25 * 86400_000).toISOString().slice(0, 10)
    );
    setMarca("BOSCH");
    setPaisOrigen("CHINA");
    setCodigoManual(false);
    setCodigoImportacion(sugerirCodigoImportacion("BOSCH", "CHINA"));
    setNumeroContenedor("");
    setCodigoFolderSunat("");
    setColorContenedor("AZUL MARINO");
    setProveedorExterior("");
    setNumeroInvoiceCi("");
    setCertHomologacion("");
    setCertTecnico("");
    setModalFormAbierto(true);
  };

  const abrirModalEditarImp = (row: ImportacionRow) => {
    const imp = row.importacion;
    setErrorForm(null);
    setImpEditId(imp.id);
    setCodigoCarpeta(imp.codigo_carpeta);
    setAlmacenDestinoId(imp.almacen_destino_id);
    setEstadoForm(imp.estado);
    setFechaEmbarque(imp.fecha_embarque ? imp.fecha_embarque.slice(0, 10) : "");
    setFechaArriboEstimada(imp.fecha_arribo_estimada.slice(0, 10));
    setMarca(imp.marca ?? "");
    setPaisOrigen(imp.pais_origen ?? "CHINA");
    setCodigoManual(Boolean(imp.codigo_importacion));
    setCodigoImportacion(
      imp.codigo_importacion ??
        sugerirCodigoImportacion(imp.marca ?? "", imp.pais_origen ?? "CHINA")
    );
    setNumeroContenedor(imp.numero_contenedor ?? "");
    setCodigoFolderSunat(imp.codigo_folder_sunat ?? "");
    setColorContenedor(imp.color_contenedor ?? "AZUL MARINO");
    setProveedorExterior(imp.proveedor_exterior ?? "");
    setNumeroInvoiceCi(imp.numero_invoice_ci ?? "");
    setCertHomologacion(imp.certificado_homologacion_nro ?? "");
    setCertTecnico(imp.certificado_tecnico_nro ?? "");
    setModalFormAbierto(true);
  };

  const guardarImportacionSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorForm(null);
    setGuardandoForm(true);
    try {
      const res = await guardarImportacionAction({
        importacionId: impEditId,
        empresaId: contextoInicial.empresa.id,
        codigoCarpeta: codigoCarpeta.trim().toUpperCase(),
        almacenDestinoId,
        estado: estadoForm as
          | "PROFORMA"
          | "VIAJANDO"
          | "EN_ADUANA"
          | "INGRESADO_ALMACEN"
          | "CANCELADO",
        fechaEmbarque: fechaEmbarque || null,
        fechaArriboEstimada,
        marca: marca.trim(),
        paisOrigen: paisOrigen.trim() || null,
        codigoImportacion: codigoImportacion.trim(),
        numeroContenedor: numeroContenedor.trim(),
        codigoFolderSunat: codigoFolderSunat.trim(),
        colorContenedor: colorContenedor.trim(),
        proveedorExterior: esAdmin ? proveedorExterior.trim() || null : null,
        numeroInvoiceCi: esAdmin ? numeroInvoiceCi.trim() || null : null,
        certificadoHomologacionNro: certHomologacion.trim() || null,
        certificadoTecnicoNro: certTecnico.trim() || null,
      });

      if (!res.ok) {
        setErrorForm(res.error.mensajeUsuario);
        return;
      }

      setMensajeOk(
        impEditId
          ? `Carpeta ${codigoCarpeta.trim().toUpperCase()} actualizada.`
          : `Importacion ${codigoCarpeta.trim().toUpperCase()} registrada.`
      );
      setModalFormAbierto(false);
      await queryClient.invalidateQueries({
        queryKey: ["importaciones-viajando"],
      });
    } finally {
      setGuardandoForm(false);
    }
  };

  const {
    data: importaciones = [],
    isLoading,
    isFetching,
    error,
    refetch,
  } = useQuery({
    queryKey: ["importaciones-viajando"],
    queryFn: async () => {
      const res = await listarImportacionesViajandoAction();
      if (!res.ok) throw new Error(res.error.mensajeUsuario);
      return res.datos as ImportacionRow[];
    },
    initialData: !errorInicial ? importacionesIniciales : undefined,
    staleTime: 30_000,
  });

  const filtradas = useMemo(() => {
    const term = q.trim().toUpperCase();
    return importaciones.filter((row) => {
      const imp = row.importacion;
      if (estadoFiltro !== "TODOS" && imp.estado !== estadoFiltro) {
        return false;
      }
      if (!term) return true;
      return (
        imp.codigo_carpeta.toUpperCase().includes(term) ||
        (imp.marca ?? "").toUpperCase().includes(term) ||
        (imp.codigo_importacion ?? "").toUpperCase().includes(term) ||
        (imp.numero_contenedor ?? "").toUpperCase().includes(term) ||
        (imp.codigo_folder_sunat ?? "").toUpperCase().includes(term) ||
        (imp.color_contenedor ?? "").toUpperCase().includes(term) ||
        (imp.certificado_homologacion_nro ?? "").toUpperCase().includes(term) ||
        (imp.certificado_tecnico_nro ?? "").toUpperCase().includes(term) ||
        (row.almacenDestinoNombre ?? "").toUpperCase().includes(term) ||
        (imp.proveedor_exterior ?? "").toUpperCase().includes(term)
      );
    });
  }, [importaciones, estadoFiltro, q]);

  const columns: ColumnDef<ImportacionRow, unknown>[] = [
    {
      id: "carpeta",
      header: "Carpeta / Marca / Codigo",
      cell: ({ row }) => {
        const imp = row.original.importacion;
        return (
          <div className="space-y-0.5 text-xs">
            <p className="font-tabular text-sm font-bold text-[var(--text-primary)]">
              {imp.codigo_carpeta}
            </p>
            <p className="font-semibold text-[var(--text-primary)]">
              {imp.marca ?? "Sin marca"}
              {imp.pais_origen ? ` (${imp.pais_origen})` : ""}
            </p>
            <p className="font-tabular text-[var(--text-secondary)]">
              Cod: {imp.codigo_importacion ?? "-"} · Destino:{" "}
              {row.original.almacenDestinoNombre ?? "-"}
            </p>
          </div>
        );
      },
    },
    {
      id: "contenedor_folder",
      header: "Contenedor / Folder SUNAT",
      cell: ({ row }) => {
        const imp = row.original.importacion;
        const hex = hexPorColorContenedor(imp.color_contenedor);
        return (
          <div className="space-y-1 text-xs">
            <p className="font-tabular font-bold text-[var(--text-primary)]">
              Contenedor: {imp.numero_contenedor ?? "-"}
            </p>
            <p className="font-tabular text-[var(--text-secondary)]">
              Folder SUNAT: <strong>{imp.codigo_folder_sunat ?? "-"}</strong>
            </p>
            {imp.color_contenedor ? (
              <span className="inline-flex items-center gap-1.5 rounded border border-[var(--border-subtle)] bg-[var(--bg-muted)] px-2 py-0.5 font-semibold text-[var(--text-primary)]">
                <span
                  aria-hidden="true"
                  className="inline-block h-2.5 w-2.5 rounded-full border border-black/20"
                  style={{ backgroundColor: hex }}
                />
                <span>{imp.color_contenedor}</span>
              </span>
            ) : null}
          </div>
        );
      },
    },
    ...(esAdmin
      ? [
          {
            id: "proveedor",
            header: "Proveedor / Invoice",
            cell: ({ row }: { row: { original: ImportacionRow } }) => (
              <div className="space-y-0.5 text-xs">
                <p className="font-semibold text-[var(--text-primary)]">
                  {row.original.importacion.proveedor_exterior ?? "-"}
                </p>
                <p className="font-tabular text-[var(--text-secondary)]">
                  CI: {row.original.importacion.numero_invoice_ci ?? "-"}
                </p>
              </div>
            ),
          } satisfies ColumnDef<ImportacionRow, unknown>,
        ]
      : []),
    {
      id: "fechas",
      header: "Embarque / ETA",
      cell: ({ row }) => (
        <div className="space-y-0.5 font-tabular text-xs">
          <p className="text-[var(--text-secondary)]">
            Emb:{" "}
            {row.original.importacion.fecha_embarque
              ? row.original.importacion.fecha_embarque.slice(0, 10)
              : "-"}
          </p>
          <p className="font-semibold text-[var(--text-primary)]">
            ETA: {row.original.importacion.fecha_arribo_estimada.slice(0, 10)}
          </p>
        </div>
      ),
    },
    {
      id: "certificados",
      header: "Homologacion Tecnica / Cert. CE/ISO",
      cell: ({ row }) => {
        const imp = row.original.importacion;
        return (
          <div className="space-y-1 text-xs">
            <p className="font-tabular">
              <span className="text-[var(--text-secondary)]">Homolog. Tecnica: </span>
              <strong>{imp.certificado_homologacion_nro ?? "Pendiente"}</strong>
            </p>
            <p className="font-tabular">
              <span className="text-[var(--text-secondary)]">Cert. CE/ISO: </span>
              <strong>{imp.certificado_tecnico_nro ?? "Pendiente"}</strong>
            </p>
            {imp.url_pdf_homologacion ? (
              <a
                href={imp.url_pdf_homologacion}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 font-semibold text-[var(--brand-steel)] underline"
              >
                <span>Ver PDF Homologacion</span>
                <ExternalLink className="h-3 w-3" aria-hidden="true" />
              </a>
            ) : null}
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
            BADGE_ESTADO_IMP[row.original.importacion.estado] ?? "neutral"
          }
        >
          {row.original.importacion.estado}
        </Badge>
      ),
    },
    {
      id: "items",
      header: "Acciones",
      cell: ({ row }) => (
        <div className="flex flex-wrap items-center gap-1.5">
          <Button
            variant="outline"
            size="sm"
            onClick={() => setDetalleImp(row.original)}
          >
            <Eye className="h-3.5 w-3.5" aria-hidden="true" />
            <span>
              {row.original.importacion.items_viajando.length} items
            </span>
          </Button>
          {puedeGestionar ? (
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => abrirModalEditarImp(row.original)}
            >
              <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Editar</span>
            </Button>
          ) : null}
        </div>
      ),
    },
  ];

  const errorActual = error
    ? {
        title: "No se pudo consultar importaciones",
        message: error.message,
        onRetry: () => refetch(),
      }
    : errorInicial
      ? {
          title: "Error inicial en importaciones",
          message: errorInicial,
          onRetry: () => refetch(),
        }
      : null;

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wider text-[var(--brand-crimson)]">
            Abastecimiento y Comex
          </p>
          <h1 className="text-xl font-bold tracking-tight text-[var(--text-primary)] sm:text-2xl">
            Importaciones en Transito y Certificados
          </h1>
          <p className="text-sm text-[var(--text-secondary)]">
            Seguimiento de carpetas viajando, fechas estimadas de arribo y certificados de Homologacion Tecnica / CE-ISO.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {puedeGestionar ? (
            <Button
              type="button"
              variant="brand"
              onClick={abrirModalNuevaImp}
            >
              <Plus className="h-4 w-4" aria-hidden="true" />
              <span>Nueva Importacion</span>
            </Button>
          ) : null}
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
        <CardContent className="grid grid-cols-1 gap-3 pt-4 sm:grid-cols-2">
          <div className="space-y-1">
            <label
              htmlFor="imp-estado"
              className="text-xs font-semibold text-[var(--text-secondary)]"
            >
              Estado de Carpeta
            </label>
            <Select
              id="imp-estado"
              value={estadoFiltro}
              onChange={(e) => setEstadoFiltro(e.target.value)}
            >
              <option value="TODOS">Todos</option>
              <option value="PROFORMA">PROFORMA</option>
              <option value="VIAJANDO">VIAJANDO</option>
              <option value="EN_ADUANA">EN_ADUANA</option>
              <option value="INGRESADO_ALMACEN">INGRESADO_ALMACEN</option>
              <option value="CANCELADO">CANCELADO</option>
            </Select>
          </div>

          <div className="space-y-1">
            <label
              htmlFor="imp-q"
              className="text-xs font-semibold text-[var(--text-secondary)]"
            >
              Buscar Carpeta o Certificacion (Homologacion / CE-ISO)
            </label>
            <div className="relative">
              <Search
                className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--text-secondary)]"
                aria-hidden="true"
              />
              <Input
                id="imp-q"
                value={q}
                onChange={(e) => setQ(e.target.value)}
                placeholder="Codigo de carpeta, certificado..."
                className="pl-9"
              />
            </div>
          </div>
        </CardContent>
      </Card>

      <ResponsiveDataGrid
        data={filtradas}
        columns={columns}
        getRowId={(row) => row.importacion.id}
        isLoading={isLoading}
        loadingLabel="Cargando importaciones en transito..."
        error={errorActual}
        empty={{
          title: "Sin carpetas de importacion",
          description:
            "No hay embarques en transito registrados para los filtros aplicados.",
          icon: <Ship className="h-6 w-6" aria-hidden="true" />,
        }}
        caption="Carpetas de importacion"
        renderMobileCard={(row) => {
          const imp = row.importacion;
          return (
            <div className="space-y-2.5">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <p className="font-tabular text-sm font-bold text-[var(--text-primary)]">
                    {imp.codigo_carpeta}
                  </p>
                  <p className="text-xs text-[var(--text-secondary)]">
                    Destino: {row.almacenDestinoNombre ?? "-"} | ETA:{" "}
                    {imp.fecha_arribo_estimada.slice(0, 10)}
                  </p>
                </div>
                <Badge variant={BADGE_ESTADO_IMP[imp.estado] ?? "neutral"}>
                  {imp.estado}
                </Badge>
              </div>
              <div className="text-xs space-y-1 font-tabular">
                <p>
                  <strong>Marca:</strong> {imp.marca ?? "-"} | <strong>Cod:</strong>{" "}
                  {imp.codigo_importacion ?? "-"}
                </p>
                <p>
                  <strong>Contenedor:</strong> {imp.numero_contenedor ?? "-"} |{" "}
                  <strong>Folder SUNAT:</strong> {imp.codigo_folder_sunat ?? "-"}
                </p>
                {imp.color_contenedor ? (
                  <p className="inline-flex items-center gap-1.5">
                    <span
                      aria-hidden="true"
                      className="inline-block h-2.5 w-2.5 rounded-full border border-black/20"
                      style={{
                        backgroundColor: hexPorColorContenedor(imp.color_contenedor),
                      }}
                    />
                    <span>Color: {imp.color_contenedor}</span>
                  </p>
                ) : null}
                <p>Homolog. Tecnica: {imp.certificado_homologacion_nro ?? "Pendiente"}</p>
                <p>Cert. CE/ISO: {imp.certificado_tecnico_nro ?? "Pendiente"}</p>
              </div>
              <div className="flex gap-2">
                <Button
                  variant="outline"
                  size="sm"
                  className="min-h-11 flex-1"
                  onClick={() => setDetalleImp(row)}
                >
                  <Eye className="h-4 w-4" aria-hidden="true" />
                  <span>Ver ({imp.items_viajando.length} items)</span>
                </Button>
                {puedeGestionar ? (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="min-h-11"
                    onClick={() => abrirModalEditarImp(row)}
                  >
                    <Pencil className="h-4 w-4" aria-hidden="true" />
                    <span>Editar</span>
                  </Button>
                ) : null}
              </div>
            </div>
          );
        }}
      />

      <Dialog
        open={Boolean(detalleImp)}
        onClose={() => setDetalleImp(null)}
        title={
          detalleImp
            ? `Carpeta ${detalleImp.importacion.codigo_carpeta}`
            : "Detalle de Importacion"
        }
        description={
          detalleImp
            ? `Destino: ${detalleImp.almacenDestinoNombre ?? "-"} | Arribo est.: ${detalleImp.importacion.fecha_arribo_estimada.slice(0, 10)}`
            : undefined
        }
        className="md:max-w-2xl"
        footer={
          <Button variant="outline" onClick={() => setDetalleImp(null)}>
            Cerrar
          </Button>
        }
      >
        {detalleImp ? (
          <div className="space-y-4">
            <div className="grid grid-cols-1 gap-2 rounded-[var(--radius-control)] border border-[var(--border-subtle)] bg-[var(--bg-muted)] p-3 text-xs sm:grid-cols-2">
              <p>
                <strong>Marca / Origen:</strong>{" "}
                {detalleImp.importacion.marca ?? "-"}
                {detalleImp.importacion.pais_origen
                  ? ` (${detalleImp.importacion.pais_origen})`
                  : ""}
              </p>
              <p className="font-tabular">
                <strong>Codigo Importacion:</strong>{" "}
                {detalleImp.importacion.codigo_importacion ?? "-"}
              </p>
              <p className="font-tabular">
                <strong>Nro. Contenedor:</strong>{" "}
                {detalleImp.importacion.numero_contenedor ?? "-"}
              </p>
              <p className="font-tabular">
                <strong>Folder SUNAT:</strong>{" "}
                {detalleImp.importacion.codigo_folder_sunat ?? "-"}
              </p>
              <p className="flex items-center gap-1.5 sm:col-span-2">
                <strong>Color Contenedor:</strong>
                <span
                  aria-hidden="true"
                  className="inline-block h-3 w-3 rounded-full border border-black/20"
                  style={{
                    backgroundColor: hexPorColorContenedor(
                      detalleImp.importacion.color_contenedor
                    ),
                  }}
                />
                <span>{detalleImp.importacion.color_contenedor ?? "-"}</span>
              </p>
            </div>

            <div className="space-y-2">
              <h3 className="text-xs font-bold uppercase tracking-wider text-[var(--text-secondary)]">
                Mercaderia en Transito
              </h3>
              {detalleImp.importacion.items_viajando.length === 0 ? (
                <p className="text-xs text-[var(--text-secondary)]">
                  Sin detalle de items registrado en esta carpeta.
                </p>
              ) : (
                <div className="divide-y divide-[var(--border-subtle)] rounded-[var(--radius-control)] border border-[var(--border-subtle)]">
                  {detalleImp.importacion.items_viajando.map((it, idx) => (
                    <div
                      key={idx}
                      className="flex flex-wrap items-center justify-between gap-2 p-3 text-xs"
                    >
                      <div className="min-w-0">
                        <p className="font-semibold text-[var(--text-primary)]">
                          {String(
                            it.descripcion ?? it.codigo ?? `Item ${idx + 1}`
                          )}
                        </p>
                        {it.codigo ? (
                          <p className="font-tabular text-[var(--text-secondary)]">
                            SKU: {String(it.codigo)}
                          </p>
                        ) : null}
                      </div>
                      <Badge variant="steel" className="font-tabular">
                        {String(it.cantidad ?? 0)} und.
                      </Badge>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {esAdmin &&
            detalleImp.importacion.costos_importacion_privado &&
            Object.keys(detalleImp.importacion.costos_importacion_privado)
              .length > 0 ? (
              <div className="space-y-2">
                <h3 className="text-xs font-bold uppercase tracking-wider text-[var(--brand-steel)]">
                  Costos Privados (Solo Admin)
                </h3>
                <div className="grid grid-cols-2 gap-2 rounded-[var(--radius-control)] border border-[var(--border-subtle)] bg-[var(--bg-muted)] p-3 font-tabular text-xs">
                  {Object.entries(
                    detalleImp.importacion.costos_importacion_privado
                  ).map(([k, v]) => (
                    <div key={k} className="flex justify-between gap-2">
                      <span className="text-[var(--text-secondary)]">{k}:</span>
                      <span className="font-semibold">{String(v)}</span>
                    </div>
                  ))}
                </div>
              </div>
            ) : null}
          </div>
        ) : null}
      </Dialog>

      <Dialog
        open={modalFormAbierto}
        onClose={() => setModalFormAbierto(false)}
        title={
          impEditId
            ? `Editar Importacion ${codigoCarpeta}`
            : "Registrar Importacion por Contenedor"
        }
        description="Registra marca, origen, codigo dependiente, numero de contenedor, folder SUNAT (packing list) y color de contenedor."
        className="md:max-w-2xl"
        footer={
          <>
            <Button
              type="button"
              variant="outline"
              onClick={() => setModalFormAbierto(false)}
            >
              Cancelar
            </Button>
            <Button
              type="submit"
              form="form-crud-importacion"
              variant="brand"
              loading={guardandoForm}
            >
              {impEditId ? "Guardar Cambios" : "Registrar Importacion"}
            </Button>
          </>
        }
      >
        <form
          id="form-crud-importacion"
          onSubmit={guardarImportacionSubmit}
          className="space-y-3.5"
        >
          {errorForm ? (
            <div
              role="alert"
              className="rounded-[var(--radius-control)] border border-[var(--status-danger-border)] bg-[var(--status-danger-bg)] px-3 py-2 text-xs font-medium text-[var(--status-danger-fg)]"
            >
              {errorForm}
            </div>
          ) : null}

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div className="space-y-1">
              <label
                htmlFor="imp-carpeta"
                className="text-xs font-semibold text-[var(--text-secondary)]"
              >
                Codigo Carpeta *
              </label>
              <Input
                id="imp-carpeta"
                value={codigoCarpeta}
                onChange={(e) => setCodigoCarpeta(e.target.value.toUpperCase())}
                placeholder="IMP-2026-042"
                maxLength={40}
                required
              />
            </div>

            <div className="space-y-1">
              <label
                htmlFor="imp-almacen"
                className="text-xs font-semibold text-[var(--text-secondary)]"
              >
                Sede Destino *
              </label>
              <Select
                id="imp-almacen"
                value={almacenDestinoId}
                onChange={(e) => setAlmacenDestinoId(e.target.value)}
                required
              >
                {contextoInicial.almacenesAutorizados.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.codigo_tienda} - {a.nombre}
                  </option>
                ))}
              </Select>
            </div>

            <div className="space-y-1">
              <label
                htmlFor="imp-estado-form"
                className="text-xs font-semibold text-[var(--text-secondary)]"
              >
                Estado
              </label>
              <Select
                id="imp-estado-form"
                value={estadoForm}
                onChange={(e) => setEstadoForm(e.target.value)}
              >
                <option value="PROFORMA">PROFORMA</option>
                <option value="VIAJANDO">VIAJANDO</option>
                <option value="EN_ADUANA">EN_ADUANA</option>
                <option value="INGRESADO_ALMACEN">INGRESADO_ALMACEN</option>
                <option value="CANCELADO">CANCELADO</option>
              </Select>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div className="space-y-1">
              <label
                htmlFor="imp-marca"
                className="text-xs font-semibold text-[var(--text-secondary)]"
              >
                Marca *
              </label>
              <Input
                id="imp-marca"
                value={marca}
                onChange={(e) => {
                  const nuevaMarca = e.target.value.toUpperCase();
                  setMarca(nuevaMarca);
                  if (!codigoManual) {
                    setCodigoImportacion(
                      sugerirCodigoImportacion(nuevaMarca, paisOrigen)
                    );
                  }
                }}
                placeholder="Ej: BOSCH, TRUPER, HONDA"
                maxLength={80}
                required
              />
            </div>

            <div className="space-y-1">
              <label
                htmlFor="imp-origen"
                className="text-xs font-semibold text-[var(--text-secondary)]"
              >
                Origen *
              </label>
              <Select
                id="imp-origen"
                value={paisOrigen}
                onChange={(e) => {
                  const nuevoOrig = e.target.value;
                  setPaisOrigen(nuevoOrig);
                  if (!codigoManual) {
                    setCodigoImportacion(
                      sugerirCodigoImportacion(marca, nuevoOrig)
                    );
                  }
                }}
              >
                {ORIGENES_CODIGO.map((o) => (
                  <option key={o.cod} value={o.label}>
                    {o.label} ({o.cod})
                  </option>
                ))}
              </Select>
            </div>

            <div className="space-y-1">
              <label
                htmlFor="imp-codigo"
                className="text-xs font-semibold text-[var(--text-secondary)]"
              >
                Codigo (Marca/Origen) *
              </label>
              <Input
                id="imp-codigo"
                value={codigoImportacion}
                onChange={(e) => {
                  setCodigoManual(true);
                  setCodigoImportacion(e.target.value.toUpperCase());
                }}
                placeholder="BOS-CN-2026"
                maxLength={60}
                className="font-tabular"
                required
              />
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div className="space-y-1">
              <label
                htmlFor="imp-contenedor"
                className="text-xs font-semibold text-[var(--text-secondary)]"
              >
                Numero de Contenedor *
              </label>
              <Input
                id="imp-contenedor"
                value={numeroContenedor}
                onChange={(e) =>
                  setNumeroContenedor(e.target.value.toUpperCase())
                }
                placeholder="Ej: MSCU4829104"
                maxLength={40}
                className="font-tabular"
                required
              />
            </div>

            <div className="space-y-1">
              <label
                htmlFor="imp-folder-sunat"
                className="text-xs font-semibold text-[var(--text-secondary)]"
              >
                Codigo Folder SUNAT *
              </label>
              <Input
                id="imp-folder-sunat"
                value={codigoFolderSunat}
                onChange={(e) =>
                  setCodigoFolderSunat(e.target.value.toUpperCase())
                }
                placeholder="Ej: FLD-SUNAT-2026-042"
                maxLength={60}
                className="font-tabular"
                required
              />
            </div>

            <div className="space-y-1">
              <label
                htmlFor="imp-color-contenedor"
                className="text-xs font-semibold text-[var(--text-secondary)]"
              >
                Color de Contenedor *
              </label>
              <Select
                id="imp-color-contenedor"
                value={colorContenedor}
                onChange={(e) => setColorContenedor(e.target.value)}
              >
                {COLORES_CONTENEDOR.map((c) => (
                  <option key={c.label} value={c.label}>
                    {c.label}
                  </option>
                ))}
              </Select>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="space-y-1">
              <label
                htmlFor="imp-embarque"
                className="text-xs font-semibold text-[var(--text-secondary)]"
              >
                Fecha Embarque
              </label>
              <Input
                id="imp-embarque"
                type="date"
                value={fechaEmbarque}
                onChange={(e) => setFechaEmbarque(e.target.value)}
              />
            </div>

            <div className="space-y-1">
              <label
                htmlFor="imp-eta"
                className="text-xs font-semibold text-[var(--text-secondary)]"
              >
                ETA (Arribo Estimado) *
              </label>
              <Input
                id="imp-eta"
                type="date"
                value={fechaArriboEstimada}
                onChange={(e) => setFechaArriboEstimada(e.target.value)}
                required
              />
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="space-y-1">
              <label
                htmlFor="imp-homologacion"
                className="text-xs font-semibold text-[var(--text-secondary)]"
              >
                Certificado Homologacion / Permiso Sectorial
              </label>
              <Input
                id="imp-homologacion"
                value={certHomologacion}
                onChange={(e) => setCertHomologacion(e.target.value)}
                placeholder="Opcional"
                maxLength={60}
              />
            </div>

            <div className="space-y-1">
              <label
                htmlFor="imp-cert-tecnico"
                className="text-xs font-semibold text-[var(--text-secondary)]"
              >
                Certificado Tecnico (CE / ISO)
              </label>
              <Input
                id="imp-cert-tecnico"
                value={certTecnico}
                onChange={(e) => setCertTecnico(e.target.value)}
                placeholder="Opcional"
                maxLength={60}
              />
            </div>
          </div>

          {esAdmin ? (
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="space-y-1">
                <label
                  htmlFor="imp-proveedor"
                  className="text-xs font-semibold text-[var(--text-secondary)]"
                >
                  Proveedor Exterior (Solo Admin)
                </label>
                <Input
                  id="imp-proveedor"
                  value={proveedorExterior}
                  onChange={(e) => setProveedorExterior(e.target.value)}
                  placeholder="Ej: BOSCH POWER TOOLS ASIA"
                  maxLength={150}
                />
              </div>

              <div className="space-y-1">
                <label
                  htmlFor="imp-invoice"
                  className="text-xs font-semibold text-[var(--text-secondary)]"
                >
                  Nro. Invoice CI (Solo Admin)
                </label>
                <Input
                  id="imp-invoice"
                  value={numeroInvoiceCi}
                  onChange={(e) => setNumeroInvoiceCi(e.target.value)}
                  placeholder="Ej: CI-2026-8841"
                  maxLength={60}
                />
              </div>
            </div>
          ) : null}
        </form>
      </Dialog>
    </div>
  );
}
