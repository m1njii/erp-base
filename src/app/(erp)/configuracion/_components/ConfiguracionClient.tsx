"use client";

import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import type { ColumnDef } from "@tanstack/react-table";
import { CheckCircle2, Pencil, Plus, RotateCcw, Settings } from "lucide-react";
import {
  listarConfiguracionMaestrosAction,
  listarDespachosYFlotaAction,
} from "@/features/almacen-zonas/actions";
import type { UsuarioConfigDTO } from "@/features/usuarios/actions";
import type { ConfiguracionOperativaDTO } from "@/lib/validaciones/configuracion-operativa";
import type { AlmacenDTO, ContextoOperativoDTO } from "@/server/security/redact";
import { ResponsiveDataGrid } from "@/components/data-display/ResponsiveDataGrid";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ErrorState } from "@/components/feedback/ErrorState";
import {
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
} from "@/components/ui/tabs";
import type {
  AgenciaFlotaDTO,
  ChoferFlotaDTO,
} from "../../almacen/despachos/_components/DespachosClient";
import {
  MaestrosCrudModal,
  type MaestroModalState,
} from "./MaestrosCrudModal";
import { ParametrosOperativosManager } from "./ParametrosOperativosManager";
import {
  UsuariosManager,
  type ClienteBasicoDTO,
} from "./UsuariosManager";

export interface MaestrosConfigData {
  empresas: Array<{
    id: string;
    codigo: string;
    ruc: string;
    razon_social: string;
    nombre_comercial: string | null;
    direccion_fiscal: string;
    ubigeo: string;
    activo: boolean;
  }>;
  almacenes: AlmacenDTO[];
  categorias: Array<{
    id: string;
    codigo: string;
    nombre: string;
    esquema_atributos: string;
    prefijo_correlativo: string;
  }>;
  listasPrecios: Array<{
    id: string;
    codigo: string;
    nombre: string;
    moneda_base: string;
    incluye_igv: boolean;
    porcentaje_descuento_referencia: number;
    orden_visual: number;
  }>;
  series: Array<{
    id: string;
    empresa_id: string;
    almacen_id: string;
    tipo_documento: string;
    serie: string;
    ultimo_correlativo: number;
    es_electronica: boolean;
    activo: boolean;
  }>;
  usuarios: UsuarioConfigDTO[];
  clientes: ClienteBasicoDTO[];
  agencias: AgenciaFlotaDTO[];
  choferes: ChoferFlotaDTO[];
}

export function ConfiguracionClient({
  contextoInicial,
  dataInicial,
  configOperativaInicial,
  errorInicial,
}: {
  contextoInicial: ContextoOperativoDTO;
  dataInicial: MaestrosConfigData;
  configOperativaInicial?: ConfiguracionOperativaDTO | null;
  errorInicial: string | null;
}) {
  const queryClient = useQueryClient();
  const esAdmin = contextoInicial.perfil.rol === "ADMIN";
  const [tab, setTab] = useState("empresas");
  const [modalCrud, setModalCrud] = useState<MaestroModalState | null>(null);
  const [mensajeOk, setMensajeOk] = useState<string | null>(null);

  const { data, isLoading, isFetching, error, refetch } = useQuery({
    queryKey: ["configuracion-maestros"],
    queryFn: async (): Promise<MaestrosConfigData> => {
      const [maestrosRes, flotaRes] = await Promise.all([
        listarConfiguracionMaestrosAction(),
        listarDespachosYFlotaAction(null),
      ]);
      if (!maestrosRes.ok) throw new Error(maestrosRes.error.mensajeUsuario);
      return {
        ...maestrosRes.datos,
        agencias: flotaRes.ok ? flotaRes.datos.agencias : [],
        choferes: flotaRes.ok ? flotaRes.datos.choferes : [],
      };
    },
    initialData: !errorInicial ? dataInicial : undefined,
    staleTime: 60_000,
  });

  const almMap = new Map(
    (data?.almacenes ?? []).map((a) => [a.id, `${a.codigo_tienda} - ${a.nombre}`])
  );

  const colEmpresas: ColumnDef<MaestrosConfigData["empresas"][number], unknown>[] = [
    {
      accessorKey: "codigo",
      header: "Codigo",
      cell: ({ row }) => (
        <span className="font-tabular font-bold">{row.original.codigo}</span>
      ),
    },
    {
      accessorKey: "ruc",
      header: "RUC",
      cell: ({ row }) => (
        <span className="font-tabular">{row.original.ruc}</span>
      ),
    },
    {
      accessorKey: "razon_social",
      header: "Razon Social",
      cell: ({ row }) => (
        <div>
          <p className="font-semibold">{row.original.razon_social}</p>
          <p className="text-xs text-[var(--text-secondary)]">
            {row.original.direccion_fiscal}
          </p>
        </div>
      ),
    },
    {
      accessorKey: "activo",
      header: "Estado",
      cell: ({ row }) => (
        <Badge variant={row.original.activo ? "success" : "danger"}>
          {row.original.activo ? "Activa" : "Inactiva"}
        </Badge>
      ),
    },
  ];

  const colLocales: ColumnDef<AlmacenDTO, unknown>[] = [
    {
      accessorKey: "codigo_tienda",
      header: "Cod. Tienda",
      cell: ({ row }) => (
        <span className="font-tabular font-bold">
          {row.original.codigo_tienda}
          {row.original.codigo_subalmacen
            ? ` / ${row.original.codigo_subalmacen}`
            : ""}
        </span>
      ),
    },
    {
      accessorKey: "nombre",
      header: "Nombre Sede",
      cell: ({ row }) => (
        <span className="font-semibold">{row.original.nombre}</span>
      ),
    },
    {
      accessorKey: "direccion",
      header: "Direccion / Ubigeo",
      cell: ({ row }) => (
        <div className="text-xs">
          <p>{row.original.direccion}</p>
          <p className="font-tabular text-[var(--text-secondary)]">
            Ubigeo: {row.original.ubigeo}
          </p>
        </div>
      ),
    },
    ...(esAdmin
      ? [
          {
            id: "acciones",
            header: "Acciones",
            cell: ({ row }: { row: { original: AlmacenDTO } }) => (
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() =>
                  setModalCrud({ tipo: "local", item: row.original })
                }
              >
                <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Editar</span>
              </Button>
            ),
          } satisfies ColumnDef<AlmacenDTO, unknown>,
        ]
      : []),
  ];

  const colSeries: ColumnDef<MaestrosConfigData["series"][number], unknown>[] = [
    {
      accessorKey: "serie",
      header: "Serie",
      cell: ({ row }) => (
        <span className="font-tabular font-bold">{row.original.serie}</span>
      ),
    },
    {
      accessorKey: "tipo_documento",
      header: "Tipo Documento",
      cell: ({ row }) => (
        <Badge variant={row.original.es_electronica ? "steel" : "neutral"}>
          {row.original.tipo_documento}
        </Badge>
      ),
    },
    {
      id: "almacen",
      header: "Sede",
      cell: ({ row }) => (
        <span className="text-xs">
          {almMap.get(row.original.almacen_id) ?? row.original.almacen_id}
        </span>
      ),
    },
    {
      accessorKey: "ultimo_correlativo",
      header: "Ultimo Correlativo",
      cell: ({ row }) => (
        <span className="font-tabular font-semibold">
          {String(row.original.ultimo_correlativo).padStart(6, "0")}
        </span>
      ),
    },
    ...(esAdmin
      ? [
          {
            id: "acciones",
            header: "Acciones",
            cell: ({
              row,
            }: {
              row: { original: MaestrosConfigData["series"][number] };
            }) => (
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() =>
                  setModalCrud({ tipo: "serie", item: row.original })
                }
              >
                <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Editar</span>
              </Button>
            ),
          } satisfies ColumnDef<MaestrosConfigData["series"][number], unknown>,
        ]
      : []),
  ];

  const colListas: ColumnDef<
    MaestrosConfigData["listasPrecios"][number],
    unknown
  >[] = [
    {
      accessorKey: "codigo",
      header: "Codigo",
      cell: ({ row }) => (
        <Badge variant="steel" className="font-tabular">
          {row.original.codigo}
        </Badge>
      ),
    },
    {
      accessorKey: "nombre",
      header: "Lista de Precios",
      cell: ({ row }) => (
        <span className="font-semibold">{row.original.nombre}</span>
      ),
    },
    {
      accessorKey: "moneda_base",
      header: "Moneda / IGV",
      cell: ({ row }) => (
        <span className="text-xs">
          {row.original.moneda_base} |{" "}
          {row.original.incluye_igv ? "Incluye IGV" : "Sin IGV"}
        </span>
      ),
    },
    {
      accessorKey: "porcentaje_descuento_referencia",
      header: "Descuento Ref.",
      cell: ({ row }) => (
        <span className="font-tabular text-xs">
          {row.original.porcentaje_descuento_referencia.toFixed(2)}%
        </span>
      ),
    },
    ...(esAdmin
      ? [
          {
            id: "acciones",
            header: "Acciones",
            cell: ({
              row,
            }: {
              row: { original: MaestrosConfigData["listasPrecios"][number] };
            }) => (
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() =>
                  setModalCrud({ tipo: "lista", item: row.original })
                }
              >
                <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Editar</span>
              </Button>
            ),
          } satisfies ColumnDef<
            MaestrosConfigData["listasPrecios"][number],
            unknown
          >,
        ]
      : []),
  ];

  const colAgencias: ColumnDef<AgenciaFlotaDTO, unknown>[] = [
    {
      accessorKey: "ruc",
      header: "RUC",
      cell: ({ row }) => (
        <span className="font-tabular font-bold">{row.original.ruc}</span>
      ),
    },
    {
      accessorKey: "razon_social",
      header: "Razon Social",
      cell: ({ row }) => (
        <span className="font-semibold">{row.original.razon_social}</span>
      ),
    },
    {
      accessorKey: "direccion_agencia",
      header: "Direccion / MTC",
      cell: ({ row }) => (
        <div className="text-xs">
          <p>{row.original.direccion_agencia}</p>
          {row.original.registro_mtc ? (
            <p className="font-tabular text-[var(--text-secondary)]">
              MTC: {row.original.registro_mtc}
            </p>
          ) : null}
        </div>
      ),
    },
    ...(esAdmin
      ? [
          {
            id: "acciones",
            header: "Acciones",
            cell: ({ row }: { row: { original: AgenciaFlotaDTO } }) => (
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() =>
                  setModalCrud({ tipo: "agencia", item: row.original })
                }
              >
                <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Editar</span>
              </Button>
            ),
          } satisfies ColumnDef<AgenciaFlotaDTO, unknown>,
        ]
      : []),
  ];

  const colChoferes: ColumnDef<ChoferFlotaDTO, unknown>[] = [
    {
      accessorKey: "dni_conductor",
      header: "DNI / Licencia",
      cell: ({ row }) => (
        <div className="font-tabular text-xs">
          <p className="font-bold">{row.original.dni_conductor}</p>
          <p className="text-[var(--text-secondary)]">
            Lic: {row.original.licencia_conducir}
          </p>
        </div>
      ),
    },
    {
      accessorKey: "nombres_conductor",
      header: "Conductor",
      cell: ({ row }) => (
        <span className="font-semibold">{row.original.nombres_conductor}</span>
      ),
    },
    {
      accessorKey: "placa_tracto",
      header: "Vehiculo / Placas",
      cell: ({ row }) => (
        <span className="font-tabular text-xs font-semibold">
          {row.original.placa_tracto}
          {row.original.placa_carreta ? ` / ${row.original.placa_carreta}` : ""}
          {row.original.marca_vehiculo
            ? ` (${row.original.marca_vehiculo})`
            : ""}
        </span>
      ),
    },
    ...(esAdmin
      ? [
          {
            id: "acciones",
            header: "Acciones",
            cell: ({ row }: { row: { original: ChoferFlotaDTO } }) => (
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() =>
                  setModalCrud({ tipo: "chofer", item: row.original })
                }
              >
                <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Editar</span>
              </Button>
            ),
          } satisfies ColumnDef<ChoferFlotaDTO, unknown>,
        ]
      : []),
  ];

  if (error || (errorInicial && !data)) {
    return (
      <ErrorState
        title="No se pudo cargar la configuracion de maestros"
        message={error?.message ?? errorInicial ?? "Error desconocido"}
        onRetry={() => refetch()}
      />
    );
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wider text-[var(--brand-primary)]">
            Parametros del Sistema
          </p>
          <h1 className="text-xl font-bold tracking-tight text-[var(--text-primary)] sm:text-2xl">
            Configuracion y Maestros
          </h1>
          <p className="text-sm text-[var(--text-secondary)]">
            Directorio de empresas, sedes, series SUNAT, listas de precios, flota y personal autorizado.
          </p>
        </div>

        <Button
          type="button"
          variant="outline"
          loading={isFetching}
          onClick={() => refetch()}
        >
          <RotateCcw className="h-4 w-4" aria-hidden="true" />
          <span>Actualizar Maestros</span>
        </Button>
      </div>

      <Tabs value={tab} onValueChange={setTab}>
        {mensajeOk ? (
          <div
            role="status"
            className="mb-3 flex flex-wrap items-center justify-between gap-2 rounded-[var(--radius-control)] border border-[var(--status-success-border)] bg-[var(--status-success-bg)] px-4 py-3 text-sm font-medium text-[var(--status-success-fg)]"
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
        <TabsList ariaLabel="Maestros de configuracion">
          <TabsTrigger value="empresas">
            Empresas ({data?.empresas.length ?? 0})
          </TabsTrigger>
          <TabsTrigger value="locales">
            Locales ({data?.almacenes.length ?? 0})
          </TabsTrigger>
          <TabsTrigger value="series">
            Series ({data?.series.length ?? 0})
          </TabsTrigger>
          <TabsTrigger value="listas">
            Listas de Precios ({data?.listasPrecios.length ?? 0})
          </TabsTrigger>
          <TabsTrigger value="agencias">
            Agencias ({data?.agencias.length ?? 0})
          </TabsTrigger>
          <TabsTrigger value="choferes">
            Choferes ({data?.choferes.length ?? 0})
          </TabsTrigger>
          {esAdmin ? (
            <TabsTrigger value="usuarios">
              Usuarios ({data?.usuarios.length ?? 0})
            </TabsTrigger>
          ) : null}
          {esAdmin ? (
            <TabsTrigger value="parametros">
              Parametros / Modulos
            </TabsTrigger>
          ) : null}
        </TabsList>

        <TabsContent value="empresas">
          <ResponsiveDataGrid
            data={data?.empresas ?? []}
            columns={colEmpresas}
            getRowId={(r) => r.id}
            isLoading={isLoading}
            empty={{
              title: "Sin empresas registradas",
              description: "No se encontraron empresas en el sistema.",
              icon: <Settings className="h-6 w-6" aria-hidden="true" />,
            }}
            renderMobileCard={(r) => (
              <div className="space-y-1 text-xs">
                <div className="flex items-center justify-between">
                  <span className="font-tabular font-bold">{r.codigo}</span>
                  <Badge variant={r.activo ? "success" : "danger"}>
                    {r.activo ? "Activa" : "Inactiva"}
                  </Badge>
                </div>
                <p className="text-sm font-semibold">{r.razon_social}</p>
                <p className="font-tabular text-[var(--text-secondary)]">
                  RUC: {r.ruc}
                </p>
              </div>
            )}
          />
        </TabsContent>

        <TabsContent value="locales" className="space-y-3">
          {esAdmin ? (
            <div className="flex justify-end">
              <Button
                type="button"
                variant="brand"
                size="sm"
                onClick={() => setModalCrud({ tipo: "local", item: null })}
              >
                <Plus className="h-4 w-4" aria-hidden="true" />
                <span>Nuevo Local / Sede</span>
              </Button>
            </div>
          ) : null}
          <ResponsiveDataGrid
            data={data?.almacenes ?? []}
            columns={colLocales}
            getRowId={(r) => r.id}
            isLoading={isLoading}
            empty={{
              title: "Sin locales registrados",
              description: "No hay sedes o almacenes activos.",
            }}
            renderMobileCard={(r) => (
              <div className="space-y-2 text-xs">
                <p className="text-sm font-semibold">
                  {r.codigo_tienda}: {r.nombre}
                </p>
                <p className="text-[var(--text-secondary)]">{r.direccion}</p>
                {esAdmin ? (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => setModalCrud({ tipo: "local", item: r })}
                  >
                    <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Editar</span>
                  </Button>
                ) : null}
              </div>
            )}
          />
        </TabsContent>

        <TabsContent value="series" className="space-y-3">
          {esAdmin ? (
            <div className="flex justify-end">
              <Button
                type="button"
                variant="brand"
                size="sm"
                onClick={() => setModalCrud({ tipo: "serie", item: null })}
              >
                <Plus className="h-4 w-4" aria-hidden="true" />
                <span>Nueva Serie SUNAT</span>
              </Button>
            </div>
          ) : null}
          <ResponsiveDataGrid
            data={data?.series ?? []}
            columns={colSeries}
            getRowId={(r) => r.id}
            isLoading={isLoading}
            empty={{
              title: "Sin series configuradas",
              description: "No hay series de comprobantes o guias activas.",
            }}
            renderMobileCard={(r) => (
              <div className="space-y-2 text-xs">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <p className="font-tabular text-sm font-bold">{r.serie}</p>
                    <p className="text-[var(--text-secondary)]">
                      {r.tipo_documento} |{" "}
                      {almMap.get(r.almacen_id) ?? r.almacen_id}
                    </p>
                  </div>
                  <span className="font-tabular font-semibold">
                    Corr: {String(r.ultimo_correlativo).padStart(6, "0")}
                  </span>
                </div>
                {esAdmin ? (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => setModalCrud({ tipo: "serie", item: r })}
                  >
                    <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Editar</span>
                  </Button>
                ) : null}
              </div>
            )}
          />
        </TabsContent>

        <TabsContent value="listas" className="space-y-3">
          {esAdmin ? (
            <div className="flex justify-end">
              <Button
                type="button"
                variant="brand"
                size="sm"
                onClick={() => setModalCrud({ tipo: "lista", item: null })}
              >
                <Plus className="h-4 w-4" aria-hidden="true" />
                <span>Nueva Lista de Precios</span>
              </Button>
            </div>
          ) : null}
          <ResponsiveDataGrid
            data={data?.listasPrecios ?? []}
            columns={colListas}
            getRowId={(r) => r.id}
            isLoading={isLoading}
            empty={{
              title: "Sin listas de precios visibles",
              description:
                "No hay listas de precios activas o su rol no consulta listas comerciales.",
            }}
            renderMobileCard={(r) => (
              <div className="space-y-2 text-xs">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <p className="text-sm font-semibold">{r.nombre}</p>
                    <p className="text-[var(--text-secondary)]">
                      {r.codigo} | {r.moneda_base}
                    </p>
                  </div>
                  <Badge variant="steel" className="font-tabular">
                    -{r.porcentaje_descuento_referencia.toFixed(1)}%
                  </Badge>
                </div>
                {esAdmin ? (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => setModalCrud({ tipo: "lista", item: r })}
                  >
                    <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Editar</span>
                  </Button>
                ) : null}
              </div>
            )}
          />
        </TabsContent>

        <TabsContent value="agencias" className="space-y-3">
          {esAdmin ? (
            <div className="flex justify-end">
              <Button
                type="button"
                variant="brand"
                size="sm"
                onClick={() => setModalCrud({ tipo: "agencia", item: null })}
              >
                <Plus className="h-4 w-4" aria-hidden="true" />
                <span>Nueva Agencia</span>
              </Button>
            </div>
          ) : null}
          <ResponsiveDataGrid
            data={data?.agencias ?? []}
            columns={colAgencias}
            getRowId={(r) => r.id}
            isLoading={isLoading}
            empty={{
              title: "Sin agencias registradas",
              description: "No hay agencias de transporte activas.",
            }}
            renderMobileCard={(r) => (
              <div className="space-y-2 text-xs">
                <p className="text-sm font-semibold">{r.razon_social}</p>
                <p className="font-tabular text-[var(--text-secondary)]">
                  RUC: {r.ruc}
                </p>
                <p className="text-[var(--text-secondary)]">
                  {r.direccion_agencia}
                </p>
                {esAdmin ? (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => setModalCrud({ tipo: "agencia", item: r })}
                  >
                    <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Editar</span>
                  </Button>
                ) : null}
              </div>
            )}
          />
        </TabsContent>

        <TabsContent value="choferes" className="space-y-3">
          {esAdmin ? (
            <div className="flex justify-end">
              <Button
                type="button"
                variant="brand"
                size="sm"
                onClick={() => setModalCrud({ tipo: "chofer", item: null })}
              >
                <Plus className="h-4 w-4" aria-hidden="true" />
                <span>Nuevo Chofer / Vehiculo</span>
              </Button>
            </div>
          ) : null}
          <ResponsiveDataGrid
            data={data?.choferes ?? []}
            columns={colChoferes}
            getRowId={(r) => r.id}
            isLoading={isLoading}
            empty={{
              title: "Sin choferes registrados",
              description: "No hay conductores o vehiculos activos.",
            }}
            renderMobileCard={(r) => (
              <div className="space-y-2 text-xs">
                <p className="text-sm font-semibold">{r.nombres_conductor}</p>
                <p className="font-tabular text-[var(--text-secondary)]">
                  Placa: {r.placa_tracto} | DNI: {r.dni_conductor}
                </p>
                {esAdmin ? (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => setModalCrud({ tipo: "chofer", item: r })}
                  >
                    <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Editar</span>
                  </Button>
                ) : null}
              </div>
            )}
          />
        </TabsContent>

        {esAdmin ? (
          <TabsContent value="usuarios">
            <UsuariosManager
              usuarios={data?.usuarios ?? []}
              almacenes={data?.almacenes ?? []}
              clientes={data?.clientes ?? []}
              usuarioActualId={contextoInicial.perfil.id}
              isLoading={isLoading}
              onMutated={async () => {
                await queryClient.invalidateQueries({
                  queryKey: ["configuracion-maestros"],
                });
                await refetch();
              }}
            />
          </TabsContent>
        ) : null}

        {esAdmin ? (
          <TabsContent value="parametros">
            <ParametrosOperativosManager
              empresas={data?.empresas ?? [contextoInicial.empresa]}
              empresaInicialId={contextoInicial.empresa.id}
              configInicial={configOperativaInicial ?? null}
              usuarios={data?.usuarios ?? []}
            />
          </TabsContent>
        ) : null}
      </Tabs>

      {esAdmin ? (
        <MaestrosCrudModal
          modal={modalCrud}
          onClose={() => setModalCrud(null)}
          empresas={data?.empresas ?? [contextoInicial.empresa]}
          almacenes={data?.almacenes ?? []}
          onSaved={async (msg) => {
            setMensajeOk(msg);
            await Promise.all([
              queryClient.invalidateQueries({
                queryKey: ["configuracion-maestros"],
              }),
              queryClient.invalidateQueries({
                queryKey: ["contexto-operativo"],
              }),
            ]);
            await refetch();
          }}
        />
      ) : null}
    </div>
  );
}
