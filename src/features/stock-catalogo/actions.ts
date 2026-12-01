"use server";

import { crearClienteSupabaseServer } from "@/server/db/supabase-server";
import { obtenerClienteSupabaseAdmin } from "@/server/db/supabase-admin";
import { requerirSesion } from "@/server/security/sesion-actual";
import { CACHE_TAGS, invalidarTagsCache } from "@/server/cache/vercel-cache";
import { UuidSchema } from "@/lib/validaciones/comunes";
import {
  AlmacenDTOSchema,
  asegurarSinClavesSensibles,
  sanitizarImportacionPorRol,
  sanitizarStockPorRol,
  type AlmacenDTO,
} from "@/server/security/redact";
import {
  BuscarStockGlobalSchema,
  GuardarProductoSchema,
  ListarCatalogoProductosSchema,
  type GuardarProductoInput,
  type ListarCatalogoProductosInput,
} from "@/lib/validaciones/stock-catalogo";
import {
  exito,
  fallo,
  mapearErrorPostgres,
  type Resultado,
} from "@/lib/resultado";

function limpiarTokenFiltro(raw: string): string {
  return raw.replace(/[%(),]/g, " ").trim();
}

function normalizarMedidaCompacta(raw: string): string {
  return raw.replace(/[^0-9A-Za-z.]/g, "").toUpperCase();
}

async function generarCodigoProducto8Digitos(
  categoriaId: string
): Promise<string> {
  const admin = obtenerClienteSupabaseAdmin();
  const { data: cat } = await admin
    .from("categorias")
    .select("prefijo_correlativo")
    .eq("id", categoriaId)
    .single();

  const prefijo =
    (cat?.prefijo_correlativo as string | undefined)?.trim() || "10";

  const { data: ultimo } = await admin
    .from("productos")
    .select("codigo")
    .like("codigo", `${prefijo}%`)
    .order("codigo", { ascending: false })
    .limit(1)
    .maybeSingle();

  let siguienteNum = 1;
  if (ultimo?.codigo && typeof ultimo.codigo === "string") {
    const sufijo = ultimo.codigo.slice(prefijo.length);
    const parsed = Number.parseInt(sufijo, 10);
    if (Number.isFinite(parsed) && parsed >= 0) {
      siguienteNum = parsed + 1;
    }
  }

  const longitudSufijo = Math.max(1, 8 - prefijo.length);
  return `${prefijo}${String(siguienteNum).padStart(longitudSufijo, "0")}`;
}

export interface PrecioProductoDTO {
  lista_precio_id: string;
  lista_codigo: string;
  lista_nombre: string;
  orden_visual: number;
  precio_usd_con_igv: number;
  precio_minimo_usd_con_igv: number;
}

export interface ZonaStockItemDTO {
  almacen_id: string;
  zona_id: string;
  codigo_zona: string;
  pasillo: string | null;
  nivel: string | null;
  es_zona_defecto: boolean;
  cantidad_fisica: number;
  cantidad_reservada: number;
  cantidad_disponible: number;
}

export interface ViajandoProductoDTO {
  importacion_id: string;
  codigo_carpeta: string;
  almacen_destino_id: string;
  fecha_arribo_estimada: string;
  estado: string;
  cantidad: number;
  certificado_homologacion_nro: string | null;
}

export interface ProductoStockGlobalDTO {
  id: string;
  codigo: string;
  codigo_proveedor: string | null;
  descripcion: string;
  marca: string;
  modelo: string | null;
  medida_busqueda: string | null;
  atributo_primario: string | null;
  atributo_secundario: string | null;
  atributo_terciario: string | null;
  aplicacion: string | null;
  peso_kg: number;
  cubicaje: number;
  categoria_id: string;
  categoria_codigo: string;
  categoria_nombre: string;
  esquema_atributos: string;
  especificaciones: Record<string, unknown>;
  url_foto: string | null;
  url_ficha_tecnica: string | null;
  url_ficha_tecnica_sin_logo: string | null;
  urls_video: string[];
  stockTotalDisponible: number;
  stockTotalFisico: number;
  stockPorAlmacen: ReturnType<typeof sanitizarStockPorRol>[];
  zonasPorAlmacen: ZonaStockItemDTO[];
  precios: PrecioProductoDTO[];
  viajando: ViajandoProductoDTO[];
}

export async function buscarStockGlobalAction(
  query: string = "",
  almacenContextoId?: string | null
): Promise<
  Resultado<{
    almacenContextoId: string | null;
    almacenes: AlmacenDTO[];
    productos: ProductoStockGlobalDTO[];
  }>
> {
  const validacion = BuscarStockGlobalSchema.safeParse({
    query,
    almacenContextoId: almacenContextoId ?? null,
  });
  if (!validacion.success) {
    return fallo({
      codigo: "VALIDACION_FALLIDA",
      mensajeUsuario: "Parametros de busqueda de stock invalidos.",
      reintentable: false,
    });
  }

  const sesionRes = await requerirSesion([
    "ADMIN",
    "VENDEDOR",
    "ALMACENERO",
    "CAJA_CREDITOS",
  ]);
  if (!sesionRes.ok) return sesionRes;

  const sesion = sesionRes.datos;
  const supabase = await crearClienteSupabaseServer();
  const termino = limpiarTokenFiltro(validacion.data.query);
  const compacto = normalizarMedidaCompacta(termino);

  const { data: almacenesRaw, error: errAlmacenes } = await supabase
    .from("locales_almacenes")
    .select(
      "id, empresa_id, codigo_tienda, codigo_subalmacen, nombre, direccion, ubigeo"
    )
    .eq("activo", true)
    .order("codigo_tienda", { ascending: true });

  if (errAlmacenes) {
    return fallo(mapearErrorPostgres(errAlmacenes));
  }

  const almacenes = (almacenesRaw ?? []).map((a) => AlmacenDTOSchema.parse(a));
  const contextoResuelto =
    validacion.data.almacenContextoId ?? sesion.almacenActivoId ?? null;

  let prodQuery = supabase
    .from("productos")
    .select(
      "id, codigo, codigo_proveedor, descripcion, marca, modelo, medida_busqueda, atributo_primario, atributo_secundario, atributo_terciario, aplicacion, peso_kg, cubicaje, categoria_id, especificaciones, url_foto, url_ficha_tecnica, url_ficha_tecnica_sin_logo, urls_video, categorias(id, codigo, nombre, esquema_atributos)"
    )
    .eq("activo", true)
    .order("codigo", { ascending: true })
    .limit(validacion.data.limit);

  if (termino.length > 0) {
    const filtrosOr = [
      `codigo.ilike.%${termino}%`,
      `codigo_proveedor.ilike.%${termino}%`,
      `descripcion.ilike.%${termino}%`,
      `marca.ilike.%${termino}%`,
      `modelo.ilike.%${termino}%`,
      `medida_busqueda.ilike.%${termino}%`,
      `atributo_primario.ilike.%${termino}%`,
      `aplicacion.ilike.%${termino}%`,
    ];
    if (compacto.length >= 3 && compacto !== termino.toUpperCase()) {
      filtrosOr.push(`medida_busqueda.ilike.%${compacto}%`);
    }
    prodQuery = prodQuery.or(filtrosOr.join(","));
  }

  const { data: productosRaw, error: errProd } = await prodQuery;
  if (errProd) {
    return fallo(mapearErrorPostgres(errProd));
  }

  const productosBase = productosRaw ?? [];
  if (productosBase.length === 0) {
    return exito({
      almacenContextoId: contextoResuelto,
      almacenes,
      productos: [],
    });
  }

  const productoIds = productosBase.map((p) => p.id as string);

  // Stock: solo ADMIN consulta tabla base con costos via service_role (tras validar rol)
  const stockPromise =
    sesion.rol === "ADMIN"
      ? obtenerClienteSupabaseAdmin()
          .from("stock_almacen")
          .select(
            "almacen_id, producto_id, stock_fisico, stock_reservado, stock_disponible, stock_transito_entrante, costo_promedio_usd, costo_promedio_pen"
          )
          .in("producto_id", productoIds)
      : supabase
          .from("v_stock_comercial")
          .select(
            "almacen_id, producto_id, stock_fisico, stock_reservado, stock_disponible, stock_transito_entrante"
          )
          .in("producto_id", productoIds);

  const preciosPromise =
    sesion.rol === "ALMACENERO"
      ? Promise.resolve({ data: [], error: null })
      : supabase
          .from("precios_producto")
          .select(
            "producto_id, lista_precio_id, precio_usd_con_igv, precio_minimo_usd_con_igv, listas_precios(id, codigo, nombre, orden_visual)"
          )
          .in("producto_id", productoIds);

  const zonasPromise =
    sesion.rol === "CAJA_CREDITOS"
      ? Promise.resolve({ data: [], error: null })
      : supabase
          .from("stock_zona")
          .select(
            "almacen_id, zona_id, producto_id, cantidad_fisica, cantidad_reservada, cantidad_disponible, zonas_almacen(id, codigo_zona, pasillo, nivel, es_zona_defecto)"
          )
          .in("producto_id", productoIds)
          .gt("cantidad_fisica", 0);

  const importacionesPromise =
    sesion.rol === "ADMIN"
      ? obtenerClienteSupabaseAdmin()
          .from("importaciones_transito")
          .select(
            "id, empresa_id, codigo_carpeta, proveedor_exterior, numero_invoice_ci, almacen_destino_id, fecha_embarque, fecha_arribo_estimada, estado, certificado_homologacion_nro, certificado_tecnico_nro, url_pdf_homologacion, items_viajando, costos_importacion_privado"
          )
          .in("estado", ["PROFORMA", "VIAJANDO", "EN_ADUANA"])
      : supabase
          .from("v_importaciones_comercial")
          .select(
            "id, empresa_id, codigo_carpeta, almacen_destino_id, fecha_embarque, fecha_arribo_estimada, estado, certificado_homologacion_nro, certificado_tecnico_nro, url_pdf_homologacion, items_viajando"
          )
          .in("estado", ["PROFORMA", "VIAJANDO", "EN_ADUANA"]);

  const [stockRes, preciosRes, zonasRes, impRes] = await Promise.all([
    stockPromise,
    preciosPromise,
    zonasPromise,
    importacionesPromise,
  ]);

  if (stockRes.error) return fallo(mapearErrorPostgres(stockRes.error));
  if (preciosRes.error) return fallo(mapearErrorPostgres(preciosRes.error));
  if (zonasRes.error) return fallo(mapearErrorPostgres(zonasRes.error));
  if (impRes.error) return fallo(mapearErrorPostgres(impRes.error));

  const stockPorProducto = new Map<
    string,
    ReturnType<typeof sanitizarStockPorRol>[]
  >();
  for (const s of stockRes.data ?? []) {
    const dto = sanitizarStockPorRol(sesion.rol, s);
    const pid = s.producto_id as string;
    const arr = stockPorProducto.get(pid) ?? [];
    arr.push(dto);
    stockPorProducto.set(pid, arr);
  }

  const preciosPorProducto = new Map<string, PrecioProductoDTO[]>();
  for (const pr of preciosRes.data ?? []) {
    const rel = pr.listas_precios as
      | { id?: string; codigo?: string; nombre?: string; orden_visual?: number }
      | { id?: string; codigo?: string; nombre?: string; orden_visual?: number }[]
      | null;
    const lista = Array.isArray(rel) ? rel[0] : rel;
    if (!lista?.codigo) continue;

    const pid = pr.producto_id as string;
    const arr = preciosPorProducto.get(pid) ?? [];
    arr.push({
      lista_precio_id: pr.lista_precio_id as string,
      lista_codigo: lista.codigo,
      lista_nombre: lista.nombre ?? lista.codigo,
      orden_visual: Number(lista.orden_visual ?? 99),
      precio_usd_con_igv: Number(pr.precio_usd_con_igv),
      precio_minimo_usd_con_igv: Number(pr.precio_minimo_usd_con_igv),
    });
    preciosPorProducto.set(pid, arr);
  }

  const zonasPorProducto = new Map<string, ZonaStockItemDTO[]>();
  for (const z of zonasRes.data ?? []) {
    const rel = z.zonas_almacen as
      | {
          id?: string;
          codigo_zona?: string;
          pasillo?: string | null;
          nivel?: string | null;
          es_zona_defecto?: boolean;
        }
      | {
          id?: string;
          codigo_zona?: string;
          pasillo?: string | null;
          nivel?: string | null;
          es_zona_defecto?: boolean;
        }[]
      | null;
    const zona = Array.isArray(rel) ? rel[0] : rel;
    if (!zona?.codigo_zona) continue;

    const pid = z.producto_id as string;
    const arr = zonasPorProducto.get(pid) ?? [];
    arr.push({
      almacen_id: z.almacen_id as string,
      zona_id: z.zona_id as string,
      codigo_zona: zona.codigo_zona,
      pasillo: zona.pasillo ?? null,
      nivel: zona.nivel ?? null,
      es_zona_defecto: Boolean(zona.es_zona_defecto),
      cantidad_fisica: Number(z.cantidad_fisica),
      cantidad_reservada: Number(z.cantidad_reservada),
      cantidad_disponible: Number(z.cantidad_disponible),
    });
    zonasPorProducto.set(pid, arr);
  }

  const viajandoPorProducto = new Map<string, ViajandoProductoDTO[]>();
  const setProductos = new Set(productoIds);
  for (const impRaw of impRes.data ?? []) {
    const imp = sanitizarImportacionPorRol(sesion.rol, impRaw);
    for (const item of imp.items_viajando) {
      const pid = typeof item.producto_id === "string" ? item.producto_id : "";
      if (!pid || !setProductos.has(pid)) continue;
      const arr = viajandoPorProducto.get(pid) ?? [];
      arr.push({
        importacion_id: imp.id,
        codigo_carpeta: imp.codigo_carpeta,
        almacen_destino_id: imp.almacen_destino_id,
        fecha_arribo_estimada: imp.fecha_arribo_estimada,
        estado: imp.estado,
        cantidad: Number(item.cantidad ?? 0),
        certificado_homologacion_nro: imp.certificado_homologacion_nro,
      });
      viajandoPorProducto.set(pid, arr);
    }
  }

  const productos: ProductoStockGlobalDTO[] = productosBase.map((p) => {
    const catRel = p.categorias as
      | {
          id?: string;
          codigo?: string;
          nombre?: string;
          esquema_atributos?: string;
        }
      | {
          id?: string;
          codigo?: string;
          nombre?: string;
          esquema_atributos?: string;
        }[]
      | null;
    const cat = Array.isArray(catRel) ? catRel[0] : catRel;
    const stocks = stockPorProducto.get(p.id as string) ?? [];
    const precios = (preciosPorProducto.get(p.id as string) ?? []).sort(
      (a, b) => a.orden_visual - b.orden_visual
    );

    let stockTotalDisponible = 0;
    let stockTotalFisico = 0;
    for (const st of stocks) {
      if ("stock_disponible" in st) {
        stockTotalDisponible += Number(st.stock_disponible);
      }
      if ("stock_fisico" in st) {
        stockTotalFisico += Number(st.stock_fisico);
      }
    }

    const videosRaw = Array.isArray(p.urls_video)
      ? (p.urls_video as unknown[]).filter(
          (v): v is string => typeof v === "string"
        )
      : [];

    return {
      id: p.id as string,
      codigo: p.codigo as string,
      codigo_proveedor: (p.codigo_proveedor as string | null) ?? null,
      descripcion: p.descripcion as string,
      marca: p.marca as string,
      modelo: (p.modelo as string | null) ?? null,
      medida_busqueda: (p.medida_busqueda as string | null) ?? null,
      atributo_primario: (p.atributo_primario as string | null) ?? null,
      atributo_secundario: (p.atributo_secundario as string | null) ?? null,
      atributo_terciario: (p.atributo_terciario as string | null) ?? null,
      aplicacion: (p.aplicacion as string | null) ?? null,
      peso_kg: Number(p.peso_kg ?? 0),
      cubicaje: Number(p.cubicaje ?? 0),
      categoria_id: p.categoria_id as string,
      categoria_codigo: cat?.codigo ?? "GENERAL",
      categoria_nombre: cat?.nombre ?? "GENERAL",
      esquema_atributos: cat?.esquema_atributos ?? "GENERAL",
      especificaciones:
        (p.especificaciones as Record<string, unknown> | null) ?? {},
      url_foto: (p.url_foto as string | null) ?? null,
      url_ficha_tecnica: (p.url_ficha_tecnica as string | null) ?? null,
      url_ficha_tecnica_sin_logo:
        (p.url_ficha_tecnica_sin_logo as string | null) ?? null,
      urls_video: videosRaw,
      stockTotalDisponible,
      stockTotalFisico,
      stockPorAlmacen: stocks,
      zonasPorAlmacen: zonasPorProducto.get(p.id as string) ?? [],
      precios,
      viajando: viajandoPorProducto.get(p.id as string) ?? [],
    };
  });

  const payload = asegurarSinClavesSensibles(sesion.rol, {
    almacenContextoId: contextoResuelto,
    almacenes,
    productos,
  });

  return exito(payload);
}

export interface CatalogoProductoDetalleDTO {
  id: string;
  codigo: string;
  codigo_proveedor: string | null;
  codigo_sunat: string;
  categoria_id: string;
  categoria_codigo: string;
  categoria_nombre: string;
  esquema_atributos: string;
  descripcion: string;
  marca: string;
  modelo: string | null;
  medida_busqueda: string | null;
  atributo_primario: string | null;
  atributo_secundario: string | null;
  atributo_terciario: string | null;
  aplicacion: string | null;
  unidad_medida_sunat: string;
  peso_kg: number;
  cubicaje: number;
  moneda_origen: string;
  afecto_percepcion: boolean;
  perucompras: boolean;
  garantia_meses: number;
  voltaje_nominal: string | null;
  potencia_nominal: string | null;
  especificaciones: Record<string, unknown>;
  url_foto: string | null;
  url_ficha_tecnica: string | null;
  url_ficha_tecnica_sin_logo: string | null;
  urls_video: string[];
  publicado_portal: boolean;
  activo: boolean;
  creado_en: string;
  actualizado_en: string;
  stockTotalDisponible: number;
  precios: PrecioProductoDTO[];
}

export async function listarCatalogoProductosAction(
  filtros?: Partial<ListarCatalogoProductosInput>
): Promise<
  Resultado<{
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
  }>
> {
  const validacion = ListarCatalogoProductosSchema.safeParse(filtros ?? {});
  if (!validacion.success) {
    return fallo({
      codigo: "VALIDACION_FALLIDA",
      mensajeUsuario: "Filtros de catalogo invalidos.",
      reintentable: false,
    });
  }

  const sesionRes = await requerirSesion([
    "ADMIN",
    "VENDEDOR",
    "ALMACENERO",
    "CAJA_CREDITOS",
  ]);
  if (!sesionRes.ok) return sesionRes;

  const sesion = sesionRes.datos;
  const f = validacion.data;
  const supabase = await crearClienteSupabaseServer();

  const { data: categoriasRaw, error: errCat } = await supabase
    .from("categorias")
    .select("id, codigo, nombre, esquema_atributos, prefijo_correlativo")
    .eq("activo", true)
    .order("codigo", { ascending: true });

  if (errCat) return fallo(mapearErrorPostgres(errCat));

  const categorias = (categoriasRaw ?? []).map((c) => ({
    id: c.id as string,
    codigo: c.codigo as string,
    nombre: c.nombre as string,
    esquema_atributos: c.esquema_atributos as string,
    prefijo_correlativo: c.prefijo_correlativo as string,
  }));

  const listasRes =
    sesion.rol === "ALMACENERO"
      ? { data: [], error: null }
      : await supabase
          .from("listas_precios")
          .select("id, codigo, nombre, orden_visual")
          .eq("activo", true)
          .order("orden_visual", { ascending: true });

  const listasPrecios = (listasRes.data ?? []).map((l) => ({
    id: l.id as string,
    codigo: l.codigo as string,
    nombre: l.nombre as string,
    orden_visual: Number(l.orden_visual ?? 1),
  }));

  const desdeIdx = (f.page - 1) * f.pageSize;
  const hastaIdx = desdeIdx + f.pageSize - 1;

  let query = supabase
    .from("productos")
    .select(
      "id, codigo, codigo_proveedor, codigo_sunat, categoria_id, descripcion, marca, modelo, medida_busqueda, atributo_primario, atributo_secundario, atributo_terciario, aplicacion, unidad_medida_sunat, peso_kg, cubicaje, moneda_origen, afecto_percepcion, perucompras, garantia_meses, voltaje_nominal, potencia_nominal, especificaciones, url_foto, url_ficha_tecnica, url_ficha_tecnica_sin_logo, urls_video, publicado_portal, activo, creado_en, actualizado_en",
      { count: "exact" }
    )
    .order("codigo", { ascending: true })
    .range(desdeIdx, hastaIdx);

  if (f.soloActivos) {
    query = query.eq("activo", true);
  }
  if (f.codigo) {
    query = query.ilike("codigo", `%${limpiarTokenFiltro(f.codigo)}%`);
  }
  if (f.categoria) {
    const catMatch = categorias.find(
      (c) =>
        c.codigo.toUpperCase() === f.categoria?.toUpperCase() ||
        c.esquema_atributos.toUpperCase() === f.categoria?.toUpperCase() ||
        c.id === f.categoria
    );
    if (catMatch) {
      query = query.eq("categoria_id", catMatch.id);
    }
  }
  if (f.atributoPrimario) {
    query = query.ilike(
      "atributo_primario",
      `%${limpiarTokenFiltro(f.atributoPrimario)}%`
    );
  }
  if (f.atributoSecundario) {
    query = query.ilike(
      "atributo_secundario",
      `%${limpiarTokenFiltro(f.atributoSecundario)}%`
    );
  }
  if (f.atributoTerciario) {
    query = query.ilike(
      "atributo_terciario",
      `%${limpiarTokenFiltro(f.atributoTerciario)}%`
    );
  }
  if (f.marca) query = query.ilike("marca", `%${limpiarTokenFiltro(f.marca)}%`);

  if (f.q && f.q.trim().length > 0) {
    const qClean = limpiarTokenFiltro(f.q);
    const compacto = normalizarMedidaCompacta(qClean);
    const orList = [
      `codigo.ilike.%${qClean}%`,
      `codigo_proveedor.ilike.%${qClean}%`,
      `descripcion.ilike.%${qClean}%`,
      `marca.ilike.%${qClean}%`,
      `modelo.ilike.%${qClean}%`,
      `medida_busqueda.ilike.%${qClean}%`,
    ];
    if (compacto.length >= 3 && compacto !== qClean.toUpperCase()) {
      orList.push(`medida_busqueda.ilike.%${compacto}%`);
    }
    query = query.or(orList.join(","));
  }

  const { data: rows, error, count } = await query;
  if (error) return fallo(mapearErrorPostgres(error));

  const productoIds = (rows ?? []).map((r) => r.id as string);

  const [stockRes, preciosRes] =
    productoIds.length === 0
      ? [
          { data: [], error: null },
          { data: [], error: null },
        ]
      : await Promise.all([
          supabase
            .from("v_stock_comercial")
            .select("producto_id, stock_disponible")
            .in("producto_id", productoIds),
          sesion.rol === "ALMACENERO"
            ? Promise.resolve({ data: [], error: null })
            : supabase
                .from("precios_producto")
                .select(
                  "producto_id, lista_precio_id, precio_usd_con_igv, precio_minimo_usd_con_igv, listas_precios(id, codigo, nombre, orden_visual)"
                )
                .in("producto_id", productoIds),
        ]);

  const stockSumMap = new Map<string, number>();
  for (const st of stockRes.data ?? []) {
    const pid = st.producto_id as string;
    stockSumMap.set(
      pid,
      (stockSumMap.get(pid) ?? 0) + Number(st.stock_disponible ?? 0)
    );
  }

  const preciosMap = new Map<string, PrecioProductoDTO[]>();
  for (const pr of preciosRes.data ?? []) {
    const rel = pr.listas_precios as
      | { codigo?: string; nombre?: string; orden_visual?: number }
      | { codigo?: string; nombre?: string; orden_visual?: number }[]
      | null;
    const lista = Array.isArray(rel) ? rel[0] : rel;
    if (!lista?.codigo) continue;

    const pid = pr.producto_id as string;
    const arr = preciosMap.get(pid) ?? [];
    arr.push({
      lista_precio_id: pr.lista_precio_id as string,
      lista_codigo: lista.codigo,
      lista_nombre: lista.nombre ?? lista.codigo,
      orden_visual: Number(lista.orden_visual ?? 99),
      precio_usd_con_igv: Number(pr.precio_usd_con_igv),
      precio_minimo_usd_con_igv: Number(pr.precio_minimo_usd_con_igv),
    });
    preciosMap.set(pid, arr);
  }

  const catMap = new Map(categorias.map((c) => [c.id, c]));

  const productos: CatalogoProductoDetalleDTO[] = (rows ?? []).map((r) => {
    const cat = catMap.get(r.categoria_id as string);
    const videosRaw = Array.isArray(r.urls_video)
      ? (r.urls_video as unknown[]).filter(
          (v): v is string => typeof v === "string"
        )
      : [];

    return {
      id: r.id as string,
      codigo: r.codigo as string,
      codigo_proveedor: (r.codigo_proveedor as string | null) ?? null,
      codigo_sunat: r.codigo_sunat as string,
      categoria_id: r.categoria_id as string,
      categoria_codigo: cat?.codigo ?? "GENERAL",
      categoria_nombre: cat?.nombre ?? "GENERAL",
      esquema_atributos: cat?.esquema_atributos ?? "GENERAL",
      descripcion: r.descripcion as string,
      marca: r.marca as string,
      modelo: (r.modelo as string | null) ?? null,
      medida_busqueda: (r.medida_busqueda as string | null) ?? null,
      atributo_primario: (r.atributo_primario as string | null) ?? null,
      atributo_secundario: (r.atributo_secundario as string | null) ?? null,
      atributo_terciario: (r.atributo_terciario as string | null) ?? null,
      aplicacion: (r.aplicacion as string | null) ?? null,
      unidad_medida_sunat: r.unidad_medida_sunat as string,
      peso_kg: Number(r.peso_kg ?? 0),
      cubicaje: Number(r.cubicaje ?? 0),
      moneda_origen: r.moneda_origen as string,
      afecto_percepcion: Boolean(r.afecto_percepcion),
      perucompras: Boolean(r.perucompras),
      garantia_meses: Number(r.garantia_meses ?? 12),
      voltaje_nominal: (r.voltaje_nominal as string | null) ?? null,
      potencia_nominal: (r.potencia_nominal as string | null) ?? null,
      especificaciones:
        (r.especificaciones as Record<string, unknown> | null) ?? {},
      url_foto: (r.url_foto as string | null) ?? null,
      url_ficha_tecnica: (r.url_ficha_tecnica as string | null) ?? null,
      url_ficha_tecnica_sin_logo:
        (r.url_ficha_tecnica_sin_logo as string | null) ?? null,
      urls_video: videosRaw,
      publicado_portal: Boolean(r.publicado_portal),
      activo: Boolean(r.activo),
      creado_en: r.creado_en as string,
      actualizado_en: r.actualizado_en as string,
      stockTotalDisponible: stockSumMap.get(r.id as string) ?? 0,
      precios: (preciosMap.get(r.id as string) ?? []).sort(
        (a, b) => a.orden_visual - b.orden_visual
      ),
    };
  });

  const payload = asegurarSinClavesSensibles(sesion.rol, {
    productos,
    categorias,
    listasPrecios,
    total: count ?? productos.length,
    page: f.page,
    pageSize: f.pageSize,
  });

  return exito(payload);
}

export async function guardarProductoAction(
  input: GuardarProductoInput
): Promise<Resultado<{ id: string; codigo: string; esNuevo: boolean }>> {
  const validacion = GuardarProductoSchema.safeParse(input);
  if (!validacion.success) {
    return fallo({
      codigo: "VALIDACION_FALLIDA",
      mensajeUsuario:
        validacion.error.issues[0]?.message ??
        "Datos del producto invalidos.",
      reintentable: false,
    });
  }

  const sesionRes = await requerirSesion(["ADMIN", "ALMACENERO"]);
  if (!sesionRes.ok) return sesionRes;

  const sesion = sesionRes.datos;
  const d = validacion.data;
  const supabase = await crearClienteSupabaseServer();

  if (!d.id && sesion.rol !== "ADMIN") {
    return fallo({
      codigo: "NO_AUTORIZADO",
      mensajeUsuario: "Solo ADMIN puede crear nuevos productos en el catalogo.",
      reintentable: false,
    });
  }

  if (d.id && sesion.rol === "ALMACENERO") {
    const { data: actualizado, error: errUpd } = await supabase
      .from("productos")
      .update({
        medida_busqueda: d.medidaBusqueda ?? null,
        atributo_primario: d.atributoPrimario ?? null,
        atributo_secundario: d.atributoSecundario ?? null,
        atributo_terciario: d.atributoTerciario ?? null,
        aplicacion: d.aplicacion ?? null,
        peso_kg: d.pesoKg,
        cubicaje: d.cubicaje,
        especificaciones: d.especificaciones,
        url_foto: d.urlFoto ?? null,
        url_ficha_tecnica: d.urlFichaTecnica ?? null,
      })
      .eq("id", d.id)
      .select("id, codigo")
      .single();

    if (errUpd || !actualizado) {
      return fallo(mapearErrorPostgres(errUpd));
    }

    return exito({
      id: actualizado.id as string,
      codigo: actualizado.codigo as string,
      esNuevo: false,
    });
  }

  // Flujo ADMIN (crear o editar completo)
  if (d.id) {
    const updatePayload: Record<string, unknown> = {
      codigo_proveedor: d.codigoProveedor ?? null,
      codigo_sunat: d.codigoSunat,
      categoria_id: d.categoriaId,
      descripcion: d.descripcion.toUpperCase(),
      marca: d.marca.toUpperCase(),
      modelo: d.modelo ? d.modelo.toUpperCase() : null,
      medida_busqueda: d.medidaBusqueda ?? null,
      atributo_primario: d.atributoPrimario ?? null,
      atributo_secundario: d.atributoSecundario ?? null,
      atributo_terciario: d.atributoTerciario ?? null,
      aplicacion: d.aplicacion ?? null,
      unidad_medida_sunat: d.unidadMedidaSunat,
      peso_kg: d.pesoKg,
      cubicaje: d.cubicaje,
      moneda_origen: d.monedaOrigen,
      afecto_percepcion: d.afectoPercepcion,
      perucompras: d.perucompras,
      garantia_meses: d.garantiaMeses ?? 12,
      voltaje_nominal:
        d.voltajeNominal ??
        (typeof d.especificaciones.voltaje === "string"
          ? d.especificaciones.voltaje.slice(0, 30)
          : null),
      potencia_nominal:
        d.potenciaNominal ??
        (typeof d.especificaciones.potencia === "string"
          ? d.especificaciones.potencia.slice(0, 40)
          : null),
      especificaciones: d.especificaciones,
      url_foto: d.urlFoto ?? null,
      url_ficha_tecnica: d.urlFichaTecnica ?? null,
      urls_video: d.urlsVideo,
      publicado_portal: d.publicadoPortal,
      activo: d.activo,
    };
    if (d.codigo) {
      updatePayload.codigo = d.codigo;
    }

    const { data: actualizado, error: errUpd } = await supabase
      .from("productos")
      .update(updatePayload)
      .eq("id", d.id)
      .select("id, codigo")
      .single();

    if (errUpd || !actualizado) {
      return fallo(mapearErrorPostgres(errUpd));
    }

    if (d.precios && d.precios.length > 0) {
      const empresaId =
        d.empresaId ?? sesion.perfil.empresa_defecto_id ?? null;
      if (empresaId) {
        const rowsPrecios = d.precios.map((p) => ({
          empresa_id: empresaId,
          producto_id: actualizado.id as string,
          lista_precio_id: p.listaPrecioId,
          precio_usd_con_igv: p.precioUsdConIgv,
          precio_minimo_usd_con_igv: p.precioMinimoUsdConIgv,
          actualizado_por: sesion.usuarioId,
        }));
        const { error: errPrecios } = await supabase
          .from("precios_producto")
          .upsert(rowsPrecios, {
            onConflict: "empresa_id,producto_id,lista_precio_id",
          });
        if (errPrecios) return fallo(mapearErrorPostgres(errPrecios));
      }
    }

    return exito({
      id: actualizado.id as string,
      codigo: actualizado.codigo as string,
      esNuevo: false,
    });
  }

  // Crear nuevo producto con autogeneración de código de 8 dígitos si falta
  let codigoFinal = d.codigo ?? (await generarCodigoProducto8Digitos(d.categoriaId));
  let creado: { id: string; codigo: string } | null = null;
  let ultimoError: unknown = null;

  for (let intento = 0; intento < 3; intento++) {
    const { data: ins, error: errIns } = await supabase
      .from("productos")
      .insert({
        codigo: codigoFinal,
        codigo_proveedor: d.codigoProveedor ?? null,
        codigo_sunat: d.codigoSunat,
        categoria_id: d.categoriaId,
        descripcion: d.descripcion.toUpperCase(),
        marca: d.marca.toUpperCase(),
        modelo: d.modelo ? d.modelo.toUpperCase() : null,
        medida_busqueda: d.medidaBusqueda ?? null,
        atributo_primario: d.atributoPrimario ?? null,
        atributo_secundario: d.atributoSecundario ?? null,
        atributo_terciario: d.atributoTerciario ?? null,
        aplicacion: d.aplicacion ?? null,
        unidad_medida_sunat: d.unidadMedidaSunat,
        peso_kg: d.pesoKg,
        cubicaje: d.cubicaje,
        moneda_origen: d.monedaOrigen,
        afecto_percepcion: d.afectoPercepcion,
        perucompras: d.perucompras,
        garantia_meses: d.garantiaMeses ?? 12,
        voltaje_nominal:
          d.voltajeNominal ??
          (typeof d.especificaciones.voltaje === "string"
            ? d.especificaciones.voltaje.slice(0, 30)
            : null),
        potencia_nominal:
          d.potenciaNominal ??
          (typeof d.especificaciones.potencia === "string"
            ? d.especificaciones.potencia.slice(0, 40)
            : null),
        especificaciones: d.especificaciones,
        url_foto: d.urlFoto ?? null,
        url_ficha_tecnica: d.urlFichaTecnica ?? null,
        urls_video: d.urlsVideo,
        publicado_portal: d.publicadoPortal,
        activo: d.activo,
      })
      .select("id, codigo")
      .single();

    if (!errIns && ins) {
      creado = { id: ins.id as string, codigo: ins.codigo as string };
      break;
    }

    ultimoError = errIns;
    if (
      typeof errIns === "object" &&
      errIns !== null &&
      "code" in errIns &&
      (errIns as { code?: string }).code === "23505" &&
      !d.codigo
    ) {
      codigoFinal = await generarCodigoProducto8Digitos(d.categoriaId);
      continue;
    }
    break;
  }

  if (!creado) {
    return fallo(mapearErrorPostgres(ultimoError));
  }

  if (d.precios && d.precios.length > 0) {
    const empresaId = d.empresaId ?? sesion.perfil.empresa_defecto_id ?? null;
    if (empresaId) {
      const rowsPrecios = d.precios.map((p) => ({
        empresa_id: empresaId,
        producto_id: creado.id,
        lista_precio_id: p.listaPrecioId,
        precio_usd_con_igv: p.precioUsdConIgv,
        precio_minimo_usd_con_igv: p.precioMinimoUsdConIgv,
        actualizado_por: sesion.usuarioId,
      }));
      const { error: errPrecios } = await supabase
        .from("precios_producto")
        .upsert(rowsPrecios, {
          onConflict: "empresa_id,producto_id,lista_precio_id",
        });
      if (errPrecios) return fallo(mapearErrorPostgres(errPrecios));
    }
  }

  return exito({
    id: creado.id,
    codigo: creado.codigo,
    esNuevo: true,
  });
}

export interface FichaMultimediaPendienteDTO {
  id: string;
  producto_id: string;
  codigo_sku: string;
  producto_descripcion: string;
  tipo_archivo: "foto" | "ficha_tecnica" | "ficha_tecnica_sin_logo";
  storage_path: string;
  url_publica: string;
  notas: string | null;
  creado_en: string;
}

export async function listarFichasMultimediaPendientesAction(): Promise<
  Resultado<FichaMultimediaPendienteDTO[]>
> {
  const sesionRes = await requerirSesion(["ADMIN"]);
  if (!sesionRes.ok) return sesionRes;

  const admin = obtenerClienteSupabaseAdmin();
  const { data: rows, error } = await admin
    .from("fichas_multimedia_pendientes")
    .select(
      "id, producto_id, codigo_sku, tipo_archivo, storage_path, url_publica, notas, creado_en"
    )
    .eq("estado", "PENDIENTE")
    .order("creado_en", { ascending: false })
    .limit(100);

  if (error) return fallo(mapearErrorPostgres(error));

  const prodIds = Array.from(
    new Set((rows ?? []).map((r) => r.producto_id as string))
  );
  const { data: prods } =
    prodIds.length > 0
      ? await admin
          .from("productos")
          .select("id, descripcion")
          .in("id", prodIds)
      : { data: [] };

  const descMap = new Map(
    (prods ?? []).map((p) => [p.id as string, String(p.descripcion ?? "")])
  );

  return exito(
    (rows ?? []).map((r) => ({
      id: r.id as string,
      producto_id: r.producto_id as string,
      codigo_sku: String(r.codigo_sku ?? ""),
      producto_descripcion: descMap.get(r.producto_id as string) ?? "Producto",
      tipo_archivo: r.tipo_archivo as FichaMultimediaPendienteDTO["tipo_archivo"],
      storage_path: String(r.storage_path ?? ""),
      url_publica: String(r.url_publica ?? ""),
      notas: (r.notas as string | null) ?? null,
      creado_en: String(r.creado_en ?? ""),
    }))
  );
}

export async function resolverFichaMultimediaPendienteAction(input: {
  id: string;
  accion: "APROBAR" | "RECHAZAR";
  motivo?: string;
}): Promise<Resultado<{ id: string; estado: "APROBADO" | "RECHAZADO" }>> {
  const validId = UuidSchema.safeParse(input.id);
  if (!validId.success) {
    return fallo({
      codigo: "VALIDACION_FALLIDA",
      mensajeUsuario: "Identificador de ficha invalido.",
      reintentable: false,
    });
  }

  const sesionRes = await requerirSesion(["ADMIN"]);
  if (!sesionRes.ok) return sesionRes;
  const sesion = sesionRes.datos;
  const admin = obtenerClienteSupabaseAdmin();

  const { data: item, error: errItem } = await admin
    .from("fichas_multimedia_pendientes")
    .select("*")
    .eq("id", validId.data)
    .maybeSingle();

  if (errItem || !item) {
    return fallo({
      codigo: "VALIDACION_FALLIDA",
      mensajeUsuario: "No se encontro la ficha pendiente.",
      reintentable: false,
    });
  }

  if (item.estado !== "PENDIENTE") {
    return fallo({
      codigo: "CONFLICTO_CONCURRENCIA",
      mensajeUsuario: `La ficha ya fue procesada (${item.estado}).`,
      reintentable: false,
    });
  }

  if (input.accion === "APROBAR") {
    const campo =
      item.tipo_archivo === "foto"
        ? "url_foto"
        : item.tipo_archivo === "ficha_tecnica_sin_logo"
          ? "url_ficha_tecnica_sin_logo"
          : "url_ficha_tecnica";

    const { error: errUpdProd } = await admin
      .from("productos")
      .update({ [campo]: item.url_publica })
      .eq("id", item.producto_id);

    if (errUpdProd) return fallo(mapearErrorPostgres(errUpdProd));

    await admin
      .from("fichas_multimedia_pendientes")
      .update({
        estado: "APROBADO",
        revisado_por: sesion.usuarioId,
        revisado_en: new Date().toISOString(),
      })
      .eq("id", validId.data);

    await admin.from("auditoria_eventos").insert({
      usuario_id: sesion.usuarioId,
      rol_ejecutor: sesion.rol,
      modulo: "CATALOGO_VISUAL",
      accion: "APROBAR_FICHA_MULTIMEDIA",
      entidad_tabla: "productos",
      entidad_id: item.producto_id as string,
      motivo: `Aprobacion de ${item.tipo_archivo} para SKU ${item.codigo_sku}`,
      estado_nuevo: { [campo]: item.url_publica },
    });

    await invalidarTagsCache([CACHE_TAGS.MAESTROS_PEDIDO]);
    return exito({ id: validId.data, estado: "APROBADO" });
  }

  // RECHAZAR: limpiar archivo temporal de Storage
  if (item.storage_path) {
    await admin.storage
      .from("catalogo-multimedia")
      .remove([String(item.storage_path)]);
  }

  const motivo = (input.motivo ?? "").trim() || "Rechazado por administrador";
  await admin
    .from("fichas_multimedia_pendientes")
    .update({
      estado: "RECHAZADO",
      motivo_rechazo: motivo,
      revisado_por: sesion.usuarioId,
      revisado_en: new Date().toISOString(),
    })
    .eq("id", validId.data);

  await admin.from("auditoria_eventos").insert({
    usuario_id: sesion.usuarioId,
    rol_ejecutor: sesion.rol,
    modulo: "CATALOGO_VISUAL",
    accion: "RECHAZAR_FICHA_MULTIMEDIA",
    entidad_tabla: "productos",
    entidad_id: item.producto_id as string,
    motivo: `${motivo} (SKU ${item.codigo_sku})`,
  });

  return exito({ id: validId.data, estado: "RECHAZADO" });
}
