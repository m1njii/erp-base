"use client";

import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import type { ColumnDef } from "@tanstack/react-table";
import { ExternalLink, Eye, RotateCcw, Search, Ship } from "lucide-react";
import { listarImportacionesViajandoAction } from "@/features/almacen-zonas/actions";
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
    certificado_produce_nro: string | null;
    certificado_e4_nro: string | null;
    url_pdf_produce: string | null;
    items_viajando: Array<Record<string, unknown>>;
    proveedor_exterior?: string;
    numero_invoice_ci?: string | null;
    costos_importacion_privado?: Record<string, unknown>;
  };
  almacenDestinoNombre: string | null;
}

const BADGE_ESTADO_IMP: Record<string, BadgeVariant> = {
  VIAJANDO: "steel",
  EN_ADUANA: "warning",
  INGRESADO: "success",
  CANCELADO: "danger",
};

export function ImportacionesClient({
  contextoInicial,
  importacionesIniciales,
  errorInicial,
}: {
  contextoInicial: ContextoOperativoDTO;
  importacionesIniciales: ImportacionRow[];
  errorInicial: string | null;
}) {
  const esAdmin = contextoInicial.perfil.rol === "ADMIN";
  const [estadoFiltro, setEstadoFiltro] = useState("TODOS");
  const [q, setQ] = useState("");
  const [detalleImp, setDetalleImp] = useState<ImportacionRow | null>(null);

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
        (imp.certificado_produce_nro ?? "").toUpperCase().includes(term) ||
        (imp.certificado_e4_nro ?? "").toUpperCase().includes(term) ||
        (row.almacenDestinoNombre ?? "").toUpperCase().includes(term) ||
        (imp.proveedor_exterior ?? "").toUpperCase().includes(term)
      );
    });
  }, [importaciones, estadoFiltro, q]);

  const columns: ColumnDef<ImportacionRow, unknown>[] = [
    {
      id: "carpeta",
      header: "Carpeta / Sede Destino",
      cell: ({ row }) => (
        <div className="space-y-0.5">
          <p className="font-tabular font-bold text-[var(--text-primary)]">
            {row.original.importacion.codigo_carpeta}
          </p>
          <p className="text-xs text-[var(--text-secondary)]">
            Destino: {row.original.almacenDestinoNombre ?? "-"}
          </p>
        </div>
      ),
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
              <strong>{imp.certificado_produce_nro ?? "Pendiente"}</strong>
            </p>
            <p className="font-tabular">
              <span className="text-[var(--text-secondary)]">Cert. CE/ISO: </span>
              <strong>{imp.certificado_e4_nro ?? "Pendiente"}</strong>
            </p>
            {imp.url_pdf_produce ? (
              <a
                href={imp.url_pdf_produce}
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
      header: "Detalle",
      cell: ({ row }) => (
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
              <option value="VIAJANDO">VIAJANDO</option>
              <option value="EN_ADUANA">EN_ADUANA</option>
              <option value="INGRESADO">INGRESADO</option>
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
              <div className="text-xs space-y-0.5 font-tabular">
                <p>Homolog. Tecnica: {imp.certificado_produce_nro ?? "Pendiente"}</p>
                <p>Cert. CE/ISO: {imp.certificado_e4_nro ?? "Pendiente"}</p>
              </div>
              <Button
                variant="outline"
                size="sm"
                className="w-full"
                onClick={() => setDetalleImp(row)}
              >
                <Eye className="h-4 w-4" aria-hidden="true" />
                <span>Ver {imp.items_viajando.length} items viajando</span>
              </Button>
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
    </div>
  );
}
