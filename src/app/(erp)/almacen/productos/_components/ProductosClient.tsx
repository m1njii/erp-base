"use client";

import { useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import type { ColumnDef } from "@tanstack/react-table";
import {
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Download,
  Edit3,
  FileSpreadsheet,
  Plus,
  RotateCcw,
  Search,
  Upload,
} from "lucide-react";
import {
  guardarProductoAction,
  listarCatalogoProductosAction,
  listarFichasMultimediaPendientesAction,
  resolverFichaMultimediaPendienteAction,
  type CatalogoProductoDetalleDTO,
} from "@/features/stock-catalogo/actions";
import { queryKeys } from "@/lib/query-keys";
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
import { cn } from "@/components/ui/cn";

type ModoBusqueda = "GENERAL" | "CODIGO" | "CATEGORIA" | "MEDIDAS";

interface CatalogoData {
  productos: CatalogoProductoDetalleDTO[];
  categorias: {
    id: string;
    codigo: string;
    nombre: string;
    esquema_atributos: string;
    prefijo_correlativo: string;
  }[];
  listasPrecios: {
    id: string;
    codigo: string;
    nombre: string;
    orden_visual: number;
  }[];
  total: number;
  page: number;
  pageSize: number;
}

interface PreviewFilaExcel {
  fila: number;
  estado: "VALIDA" | "ERROR";
  accion: "CREAR" | "ACTUALIZAR";
  errores: string[];
  codigoGenerado: string | null;
  datos: {
    descripcion: string;
    marca: string;
    categoria_codigo: string;
    medida_busqueda: string | null;
  } | null;
}

interface PreviewExcelResponse {
  modo: "PREVIEW";
  totalFilas: number;
  validas: number;
  conErrores: number;
  filas: PreviewFilaExcel[];
}

interface CommitExcelResponse {
  modo: "COMMIT";
  totalFilas: number;
  insertados: number;
  actualizados: number;
  conErrores: number;
  errores: Array<{ fila: number; mensaje: string }>;
}

interface FormProductoState {
  id: string | null;
  codigo: string;
  codigoProveedor: string;
  codigoSunat: string;
  categoriaId: string;
  descripcion: string;
  marca: string;
  modelo: string;
  medidaBusqueda: string;
  atributoPrimario: string;
  atributoSecundario: string;
  atributoTerciario: string;
  aplicacion: string;
  unidadMedidaSunat: string;
  pesoKg: string;
  cubicaje: string;
  monedaOrigen: "USD" | "PEN";
  afectoPercepcion: boolean;
  perucompras: boolean;
  publicadoPortal: boolean;
  activo: boolean;
  urlFoto: string;
  urlFichaTecnica: string;
  urlsVideoText: string;
  // Especificaciones JSONB parametrizables segun categoria
  specsExtraOriginales: Record<string, unknown>;
  tipoSistema: string;
  normativaGrado: string;
  capacidadTrabajo: string;
  velocidadRpm: string;
  entornoUso: string;
  anioFabricacion: string;
  dimensionTrabajo: string;
  presionTensionMax: string;
  proteccionIp: string;
  anclajeMontaje: string;
  toleranciaAjuste: string;
  ejeMandril: string;
  color: string;
  material: string;
  acabado: string;
  capacidadCargaKg: string;
  notasTecnicas: string;
  // Precios por lista (solo ADMIN)
  preciosPorLista: Record<
    string,
    { precioUsdConIgv: string; precioMinimoUsdConIgv: string }
  >;
}

function buildEmptyForm(
  categorias: CatalogoData["categorias"],
  listasPrecios: CatalogoData["listasPrecios"]
): FormProductoState {
  const preciosInit: FormProductoState["preciosPorLista"] = {};
  for (const lp of listasPrecios) {
    preciosInit[lp.id] = { precioUsdConIgv: "", precioMinimoUsdConIgv: "" };
  }
  return {
    id: null,
    codigo: "",
    codigoProveedor: "",
    codigoSunat: "25172502",
    categoriaId: categorias[0]?.id ?? "",
    descripcion: "",
    marca: "",
    modelo: "",
    medidaBusqueda: "",
    atributoPrimario: "",
    atributoSecundario: "",
    atributoTerciario: "",
    aplicacion: "",
    unidadMedidaSunat: "NIU",
    pesoKg: "0",
    cubicaje: "0",
    monedaOrigen: "USD",
    afectoPercepcion: false,
    perucompras: false,
    publicadoPortal: true,
    activo: true,
    urlFoto: "",
    urlFichaTecnica: "",
    urlsVideoText: "",
    specsExtraOriginales: {},
    tipoSistema: "",
    normativaGrado: "",
    capacidadTrabajo: "",
    velocidadRpm: "",
    entornoUso: "",
    anioFabricacion: "",
    dimensionTrabajo: "",
    presionTensionMax: "",
    proteccionIp: "",
    anclajeMontaje: "",
    toleranciaAjuste: "",
    ejeMandril: "",
    color: "",
    material: "",
    acabado: "",
    capacidadCargaKg: "",
    notasTecnicas: "",
    preciosPorLista: preciosInit,
  };
}

function strSpec(specs: Record<string, unknown>, key: string): string {
  const v = specs[key];
  return v === null || v === undefined ? "" : String(v);
}

function buildFormFromProduct(
  prod: CatalogoProductoDetalleDTO,
  listasPrecios: CatalogoData["listasPrecios"]
): FormProductoState {
  const preciosInit: FormProductoState["preciosPorLista"] = {};
  for (const lp of listasPrecios) {
    const found = prod.precios.find((p) => p.lista_precio_id === lp.id);
    preciosInit[lp.id] = {
      precioUsdConIgv: found ? String(found.precio_usd_con_igv) : "",
      precioMinimoUsdConIgv: found
        ? String(found.precio_minimo_usd_con_igv)
        : "",
    };
  }
  const sp = prod.especificaciones ?? {};
  return {
    id: prod.id,
    codigo: prod.codigo,
    codigoProveedor: prod.codigo_proveedor ?? "",
    codigoSunat: prod.codigo_sunat,
    categoriaId: prod.categoria_id,
    descripcion: prod.descripcion,
    marca: prod.marca,
    modelo: prod.modelo ?? "",
    medidaBusqueda: prod.medida_busqueda ?? "",
    atributoPrimario: prod.atributo_primario ?? "",
    atributoSecundario: prod.atributo_secundario ?? "",
    atributoTerciario: prod.atributo_terciario ?? "",
    aplicacion: prod.aplicacion ?? "",
    unidadMedidaSunat: prod.unidad_medida_sunat,
    pesoKg: String(prod.peso_kg ?? 0),
    cubicaje: String(prod.cubicaje ?? 0),
    monedaOrigen: prod.moneda_origen === "PEN" ? "PEN" : "USD",
    afectoPercepcion: prod.afecto_percepcion,
    perucompras: prod.perucompras,
    publicadoPortal: prod.publicado_portal,
    activo: prod.activo,
    urlFoto: prod.url_foto ?? "",
    urlFichaTecnica: prod.url_ficha_tecnica ?? "",
    urlsVideoText: (prod.urls_video ?? []).join("\n"),
    specsExtraOriginales: { ...sp },
    tipoSistema: strSpec(sp, "tipo_sistema") || strSpec(sp, "motor"),
    normativaGrado: strSpec(sp, "normativa_grado"),
    capacidadTrabajo: strSpec(sp, "capacidad_trabajo") || strSpec(sp, "potencia"),
    velocidadRpm: strSpec(sp, "velocidad_rpm") || strSpec(sp, "rpm"),
    entornoUso: strSpec(sp, "entorno_uso"),
    anioFabricacion: strSpec(sp, "anio_fabricacion"),
    dimensionTrabajo: strSpec(sp, "dimension_trabajo") || strSpec(sp, "diametro"),
    presionTensionMax: strSpec(sp, "presion_tension_max") || strSpec(sp, "presion_max") || strSpec(sp, "voltaje"),
    proteccionIp: strSpec(sp, "proteccion_ip"),
    anclajeMontaje: strSpec(sp, "anclaje_montaje"),
    toleranciaAjuste: strSpec(sp, "tolerancia_ajuste"),
    ejeMandril: strSpec(sp, "eje_mandril") || strSpec(sp, "eje") || strSpec(sp, "mandril"),
    color: strSpec(sp, "color"),
    material: strSpec(sp, "material"),
    acabado: strSpec(sp, "acabado"),
    capacidadCargaKg: strSpec(sp, "capacidad_carga_kg"),
    notasTecnicas: strSpec(sp, "notas_tecnicas"),
    preciosPorLista: preciosInit,
  };
}

export function ProductosClient({
  contextoInicial,
  catalogoInicial,
  errorInicial,
}: {
  contextoInicial: ContextoOperativoDTO;
  catalogoInicial: CatalogoData;
  errorInicial: string | null;
}) {
  const queryClient = useQueryClient();
  const rol = contextoInicial.perfil.rol;
  const esAdmin = rol === "ADMIN";
  const puedeEditar = rol === "ADMIN" || rol === "ALMACENERO";

  // 4 modos de busqueda
  const [modoBusqueda, setModoBusqueda] = useState<ModoBusqueda>("GENERAL");
  const [qInput, setQInput] = useState("");
  const [codigoInput, setCodigoInput] = useState("");
  const [categoriaInput, setCategoriaInput] = useState(
    catalogoInicial.categorias[0]?.codigo ?? ""
  );
  const [atributoPrimarioInput, setAtributoPrimarioInput] = useState("");
  const [atributoSecundarioInput, setAtributoSecundarioInput] = useState("");
  const [atributoTerciarioInput, setAtributoTerciarioInput] = useState("");
  const [soloActivos, setSoloActivos] = useState(true);
  const [page, setPage] = useState(1);

  const [appliedFilters, setAppliedFilters] = useState<{
    q?: string;
    codigo?: string;
    categoria?: string;
    atributoPrimario?: string;
    atributoSecundario?: string;
    atributoTerciario?: string;
    soloActivos: boolean;
    page: number;
  }>({
    soloActivos: true,
    page: 1,
  });

  // Modal Producto
  const [modalProductoAbierto, setModalProductoAbierto] = useState(false);
  const [formProd, setFormProd] = useState<FormProductoState>(() =>
    buildEmptyForm(catalogoInicial.categorias, catalogoInicial.listasPrecios)
  );
  const [guardandoProd, setGuardandoProd] = useState(false);
  const [errorProd, setErrorProd] = useState<string | null>(null);
  const [mensajeOk, setMensajeOk] = useState<string | null>(null);

  // Modal Excel
  const [modalExcelAbierto, setModalExcelAbierto] = useState(false);
  const [archivoExcel, setArchivoExcel] = useState<File | null>(null);
  const [categoriaExcel, setCategoriaExcel] = useState(
    catalogoInicial.categorias[0]?.codigo ?? "MAQUINARIA"
  );
  const [procesandoExcel, setProcesandoExcel] = useState(false);
  const [errorExcel, setErrorExcel] = useState<string | null>(null);
  const [previewExcel, setPreviewExcel] = useState<PreviewExcelResponse | null>(
    null
  );
  const [commitExcel, setCommitExcel] = useState<CommitExcelResponse | null>(
    null
  );
  const [modalFichasPendientes, setModalFichasPendientes] = useState(false);
  const [procesandoFichaId, setProcesandoFichaId] = useState<string | null>(
    null
  );

  const {
    data: fichasPendientes = [],
    refetch: recargarFichasPendientes,
  } = useQuery({
    queryKey: ["fichas-multimedia-pendientes"],
    queryFn: async () => {
      const res = await listarFichasMultimediaPendientesAction();
      if (!res.ok) return [];
      return res.datos;
    },
    enabled: esAdmin,
    staleTime: 20_000,
  });

  const filtrosQuery = useMemo(
    () => ({
      ...appliedFilters,
      pageSize: 30,
    }),
    [appliedFilters]
  );

  const {
    data: catalogo,
    isLoading,
    isFetching,
    error,
    refetch,
  } = useQuery({
    queryKey: queryKeys.catalogoProductos(filtrosQuery),
    queryFn: async () => {
      const res = await listarCatalogoProductosAction(filtrosQuery);
      if (!res.ok) throw new Error(res.error.mensajeUsuario);
      return res.datos;
    },
    initialData:
      appliedFilters.page === 1 &&
      !appliedFilters.q &&
      !appliedFilters.codigo &&
      !appliedFilters.categoria &&
      !appliedFilters.atributoPrimario &&
      !appliedFilters.atributoSecundario &&
      !appliedFilters.atributoTerciario &&
      appliedFilters.soloActivos &&
      !errorInicial
        ? catalogoInicial
        : undefined,
    staleTime: 30_000,
  });

  const categorias = catalogo?.categorias ?? catalogoInicial.categorias;
  const listasPrecios =
    catalogo?.listasPrecios ?? catalogoInicial.listasPrecios;

  const ejecutarBusqueda = (overrideModo?: ModoBusqueda) => {
    const modo = overrideModo ?? modoBusqueda;
    setPage(1);
    if (modo === "GENERAL") {
      setAppliedFilters({
        q: qInput.trim() || undefined,
        soloActivos,
        page: 1,
      });
    } else if (modo === "CODIGO") {
      setAppliedFilters({
        codigo: codigoInput.trim() || undefined,
        soloActivos,
        page: 1,
      });
    } else if (modo === "CATEGORIA") {
      setAppliedFilters({
        categoria: categoriaInput || undefined,
        soloActivos,
        page: 1,
      });
    } else {
      setAppliedFilters({
        atributoPrimario: atributoPrimarioInput.trim() || undefined,
        atributoSecundario: atributoSecundarioInput.trim() || undefined,
        atributoTerciario: atributoTerciarioInput.trim() || undefined,
        soloActivos,
        page: 1,
      });
    }
  };

  const limpiarBusqueda = () => {
    setQInput("");
    setCodigoInput("");
    setAtributoPrimarioInput("");
    setAtributoSecundarioInput("");
    setAtributoTerciarioInput("");
    setSoloActivos(true);
    setPage(1);
    setAppliedFilters({ soloActivos: true, page: 1 });
  };

  const cambiarPagina = (nueva: number) => {
    setPage(nueva);
    setAppliedFilters((prev) => ({ ...prev, page: nueva }));
  };

  const abrirNuevoProducto = () => {
    setErrorProd(null);
    setFormProd(buildEmptyForm(categorias, listasPrecios));
    setModalProductoAbierto(true);
  };

  const abrirEditarProducto = (prod: CatalogoProductoDetalleDTO) => {
    setErrorProd(null);
    setFormProd(buildFormFromProduct(prod, listasPrecios));
    setModalProductoAbierto(true);
  };

  const categoriaSeleccionadaForm = categorias.find(
    (c) => c.id === formProd.categoriaId
  );
  const esquemaActivo = (
    categoriaSeleccionadaForm?.esquema_atributos ?? "GENERAL"
  ).toUpperCase();

  const handleGuardarProducto = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorProd(null);
    setGuardandoProd(true);

    try {
      const specs: Record<string, unknown> = {
        ...formProd.specsExtraOriginales,
      };
      const addSpec = (k: string, val: string) => {
        const clean = val.trim();
        if (clean) {
          specs[k] = clean;
        } else {
          delete specs[k];
        }
      };
      addSpec("tipo_sistema", formProd.tipoSistema);
      addSpec("normativa_grado", formProd.normativaGrado);
      addSpec("capacidad_trabajo", formProd.capacidadTrabajo);
      addSpec("velocidad_rpm", formProd.velocidadRpm);
      addSpec("entorno_uso", formProd.entornoUso);
      addSpec("anio_fabricacion", formProd.anioFabricacion);
      addSpec("dimension_trabajo", formProd.dimensionTrabajo);
      addSpec("presion_tension_max", formProd.presionTensionMax);
      addSpec("proteccion_ip", formProd.proteccionIp);
      addSpec("anclaje_montaje", formProd.anclajeMontaje);
      addSpec("tolerancia_ajuste", formProd.toleranciaAjuste);
      addSpec("eje_mandril", formProd.ejeMandril);
      addSpec("color", formProd.color);
      addSpec("material", formProd.material);
      addSpec("acabado", formProd.acabado);
      addSpec("capacidad_carga_kg", formProd.capacidadCargaKg);
      addSpec("notas_tecnicas", formProd.notasTecnicas);

      const preciosPayload = esAdmin
        ? Object.entries(formProd.preciosPorLista)
            .map(([listaPrecioId, vals]) => {
              const p = Number(vals.precioUsdConIgv);
              const pm = Number(vals.precioMinimoUsdConIgv || vals.precioUsdConIgv);
              if (!Number.isFinite(p) || p <= 0) return null;
              return {
                listaPrecioId,
                precioUsdConIgv: p,
                precioMinimoUsdConIgv: Number.isFinite(pm) && pm > 0 ? pm : p,
              };
            })
            .filter(
              (
                v
              ): v is {
                listaPrecioId: string;
                precioUsdConIgv: number;
                precioMinimoUsdConIgv: number;
              } => v !== null
            )
        : undefined;

      const urlsVideo = formProd.urlsVideoText
        .split(/\r?\n/)
        .map((s) => s.trim())
        .filter(Boolean)
        .slice(0, 4);

      const res = await guardarProductoAction({
        id: formProd.id,
        codigo: formProd.codigo.trim() ? formProd.codigo.trim() : null,
        codigoProveedor: formProd.codigoProveedor.trim() || null,
        codigoSunat: formProd.codigoSunat.trim() || "25172502",
        categoriaId: formProd.categoriaId,
        descripcion: formProd.descripcion.trim(),
        marca: formProd.marca.trim(),
        modelo: formProd.modelo.trim() || null,
        medidaBusqueda: formProd.medidaBusqueda.trim() || null,
        atributoPrimario: formProd.atributoPrimario.trim() || null,
        atributoSecundario: formProd.atributoSecundario.trim() || null,
        atributoTerciario: formProd.atributoTerciario.trim() || null,
        aplicacion: formProd.aplicacion.trim() || null,
        unidadMedidaSunat: formProd.unidadMedidaSunat.trim() || "NIU",
        pesoKg: Number(formProd.pesoKg || 0),
        cubicaje: Number(formProd.cubicaje || 0),
        monedaOrigen: formProd.monedaOrigen,
        afectoPercepcion: formProd.afectoPercepcion,
        perucompras: formProd.perucompras,
        especificaciones: specs,
        urlFoto: formProd.urlFoto.trim() || null,
        urlFichaTecnica: formProd.urlFichaTecnica.trim() || null,
        urlsVideo,
        publicadoPortal: formProd.publicadoPortal,
        activo: formProd.activo,
        empresaId: contextoInicial.empresa.id,
        precios: preciosPayload,
      });

      if (!res.ok) {
        setErrorProd(res.error.mensajeUsuario);
        return;
      }

      setMensajeOk(
        res.datos.esNuevo
          ? `Producto creado con codigo ${res.datos.codigo}.`
          : `Producto ${res.datos.codigo} actualizado correctamente.`
      );
      setModalProductoAbierto(false);
      await Promise.all([
        queryClient.invalidateQueries({
          queryKey: queryKeys.catalogoProductos(),
        }),
        queryClient.invalidateQueries({ queryKey: queryKeys.stockGlobal() }),
      ]);
    } finally {
      setGuardandoProd(false);
    }
  };

  const abrirModalExcel = () => {
    setArchivoExcel(null);
    setPreviewExcel(null);
    setCommitExcel(null);
    setErrorExcel(null);
    setModalExcelAbierto(true);
  };

  const enviarExcel = async (modo: "PREVIEW" | "COMMIT") => {
    if (!archivoExcel) {
      setErrorExcel("Seleccione un archivo .xlsx antes de continuar.");
      return;
    }
    setErrorExcel(null);
    setProcesandoExcel(true);
    try {
      const fd = new FormData();
      fd.append("file", archivoExcel);
      fd.append("modo", modo);
      fd.append("categoriaPorDefecto", categoriaExcel);

      const resp = await fetch("/api/excel/productos/importar", {
        method: "POST",
        body: fd,
      });
      const json = await resp.json();
      if (!resp.ok || !json.ok) {
        setErrorExcel(
          json?.error?.mensajeUsuario ??
            "No se pudo procesar el archivo Excel."
        );
        return;
      }

      if (modo === "PREVIEW") {
        setCommitExcel(null);
        setPreviewExcel(json.datos as PreviewExcelResponse);
      } else {
        setCommitExcel(json.datos as CommitExcelResponse);
        setMensajeOk(
          `Carga Excel completada: ${json.datos.insertados} creados, ${json.datos.actualizados} actualizados.`
        );
        await Promise.all([
          queryClient.invalidateQueries({
            queryKey: queryKeys.catalogoProductos(),
          }),
          queryClient.invalidateQueries({ queryKey: queryKeys.stockGlobal() }),
        ]);
      }
    } catch {
      setErrorExcel("Error de red al comunicarse con el importador Excel.");
    } finally {
      setProcesandoExcel(false);
    }
  };

  const columns: ColumnDef<CatalogoProductoDetalleDTO, unknown>[] = [
    {
      accessorKey: "codigo",
      header: "Codigo",
      cell: ({ row }) => (
        <div className="space-y-0.5">
          <span className="font-tabular font-bold text-[var(--text-primary)]">
            {row.original.codigo}
          </span>
          {row.original.codigo_proveedor ? (
            <div className="font-tabular text-[11px] text-[var(--text-secondary)]">
              Prov: {row.original.codigo_proveedor}
            </div>
          ) : null}
        </div>
      ),
    },
    {
      accessorKey: "descripcion",
      header: "Producto / Marca",
      cell: ({ row }) => (
        <div className="min-w-[220px] space-y-1">
          <p className="font-semibold text-[var(--text-primary)]">
            {row.original.descripcion}
          </p>
          <div className="flex flex-wrap items-center gap-1.5 text-xs text-[var(--text-secondary)]">
            <Badge variant="neutral">{row.original.categoria_codigo}</Badge>
            <span className="font-medium text-[var(--text-primary)]">
              {row.original.marca}
            </span>
            {row.original.modelo ? <span>{row.original.modelo}</span> : null}
          </div>
        </div>
      ),
    },
    {
      id: "medidas",
      header: "Especificaciones / Peso",
      cell: ({ row }) => (
        <div className="text-xs space-y-0.5">
          <p className="font-tabular font-semibold text-[var(--text-primary)]">
            {row.original.medida_busqueda ??
              ([
                row.original.atributo_primario,
                row.original.atributo_secundario,
                row.original.atributo_terciario,
              ]
                .filter(Boolean)
                .join("/") ||
                "-")}
          </p>
          <p className="font-tabular text-[var(--text-secondary)]">
            {row.original.peso_kg.toFixed(2)} kg |{" "}
            {row.original.cubicaje.toFixed(3)} m3
          </p>
        </div>
      ),
    },
    {
      accessorKey: "stockTotalDisponible",
      header: "Stock Disp.",
      cell: ({ row }) => (
        <Badge
          variant={row.original.stockTotalDisponible > 0 ? "success" : "warning"}
          className="font-tabular"
        >
          {row.original.stockTotalDisponible} und.
        </Badge>
      ),
    },
    ...(rol !== "ALMACENERO"
      ? [
          {
            id: "precios",
            header: "Precios USD",
            cell: ({ row }: { row: { original: CatalogoProductoDetalleDTO } }) =>
              row.original.precios.length > 0 ? (
                <div className="space-y-0.5 font-tabular text-xs">
                  {row.original.precios.slice(0, 3).map((pr) => (
                    <div key={pr.lista_precio_id}>
                      <span className="text-[var(--text-secondary)]">
                        {pr.lista_codigo}:{" "}
                      </span>
                      <span className="font-semibold text-[var(--text-primary)]">
                        ${pr.precio_usd_con_igv.toFixed(2)}
                      </span>
                    </div>
                  ))}
                </div>
              ) : (
                <span className="text-xs text-[var(--text-secondary)]">
                  Sin listas
                </span>
              ),
          } satisfies ColumnDef<CatalogoProductoDetalleDTO, unknown>,
        ]
      : []),
    {
      id: "estado",
      header: "Estado",
      cell: ({ row }) => (
        <div className="flex flex-col gap-1">
          <Badge variant={row.original.activo ? "success" : "danger"}>
            {row.original.activo ? "Activo" : "Inactivo"}
          </Badge>
          {row.original.publicado_portal ? (
            <Badge variant="steel">Portal B2B</Badge>
          ) : null}
        </div>
      ),
    },
    ...(puedeEditar
      ? [
          {
            id: "acciones",
            header: "Acciones",
            cell: ({
              row,
            }: {
              row: { original: CatalogoProductoDetalleDTO };
            }) => (
              <Button
                variant="outline"
                size="sm"
                onClick={() => abrirEditarProducto(row.original)}
              >
                <Edit3 className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Editar</span>
              </Button>
            ),
          } satisfies ColumnDef<CatalogoProductoDetalleDTO, unknown>,
        ]
      : []),
  ];

  const total = catalogo?.total ?? 0;
  const pageSize = catalogo?.pageSize ?? 30;
  const totalPaginas = Math.max(1, Math.ceil(total / pageSize));

  return (
    <div className="space-y-5">

      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wider text-[var(--brand-crimson)]">
            Almacen e Inventario
          </p>
          <h1 className="text-xl font-bold tracking-tight text-[var(--text-primary)] sm:text-2xl">
            Catalogo Maestro de Productos
          </h1>
          <p className="text-sm text-[var(--text-secondary)]">
            Busqueda multicriterio, ficha tecnica de maquinaria, herramientas y accesorios, y carga masiva desde Excel.
          </p>
        </div>

        {puedeEditar ? (
          <div className="flex flex-wrap gap-2">
            <a
              href="/api/catalogo/fichas-zip?tipo=con_logo"
              className="inline-flex min-h-10 items-center gap-1.5 rounded-[var(--radius-control)] border border-[var(--border-control)] bg-[var(--bg-surface)] px-3 text-xs font-semibold text-[var(--text-primary)] hover:bg-[var(--bg-muted)]"
            >
              <Download className="h-4 w-4" aria-hidden="true" />
              <span>ZIP Con Logo</span>
            </a>
            <a
              href="/api/catalogo/fichas-zip?tipo=sin_logo"
              className="inline-flex min-h-10 items-center gap-1.5 rounded-[var(--radius-control)] border border-[var(--border-control)] bg-[var(--bg-surface)] px-3 text-xs font-semibold text-[var(--text-primary)] hover:bg-[var(--bg-muted)]"
            >
              <Download className="h-4 w-4" aria-hidden="true" />
              <span>ZIP Sin Logo</span>
            </a>
            {esAdmin && fichasPendientes.length > 0 ? (
              <Button
                type="button"
                variant="outline"
                onClick={() => setModalFichasPendientes(true)}
                className="border-amber-500/60 bg-amber-50 text-amber-900 hover:bg-amber-100"
              >
                <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                <span>Fichas por Aprobar ({fichasPendientes.length})</span>
              </Button>
            ) : null}
            <Button variant="outline" onClick={abrirModalExcel}>
              <FileSpreadsheet className="h-4 w-4" aria-hidden="true" />
              <span>Carga Masiva Excel</span>
            </Button>
            {esAdmin ? (
              <Button variant="brand" onClick={abrirNuevoProducto}>
                <Plus className="h-4 w-4" aria-hidden="true" />
                <span>Nuevo Producto</span>
              </Button>
            ) : null}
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

      {/* 4 Modos de Busqueda */}
      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-base">Buscador del Catalogo</CardTitle>
          <CardDescription>
            Seleccione uno de los 4 modos de busqueda tecnica.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div
            role="tablist"
            aria-label="Modos de busqueda de productos"
            className="grid grid-cols-2 gap-1.5 sm:flex sm:flex-wrap"
          >
            {(
              [
                { id: "GENERAL", label: "1. General" },
                { id: "CODIGO", label: "2. Codigo Exacto" },
                { id: "CATEGORIA", label: "3. Categoria (Maquinaria / Herramientas)" },
                { id: "MEDIDAS", label: "4. Especificaciones (Capacidad / Voltaje / Serie)" },
              ] as const
            ).map((m) => (
              <button
                key={m.id}
                type="button"
                role="tab"
                aria-selected={modoBusqueda === m.id}
                onClick={() => setModoBusqueda(m.id)}
                className={cn(
                  "min-h-11 rounded-[var(--radius-control)] border px-3 py-2 text-xs font-semibold transition-colors cursor-pointer",
                  modoBusqueda === m.id
                    ? "border-[var(--brand-steel)] bg-[var(--brand-steel)] text-white"
                    : "border-[var(--border-subtle)] bg-[var(--bg-muted)] text-[var(--text-primary)] hover:bg-[var(--bg-subtle)]"
                )}
              >
                {m.label}
              </button>
            ))}
          </div>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              ejecutarBusqueda();
            }}
            className="flex flex-col gap-3 lg:flex-row lg:items-end"
          >
            {modoBusqueda === "GENERAL" ? (
              <div className="flex-1 space-y-1">
                <label
                  htmlFor="busq-general"
                  className="text-xs font-semibold text-[var(--text-secondary)]"
                >
                  Termino general (SKU, cod. proveedor, descripcion, marca, modelo o especificacion)
                </label>
                <Input
                  id="busq-general"
                  value={qInput}
                  onChange={(e) => setQInput(e.target.value)}
                  placeholder="Ej: 18V, 850W, BOSCH, 10000123..."
                />
              </div>
            ) : null}

            {modoBusqueda === "CODIGO" ? (
              <div className="flex-1 space-y-1">
                <label
                  htmlFor="busq-codigo"
                  className="text-xs font-semibold text-[var(--text-secondary)]"
                >
                  Codigo interno (8 digitos)
                </label>
                <Input
                  id="busq-codigo"
                  value={codigoInput}
                  onChange={(e) => setCodigoInput(e.target.value)}
                  placeholder="Ej: 10000001"
                  className="font-tabular"
                />
              </div>
            ) : null}

            {modoBusqueda === "CATEGORIA" ? (
              <div className="flex-1 space-y-1">
                <label
                  htmlFor="busq-categoria"
                  className="text-xs font-semibold text-[var(--text-secondary)]"
                >
                  Categoria / Linea de Producto
                </label>
                <Select
                  id="busq-categoria"
                  value={categoriaInput}
                  onChange={(e) => {
                    setCategoriaInput(e.target.value);
                  }}
                >
                  <option value="">Todas las categorias</option>
                  {categorias.length === 0 ? (
                    <>
                      <option value="MAQUINARIA">MAQUINARIA</option>
                      <option value="HERRAMIENTAS">HERRAMIENTAS</option>
                      <option value="ACCESORIOS">ACCESORIOS</option>
                    </>
                  ) : null}
                  {categorias.map((c) => (
                    <option key={c.id} value={c.codigo}>
                      {c.codigo} - {c.nombre}
                    </option>
                  ))}
                </Select>
              </div>
            ) : null}

            {modoBusqueda === "MEDIDAS" ? (
              <div className="grid flex-1 grid-cols-1 gap-3 sm:grid-cols-3">
                <div className="space-y-1">
                  <label
                    htmlFor="busq-attr-1"
                    className="text-xs font-semibold text-[var(--text-secondary)]"
                  >
                    Capacidad / Diametro
                  </label>
                  <Input
                    id="busq-attr-1"
                    value={atributoPrimarioInput}
                    onChange={(e) => setAtributoPrimarioInput(e.target.value)}
                    placeholder='Ej: 1/2", 4-1/2", 18V'
                  />
                </div>
                <div className="space-y-1">
                  <label
                    htmlFor="busq-attr-2"
                    className="text-xs font-semibold text-[var(--text-secondary)]"
                  >
                    Voltaje / Potencia
                  </label>
                  <Input
                    id="busq-attr-2"
                    value={atributoSecundarioInput}
                    onChange={(e) => setAtributoSecundarioInput(e.target.value)}
                    placeholder="Ej: 220V, 2200W, 850W"
                  />
                </div>
                <div className="space-y-1">
                  <label
                    htmlFor="busq-attr-3"
                    className="text-xs font-semibold text-[var(--text-secondary)]"
                  >
                    Serie / Linea
                  </label>
                  <Input
                    id="busq-attr-3"
                    value={atributoTerciarioInput}
                    onChange={(e) => setAtributoTerciarioInput(e.target.value)}
                    placeholder="Ej: PRO, HEAVY-DUTY, IND"
                  />
                </div>
              </div>
            ) : null}

            <div className="flex flex-wrap items-center gap-2">
              <label className="inline-flex min-h-11 items-center gap-2 rounded-[var(--radius-control)] border border-[var(--border-subtle)] bg-[var(--bg-muted)] px-3 text-xs font-medium text-[var(--text-primary)] cursor-pointer">
                <input
                  type="checkbox"
                  checked={soloActivos}
                  onChange={(e) => setSoloActivos(e.target.checked)}
                  className="h-4 w-4 accent-[var(--brand-crimson)]"
                />
                <span>Solo activos</span>
              </label>
              <Button type="submit" variant="primary" loading={isFetching}>
                <Search className="h-4 w-4" aria-hidden="true" />
                <span>Buscar</span>
              </Button>
              <Button
                type="button"
                variant="outline"
                onClick={limpiarBusqueda}
              >
                <RotateCcw className="h-4 w-4" aria-hidden="true" />
                <span>Limpiar</span>
              </Button>
            </div>
          </form>
        </CardContent>
      </Card>

      {/* Grilla / Tarjetas Moviles */}
      <ResponsiveDataGrid
        data={catalogo?.productos ?? []}
        columns={columns}
        getRowId={(r) => r.id}
        isLoading={isLoading}
        loadingLabel="Cargando catalogo de productos..."
        error={
          error || errorInicial
            ? {
                message:
                  error instanceof Error
                    ? error.message
                    : errorInicial ?? "Error al cargar el catalogo.",
                onRetry: () => refetch(),
              }
            : null
        }
        empty={{
          title: "No se encontraron productos",
          description:
            "Pruebe cambiando el modo de busqueda o limpiando los filtros aplicados.",
          actionLabel: "Limpiar filtros",
          onAction: limpiarBusqueda,
        }}
        renderMobileCard={(prod) => (
          <div className="space-y-3">
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <p className="font-tabular text-xs font-bold text-[var(--brand-steel)]">
                  SKU {prod.codigo}
                  {prod.codigo_proveedor ? ` | Prov: ${prod.codigo_proveedor}` : ""}
                </p>
                <h3 className="mt-0.5 text-sm font-bold text-[var(--text-primary)]">
                  {prod.descripcion}
                </h3>
              </div>
              <Badge
                variant={prod.stockTotalDisponible > 0 ? "success" : "warning"}
                className="font-tabular shrink-0"
              >
                {prod.stockTotalDisponible} und.
              </Badge>
            </div>

            <div className="flex flex-wrap items-center gap-1.5 text-xs">
              <Badge variant="neutral">{prod.categoria_codigo}</Badge>
              <span className="font-semibold text-[var(--text-primary)]">
                {prod.marca}
              </span>
              {prod.medida_busqueda ? (
                <span className="font-tabular text-[var(--text-secondary)]">
                  {prod.medida_busqueda}
                </span>
              ) : null}
              <Badge variant={prod.activo ? "success" : "danger"}>
                {prod.activo ? "Activo" : "Inactivo"}
              </Badge>
            </div>

            {rol !== "ALMACENERO" && prod.precios.length > 0 ? (
              <div className="grid grid-cols-3 gap-2 rounded-md bg-[var(--bg-muted)] p-2 font-tabular text-xs">
                {prod.precios.slice(0, 3).map((pr) => (
                  <div key={pr.lista_precio_id}>
                    <span className="block text-[10px] text-[var(--text-secondary)]">
                      {pr.lista_codigo}
                    </span>
                    <span className="font-bold text-[var(--text-primary)]">
                      ${pr.precio_usd_con_igv.toFixed(2)}
                    </span>
                  </div>
                ))}
              </div>
            ) : null}

            {puedeEditar ? (
              <div className="flex justify-end pt-1">
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => abrirEditarProducto(prod)}
                  className="w-full sm:w-auto"
                >
                  <Edit3 className="h-4 w-4" aria-hidden="true" />
                  <span>Editar Ficha Tecnica</span>
                </Button>
              </div>
            ) : null}
          </div>
        )}
      />

      {/* Paginacion */}
      {total > 0 ? (
        <div className="flex flex-col items-center justify-between gap-3 rounded-[var(--radius-surface)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-4 py-3 sm:flex-row">
          <p className="text-xs text-[var(--text-secondary)] font-tabular">
            Mostrando {(page - 1) * pageSize + 1} -{" "}
            {Math.min(page * pageSize, total)} de {total} productos
          </p>
          <div className="flex items-center gap-2">
            <Button
              variant="outline"
              size="sm"
              disabled={page <= 1 || isFetching}
              onClick={() => cambiarPagina(page - 1)}
            >
              <ChevronLeft className="h-4 w-4" aria-hidden="true" />
              <span>Anterior</span>
            </Button>
            <span className="font-tabular text-xs font-semibold text-[var(--text-primary)]">
              Pag. {page} / {totalPaginas}
            </span>
            <Button
              variant="outline"
              size="sm"
              disabled={page >= totalPaginas || isFetching}
              onClick={() => cambiarPagina(page + 1)}
            >
              <span>Siguiente</span>
              <ChevronRight className="h-4 w-4" aria-hidden="true" />
            </Button>
          </div>
        </div>
      ) : null}

      {/* Modal Carga Masiva Excel (PREVIEW -> COMMIT) */}
      <Dialog
        open={modalExcelAbierto}
        onClose={() => setModalExcelAbierto(false)}
        title="Carga Masiva de Productos desde Excel (.xlsx)"
        description="Paso 1: Previsualiza y valida las filas. Paso 2: Confirma la importacion."
        className="md:max-w-3xl"
      >
        <div className="space-y-4">
          {!esAdmin ? (
            <div className="rounded-md border border-[var(--status-warning-border)] bg-[var(--status-warning-bg)] p-3 text-xs text-[var(--status-warning-fg)]">
              Su rol ALMACENERO permite actualizar especificaciones tecnicas, peso,
              cubicaje y atributos de codigos existentes. La creacion de SKU nuevos
              es exclusiva de ADMIN.
            </div>
          ) : null}

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="space-y-1">
              <label
                htmlFor="excel-file"
                className="text-xs font-semibold text-[var(--text-secondary)]"
              >
                Archivo Excel (.xlsx, max 10 MB)
              </label>
              <Input
                id="excel-file"
                type="file"
                accept=".xlsx"
                onChange={(e) => {
                  const file = e.target.files?.[0] ?? null;
                  setArchivoExcel(file);
                  setPreviewExcel(null);
                  setCommitExcel(null);
                  setErrorExcel(null);
                }}
              />
            </div>

            <div className="space-y-1">
              <label
                htmlFor="excel-cat"
                className="text-xs font-semibold text-[var(--text-secondary)]"
              >
                Categoria por defecto (si falta columna)
              </label>
              <Select
                id="excel-cat"
                value={categoriaExcel}
                onChange={(e) => setCategoriaExcel(e.target.value)}
              >
                {categorias.map((c) => (
                  <option key={c.id} value={c.codigo}>
                    {c.codigo} - {c.nombre}
                  </option>
                ))}
              </Select>
            </div>
          </div>

          <div className="rounded-md border border-[var(--border-subtle)] bg-[var(--bg-muted)] p-3 text-xs text-[var(--text-secondary)]">
            Columnas reconocidas: <strong>codigo</strong> (opcional, 8 digitos),{" "}
            <strong>descripcion</strong>, <strong>marca</strong>,{" "}
            <strong>categoria</strong>, <strong>modelo</strong>,{" "}
            <strong>medida_busqueda</strong> (especificacion),{" "}
            <strong>atributo_primario</strong> (capacidad/diametro),{" "}
            <strong>atributo_secundario</strong> (voltaje/potencia),{" "}
            <strong>atributo_terciario</strong> (serie/linea),{" "}
            <strong>peso_kg</strong>, <strong>cubicaje</strong>,{" "}
            <strong>precio_contado_usd</strong>,{" "}
            <strong>precio_ferreterias_usd</strong>,{" "}
            <strong>precio_contratistas_usd</strong>.
          </div>

          {errorExcel ? (
            <div
              role="alert"
              className="rounded-md border border-[var(--status-danger-border)] bg-[var(--status-danger-bg)] p-3 text-xs font-medium text-[var(--status-danger-fg)]"
            >
              {errorExcel}
            </div>
          ) : null}

          <div className="flex flex-wrap items-center gap-2">
            <a
              href="/api/excel/productos/plantilla"
              download="plantilla-productos-ferremax.xlsx"
              className="inline-flex min-h-11 items-center gap-2 rounded-[var(--radius-control)] border border-[var(--border-control)] bg-[var(--bg-surface)] px-3.5 py-2 text-xs font-semibold text-[var(--text-primary)] hover:bg-[var(--bg-muted)]"
            >
              <Download className="h-4 w-4" aria-hidden="true" />
              <span>Descargar Plantilla .xlsx</span>
            </a>

            <Button
              variant="primary"
              onClick={() => enviarExcel("PREVIEW")}
              loading={procesandoExcel}
              disabled={!archivoExcel}
            >
              <Upload className="h-4 w-4" aria-hidden="true" />
              <span>1. Validar y Previsualizar</span>
            </Button>

            {previewExcel ? (
              <Button
                variant="brand"
                onClick={() => enviarExcel("COMMIT")}
                loading={procesandoExcel}
                disabled={previewExcel.validas === 0}
              >
                <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                <span>
                  2. Confirmar Importacion ({previewExcel.validas} filas)
                </span>
              </Button>
            ) : null}
          </div>

          {previewExcel ? (
            <div className="space-y-3 border-t border-[var(--border-subtle)] pt-3">
              <div className="flex flex-wrap gap-2">
                <Badge variant="neutral" className="font-tabular">
                  Total: {previewExcel.totalFilas}
                </Badge>
                <Badge variant="success" className="font-tabular">
                  Validas: {previewExcel.validas}
                </Badge>
                <Badge
                  variant={previewExcel.conErrores > 0 ? "danger" : "neutral"}
                  className="font-tabular"
                >
                  Errores: {previewExcel.conErrores}
                </Badge>
              </div>

              <div className="max-h-64 overflow-auto rounded-md border border-[var(--border-subtle)]">
                <table className="w-full text-left text-xs">
                  <thead className="sticky top-0 bg-[var(--bg-muted)] text-[var(--text-secondary)]">
                    <tr>
                      <th className="px-2.5 py-2">Fila</th>
                      <th className="px-2.5 py-2">Estado</th>
                      <th className="px-2.5 py-2">Accion</th>
                      <th className="px-2.5 py-2">Codigo</th>
                      <th className="px-2.5 py-2">Detalle / Errores</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--border-subtle)]">
                    {previewExcel.filas.map((f) => (
                      <tr key={f.fila}>
                        <td className="px-2.5 py-2 font-tabular">{f.fila}</td>
                        <td className="px-2.5 py-2">
                          <Badge
                            variant={
                              f.estado === "VALIDA" ? "success" : "danger"
                            }
                          >
                            {f.estado}
                          </Badge>
                        </td>
                        <td className="px-2.5 py-2 font-semibold">
                          {f.accion}
                        </td>
                        <td className="px-2.5 py-2 font-tabular">
                          {f.codigoGenerado ?? "-"}
                        </td>
                        <td className="px-2.5 py-2">
                          {f.estado === "VALIDA" ? (
                            <span>
                              {f.datos?.descripcion} ({f.datos?.marca})
                            </span>
                          ) : (
                            <span className="text-[var(--status-danger-fg)]">
                              {f.errores.join(" | ")}
                            </span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          ) : null}

          {commitExcel ? (
            <div className="rounded-md border border-[var(--status-success-border)] bg-[var(--status-success-bg)] p-3 text-xs text-[var(--status-success-fg)] space-y-1">
              <p className="font-bold">
                Importacion ejecutada: {commitExcel.insertados} insertados,{" "}
                {commitExcel.actualizados} actualizados, {commitExcel.conErrores}{" "}
                omitidos con error.
              </p>
              {commitExcel.errores.length > 0 ? (
                <ul className="list-disc pl-4">
                  {commitExcel.errores.slice(0, 10).map((err, i) => (
                    <li key={i}>
                      Fila {err.fila}: {err.mensaje}
                    </li>
                  ))}
                </ul>
              ) : null}
            </div>
          ) : null}
        </div>
      </Dialog>

      {/* Modal Crear / Editar Producto (~30 atributos tecnicos) */}
      <Dialog
        open={modalProductoAbierto}
        onClose={() => setModalProductoAbierto(false)}
        title={
          formProd.id
            ? `Editar Producto ${formProd.codigo}`
            : "Nuevo Producto en Catalogo"
        }
        description="Codigo interno de 8 digitos autogenerado si se deja en blanco."
        className="md:max-w-4xl"
      >
        <form onSubmit={handleGuardarProducto} className="space-y-5">
          {errorProd ? (
            <div
              role="alert"
              className="rounded-md border border-[var(--status-danger-border)] bg-[var(--status-danger-bg)] p-3 text-xs font-medium text-[var(--status-danger-fg)]"
            >
              {errorProd}
            </div>
          ) : null}

          {/* Seccion 1: Identificacion */}
          <fieldset className="space-y-3 rounded-md border border-[var(--border-subtle)] p-3.5">
            <legend className="px-1.5 text-xs font-bold uppercase tracking-wider text-[var(--brand-steel)]">
              1. Identificacion y Catalogo
            </legend>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <div className="space-y-1">
                <label className="text-xs font-semibold text-[var(--text-secondary)]">
                  Codigo 8 digitos (auto)
                </label>
                <Input
                  value={formProd.codigo}
                  onChange={(e) =>
                    setFormProd((p) => ({ ...p, codigo: e.target.value }))
                  }
                  disabled={!esAdmin || Boolean(formProd.id)}
                  placeholder="Autogenerado"
                  className="font-tabular"
                />
              </div>
              <div className="space-y-1">
                <label className="text-xs font-semibold text-[var(--text-secondary)]">
                  Codigo Proveedor
                </label>
                <Input
                  value={formProd.codigoProveedor}
                  disabled={!esAdmin}
                  onChange={(e) =>
                    setFormProd((p) => ({
                      ...p,
                      codigoProveedor: e.target.value,
                    }))
                  }
                />
              </div>
              <div className="space-y-1">
                <label className="text-xs font-semibold text-[var(--text-secondary)]">
                  Codigo SUNAT
                </label>
                <Input
                  value={formProd.codigoSunat}
                  disabled={!esAdmin}
                  onChange={(e) =>
                    setFormProd((p) => ({ ...p, codigoSunat: e.target.value }))
                  }
                  className="font-tabular"
                />
              </div>
              <div className="space-y-1">
                <label className="text-xs font-semibold text-[var(--text-secondary)]">
                  Categoria *
                </label>
                <Select
                  value={formProd.categoriaId}
                  disabled={!esAdmin}
                  onChange={(e) =>
                    setFormProd((p) => ({ ...p, categoriaId: e.target.value }))
                  }
                >
                  {categorias.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.codigo} - {c.nombre}
                    </option>
                  ))}
                </Select>
              </div>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <div className="sm:col-span-2 space-y-1">
                <label className="text-xs font-semibold text-[var(--text-secondary)]">
                  Descripcion Comercial *
                </label>
                <Input
                  required
                  disabled={!esAdmin}
                  value={formProd.descripcion}
                  onChange={(e) =>
                    setFormProd((p) => ({ ...p, descripcion: e.target.value }))
                  }
                  placeholder='TALADRO PERCUTOR 1/2" 850W INDUSTRIAL'
                />
              </div>
              <div className="space-y-1">
                <label className="text-xs font-semibold text-[var(--text-secondary)]">
                  Marca *
                </label>
                <Input
                  required
                  disabled={!esAdmin}
                  value={formProd.marca}
                  onChange={(e) =>
                    setFormProd((p) => ({ ...p, marca: e.target.value }))
                  }
                />
              </div>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <div className="space-y-1">
                <label className="text-xs font-semibold text-[var(--text-secondary)]">
                  Modelo / Diseno
                </label>
                <Input
                  disabled={!esAdmin}
                  value={formProd.modelo}
                  onChange={(e) =>
                    setFormProd((p) => ({ ...p, modelo: e.target.value }))
                  }
                />
              </div>
              <div className="space-y-1">
                <label className="text-xs font-semibold text-[var(--text-secondary)]">
                  Aplicacion / Posicion
                </label>
                <Input
                  value={formProd.aplicacion}
                  onChange={(e) =>
                    setFormProd((p) => ({ ...p, aplicacion: e.target.value }))
                  }
                  placeholder="CONSTRUCCION / MINERIA / TALLER"
                />
              </div>
              <div className="space-y-1">
                <label className="text-xs font-semibold text-[var(--text-secondary)]">
                  Unidad SUNAT
                </label>
                <Input
                  disabled={!esAdmin}
                  value={formProd.unidadMedidaSunat}
                  onChange={(e) =>
                    setFormProd((p) => ({
                      ...p,
                      unidadMedidaSunat: e.target.value,
                    }))
                  }
                />
              </div>
            </div>
          </fieldset>

          {/* Seccion 2: Medidas, Logistica y Fiscal */}
          <fieldset className="space-y-3 rounded-md border border-[var(--border-subtle)] p-3.5">
            <legend className="px-1.5 text-xs font-bold uppercase tracking-wider text-[var(--brand-steel)]">
              2. Especificaciones, Peso, Cubicaje y Tributacion
            </legend>
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              <div className="col-span-2 sm:col-span-1 space-y-1">
                <label className="text-xs font-semibold text-[var(--text-secondary)]">
                  Especificacion Busqueda
                </label>
                <Input
                  value={formProd.medidaBusqueda}
                  onChange={(e) =>
                    setFormProd((p) => ({
                      ...p,
                      medidaBusqueda: e.target.value,
                    }))
                  }
                  placeholder='18V 1/2" 850W'
                />
              </div>
              <div className="space-y-1">
                <label className="text-xs font-semibold text-[var(--text-secondary)]">
                  Capacidad / Diametro (Atrib. 1)
                </label>
                <Input
                  value={formProd.atributoPrimario}
                  onChange={(e) =>
                    setFormProd((p) => ({
                      ...p,
                      atributoPrimario: e.target.value,
                    }))
                  }
                  placeholder='1/2"'
                />
              </div>
              <div className="space-y-1">
                <label className="text-xs font-semibold text-[var(--text-secondary)]">
                  Voltaje / Potencia (Atrib. 2)
                </label>
                <Input
                  value={formProd.atributoSecundario}
                  onChange={(e) =>
                    setFormProd((p) => ({
                      ...p,
                      atributoSecundario: e.target.value,
                    }))
                  }
                  placeholder="850W / 220V"
                />
              </div>
              <div className="space-y-1">
                <label className="text-xs font-semibold text-[var(--text-secondary)]">
                  Serie / Linea (Atrib. 3)
                </label>
                <Input
                  value={formProd.atributoTerciario}
                  onChange={(e) =>
                    setFormProd((p) => ({
                      ...p,
                      atributoTerciario: e.target.value,
                    }))
                  }
                  placeholder="PRO-LINE"
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
              <div className="space-y-1">
                <label className="text-xs font-semibold text-[var(--text-secondary)]">
                  Peso Unitario (kg)
                </label>
                <Input
                  type="number"
                  step="0.01"
                  min="0"
                  value={formProd.pesoKg}
                  onChange={(e) =>
                    setFormProd((p) => ({ ...p, pesoKg: e.target.value }))
                  }
                  className="font-tabular"
                />
              </div>
              <div className="space-y-1">
                <label className="text-xs font-semibold text-[var(--text-secondary)]">
                  Cubicaje (m3)
                </label>
                <Input
                  type="number"
                  step="0.001"
                  min="0"
                  value={formProd.cubicaje}
                  onChange={(e) =>
                    setFormProd((p) => ({ ...p, cubicaje: e.target.value }))
                  }
                  className="font-tabular"
                />
              </div>
              <div className="space-y-1">
                <label className="text-xs font-semibold text-[var(--text-secondary)]">
                  Moneda Origen
                </label>
                <Select
                  disabled={!esAdmin}
                  value={formProd.monedaOrigen}
                  onChange={(e) =>
                    setFormProd((p) => ({
                      ...p,
                      monedaOrigen: e.target.value as "USD" | "PEN",
                    }))
                  }
                >
                  <option value="USD">USD</option>
                  <option value="PEN">PEN</option>
                </Select>
              </div>
            </div>

            {esAdmin ? (
              <div className="flex flex-wrap gap-4 pt-1 text-xs font-medium">
                <label className="inline-flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={formProd.afectoPercepcion}
                    onChange={(e) =>
                      setFormProd((p) => ({
                        ...p,
                        afectoPercepcion: e.target.checked,
                      }))
                    }
                    className="h-4 w-4 accent-[var(--brand-crimson)]"
                  />
                  <span>Afecto a Percepcion</span>
                </label>
                <label className="inline-flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={formProd.perucompras}
                    onChange={(e) =>
                      setFormProd((p) => ({
                        ...p,
                        perucompras: e.target.checked,
                      }))
                    }
                    className="h-4 w-4 accent-[var(--brand-crimson)]"
                  />
                  <span>PeruCompras</span>
                </label>
                <label className="inline-flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={formProd.publicadoPortal}
                    onChange={(e) =>
                      setFormProd((p) => ({
                        ...p,
                        publicadoPortal: e.target.checked,
                      }))
                    }
                    className="h-4 w-4 accent-[var(--brand-crimson)]"
                  />
                  <span>Publicado en Portal B2B</span>
                </label>
                <label className="inline-flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={formProd.activo}
                    onChange={(e) =>
                      setFormProd((p) => ({ ...p, activo: e.target.checked }))
                    }
                    className="h-4 w-4 accent-[var(--brand-crimson)]"
                  />
                  <span>Producto Activo</span>
                </label>
              </div>
            ) : null}
          </fieldset>

          {/* Seccion 3: Especificaciones Tecnicas JSONB */}
          <fieldset className="space-y-3 rounded-md border border-[var(--border-subtle)] p-3.5">
            <legend className="px-1.5 text-xs font-bold uppercase tracking-wider text-[var(--brand-steel)]">
              3. Especificaciones Tecnicas JSONB ({esquemaActivo})
            </legend>

            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
              <div className="space-y-1">
                <label className="text-xs font-semibold text-[var(--text-secondary)]">
                  Tipo / Sistema / Motor
                </label>
                <Input
                  value={formProd.tipoSistema}
                  onChange={(e) =>
                    setFormProd((p) => ({ ...p, tipoSistema: e.target.value }))
                  }
                  placeholder="BRUSHLESS / INDUCCION"
                />
              </div>
              <div className="space-y-1">
                <label className="text-xs font-semibold text-[var(--text-secondary)]">
                  Grado / Normativa
                </label>
                <Input
                  value={formProd.normativaGrado}
                  onChange={(e) =>
                    setFormProd((p) => ({ ...p, normativaGrado: e.target.value }))
                  }
                  placeholder="CE / ISO 9001"
                />
              </div>
              <div className="space-y-1">
                <label className="text-xs font-semibold text-[var(--text-secondary)]">
                  Capacidad / Potencia
                </label>
                <Input
                  value={formProd.capacidadTrabajo}
                  onChange={(e) =>
                    setFormProd((p) => ({
                      ...p,
                      capacidadTrabajo: e.target.value,
                    }))
                  }
                  placeholder="65 Nm / 2400W"
                />
              </div>
              <div className="space-y-1">
                <label className="text-xs font-semibold text-[var(--text-secondary)]">
                  RPM / Velocidad
                </label>
                <Input
                  value={formProd.velocidadRpm}
                  onChange={(e) =>
                    setFormProd((p) => ({
                      ...p,
                      velocidadRpm: e.target.value,
                    }))
                  }
                  placeholder="0-2800 RPM"
                />
              </div>
              <div className="space-y-1">
                <label className="text-xs font-semibold text-[var(--text-secondary)]">
                  Entorno de Uso
                </label>
                <Input
                  value={formProd.entornoUso}
                  onChange={(e) =>
                    setFormProd((p) => ({ ...p, entornoUso: e.target.value }))
                  }
                  placeholder="TALLER / OBRA / MINERIA"
                />
              </div>
              <div className="space-y-1">
                <label className="text-xs font-semibold text-[var(--text-secondary)]">
                  Anio Fabricacion
                </label>
                <Input
                  value={formProd.anioFabricacion}
                  onChange={(e) =>
                    setFormProd((p) => ({
                      ...p,
                      anioFabricacion: e.target.value,
                    }))
                  }
                  placeholder="2026"
                />
              </div>
              <div className="space-y-1">
                <label className="text-xs font-semibold text-[var(--text-secondary)]">
                  Dimension de Trabajo
                </label>
                <Input
                  value={formProd.dimensionTrabajo}
                  onChange={(e) =>
                    setFormProd((p) => ({
                      ...p,
                      dimensionTrabajo: e.target.value,
                    }))
                  }
                  placeholder="230 mm / 26 mm"
                />
              </div>
              <div className="space-y-1">
                <label className="text-xs font-semibold text-[var(--text-secondary)]">
                  Presion / Tension Max
                </label>
                <Input
                  value={formProd.presionTensionMax}
                  onChange={(e) =>
                    setFormProd((p) => ({
                      ...p,
                      presionTensionMax: e.target.value,
                    }))
                  }
                  placeholder="120 PSI / 220V"
                />
              </div>
              <div className="space-y-1">
                <label className="text-xs font-semibold text-[var(--text-secondary)]">
                  Proteccion / Aislamiento
                </label>
                <Input
                  value={formProd.proteccionIp}
                  onChange={(e) =>
                    setFormProd((p) => ({
                      ...p,
                      proteccionIp: e.target.value,
                    }))
                  }
                  placeholder="IP54 / CLASE II"
                />
              </div>
              <div className="space-y-1">
                <label className="text-xs font-semibold text-[var(--text-secondary)]">
                  Anclaje / Montaje
                </label>
                <Input
                  value={formProd.anclajeMontaje}
                  onChange={(e) =>
                    setFormProd((p) => ({
                      ...p,
                      anclajeMontaje: e.target.value,
                    }))
                  }
                  placeholder="SDS-PLUS / M14"
                />
              </div>
              <div className="space-y-1">
                <label className="text-xs font-semibold text-[var(--text-secondary)]">
                  Tolerancia / Ajuste
                </label>
                <Input
                  value={formProd.toleranciaAjuste}
                  onChange={(e) =>
                    setFormProd((p) => ({
                      ...p,
                      toleranciaAjuste: e.target.value,
                    }))
                  }
                  placeholder="+/- 0.5 mm"
                />
              </div>
              <div className="space-y-1">
                <label className="text-xs font-semibold text-[var(--text-secondary)]">
                  Eje / Mandril
                </label>
                <Input
                  value={formProd.ejeMandril}
                  onChange={(e) =>
                    setFormProd((p) => ({
                      ...p,
                      ejeMandril: e.target.value,
                    }))
                  }
                  placeholder='13 mm (1/2")'
                />
              </div>
              <div className="space-y-1">
                <label className="text-xs font-semibold text-[var(--text-secondary)]">
                  Color
                </label>
                <Input
                  value={formProd.color}
                  onChange={(e) =>
                    setFormProd((p) => ({ ...p, color: e.target.value }))
                  }
                />
              </div>
              <div className="space-y-1">
                <label className="text-xs font-semibold text-[var(--text-secondary)]">
                  Material
                </label>
                <Input
                  value={formProd.material}
                  onChange={(e) =>
                    setFormProd((p) => ({ ...p, material: e.target.value }))
                  }
                  placeholder="ACERO FORJADO / POLIAMIDA"
                />
              </div>
              <div className="space-y-1">
                <label className="text-xs font-semibold text-[var(--text-secondary)]">
                  Acabado
                </label>
                <Input
                  value={formProd.acabado}
                  onChange={(e) =>
                    setFormProd((p) => ({ ...p, acabado: e.target.value }))
                  }
                />
              </div>
              <div className="space-y-1">
                <label className="text-xs font-semibold text-[var(--text-secondary)]">
                  Capacidad Carga (kg)
                </label>
                <Input
                  value={formProd.capacidadCargaKg}
                  onChange={(e) =>
                    setFormProd((p) => ({
                      ...p,
                      capacidadCargaKg: e.target.value,
                    }))
                  }
                />
              </div>
            </div>

            <div className="space-y-1">
              <label className="text-xs font-semibold text-[var(--text-secondary)]">
                Notas Tecnicas Adicionales
              </label>
              <Input
                value={formProd.notasTecnicas}
                onChange={(e) =>
                  setFormProd((p) => ({ ...p, notasTecnicas: e.target.value }))
                }
              />
            </div>
          </fieldset>

          {/* Seccion 4: Multimedia */}
          <fieldset className="space-y-3 rounded-md border border-[var(--border-subtle)] p-3.5">
            <legend className="px-1.5 text-xs font-bold uppercase tracking-wider text-[var(--brand-steel)]">
              4. Multimedia y Documentacion
            </legend>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="space-y-1">
                <label className="text-xs font-semibold text-[var(--text-secondary)]">
                  URL Foto Principal
                </label>
                <Input
                  value={formProd.urlFoto}
                  onChange={(e) =>
                    setFormProd((p) => ({ ...p, urlFoto: e.target.value }))
                  }
                  placeholder="https://..."
                />
              </div>
              <div className="space-y-1">
                <label className="text-xs font-semibold text-[var(--text-secondary)]">
                  URL Ficha Tecnica (PDF)
                </label>
                <Input
                  value={formProd.urlFichaTecnica}
                  onChange={(e) =>
                    setFormProd((p) => ({
                      ...p,
                      urlFichaTecnica: e.target.value,
                    }))
                  }
                  placeholder="https://..."
                />
              </div>
            </div>
            {esAdmin ? (
              <div className="space-y-1">
                <label className="text-xs font-semibold text-[var(--text-secondary)]">
                  URLs de Video (una por linea, max 4)
                </label>
                <textarea
                  rows={2}
                  value={formProd.urlsVideoText}
                  onChange={(e) =>
                    setFormProd((p) => ({
                      ...p,
                      urlsVideoText: e.target.value,
                    }))
                  }
                  className="w-full rounded-[var(--radius-control)] border border-[var(--border-control)] bg-[var(--bg-surface)] px-3 py-2 text-sm text-[var(--text-primary)]"
                />
              </div>
            ) : null}
          </fieldset>

          {/* Seccion 5: Listas de Precios (solo ADMIN) */}
          {esAdmin && listasPrecios.length > 0 ? (
            <fieldset className="space-y-3 rounded-md border border-[var(--border-subtle)] p-3.5">
              <legend className="px-1.5 text-xs font-bold uppercase tracking-wider text-[var(--brand-crimson)]">
                5. Precios por Lista (USD con IGV)
              </legend>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                {listasPrecios.map((lp) => (
                  <div
                    key={lp.id}
                    className="space-y-2 rounded-md bg-[var(--bg-muted)] p-3"
                  >
                    <p className="text-xs font-bold text-[var(--text-primary)]">
                      {lp.nombre} ({lp.codigo})
                    </p>
                    <div className="space-y-1">
                      <label className="text-[11px] text-[var(--text-secondary)]">
                        Precio Lista USD
                      </label>
                      <Input
                        type="number"
                        step="0.01"
                        min="0"
                        className="font-tabular"
                        value={
                          formProd.preciosPorLista[lp.id]?.precioUsdConIgv ?? ""
                        }
                        onChange={(e) =>
                          setFormProd((p) => ({
                            ...p,
                            preciosPorLista: {
                              ...p.preciosPorLista,
                              [lp.id]: {
                                precioUsdConIgv: e.target.value,
                                precioMinimoUsdConIgv:
                                  p.preciosPorLista[lp.id]
                                    ?.precioMinimoUsdConIgv ?? "",
                              },
                            },
                          }))
                        }
                      />
                    </div>
                    <div className="space-y-1">
                      <label className="text-[11px] text-[var(--text-secondary)]">
                        Precio Minimo USD
                      </label>
                      <Input
                        type="number"
                        step="0.01"
                        min="0"
                        className="font-tabular"
                        value={
                          formProd.preciosPorLista[lp.id]
                            ?.precioMinimoUsdConIgv ?? ""
                        }
                        onChange={(e) =>
                          setFormProd((p) => ({
                            ...p,
                            preciosPorLista: {
                              ...p.preciosPorLista,
                              [lp.id]: {
                                precioUsdConIgv:
                                  p.preciosPorLista[lp.id]?.precioUsdConIgv ??
                                  "",
                                precioMinimoUsdConIgv: e.target.value,
                              },
                            },
                          }))
                        }
                      />
                    </div>
                  </div>
                ))}
              </div>
            </fieldset>
          ) : null}

          <div className="flex flex-wrap justify-end gap-2 pt-2">
            <Button
              type="button"
              variant="outline"
              onClick={() => setModalProductoAbierto(false)}
            >
              Cancelar
            </Button>
            <Button type="submit" variant="brand" loading={guardandoProd}>
              {formProd.id ? "Guardar Cambios" : "Crear Producto"}
            </Button>
          </div>
        </form>
      </Dialog>

      <Dialog
        open={modalFichasPendientes}
        onClose={() => setModalFichasPendientes(false)}
        title={`Fichas Multimedia por Aprobar (${fichasPendientes.length})`}
        description="Revisa las fichas enviadas desde Estudio Multimedia antes de publicarlas en el catalogo."
        className="md:max-w-3xl"
      >
        <div className="max-h-[65vh] space-y-3 overflow-y-auto pr-1">
          {fichasPendientes.length === 0 ? (
            <p className="py-6 text-center text-sm text-[var(--text-secondary)]">
              No hay fichas pendientes de aprobacion.
            </p>
          ) : (
            fichasPendientes.map((f) => (
              <div
                key={f.id}
                className="flex flex-col gap-3 rounded-[var(--radius-control)] border border-[var(--border-subtle)] bg-[var(--bg-muted)] p-3 sm:flex-row sm:items-center sm:justify-between"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <img
                    src={f.url_publica}
                    alt={`Vista previa ${f.codigo_sku}`}
                    className="h-16 w-16 shrink-0 rounded border border-[var(--border-subtle)] bg-white object-contain"
                  />
                  <div className="min-w-0 space-y-0.5 text-xs">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="font-tabular font-bold text-[var(--text-primary)]">
                        SKU {f.codigo_sku}
                      </span>
                      <Badge variant="steel">
                        {f.tipo_archivo === "ficha_tecnica_sin_logo"
                          ? "SIN LOGO"
                          : f.tipo_archivo === "ficha_tecnica"
                            ? "CON LOGO"
                            : "FOTO"}
                      </Badge>
                    </div>
                    <p className="truncate font-medium text-[var(--text-primary)]">
                      {f.producto_descripcion}
                    </p>
                    <a
                      href={f.url_publica}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-block text-[11px] font-semibold text-[var(--brand-primary)] underline"
                    >
                      Ver imagen completa
                    </a>
                  </div>
                </div>

                <div className="flex shrink-0 items-center gap-2">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={procesandoFichaId === f.id}
                    onClick={async () => {
                      setProcesandoFichaId(f.id);
                      try {
                        await resolverFichaMultimediaPendienteAction({
                          id: f.id,
                          accion: "RECHAZAR",
                        });
                        await recargarFichasPendientes();
                      } finally {
                        setProcesandoFichaId(null);
                      }
                    }}
                    className="text-xs text-[var(--status-danger-fg)]"
                  >
                    Rechazar
                  </Button>
                  <Button
                    type="button"
                    variant="brand"
                    size="sm"
                    loading={procesandoFichaId === f.id}
                    onClick={async () => {
                      setProcesandoFichaId(f.id);
                      try {
                        await resolverFichaMultimediaPendienteAction({
                          id: f.id,
                          accion: "APROBAR",
                        });
                        await Promise.all([
                          recargarFichasPendientes(),
                          queryClient.invalidateQueries({
                            queryKey: ["catalogo-productos"],
                          }),
                        ]);
                      } finally {
                        setProcesandoFichaId(null);
                      }
                    }}
                    className="text-xs"
                  >
                    Aprobar y Publicar
                  </Button>
                </div>
              </div>
            ))
          )}
        </div>
      </Dialog>
    </div>
  );
}
