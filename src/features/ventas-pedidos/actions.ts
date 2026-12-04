"use server";

import { z } from "zod";
import { crearClienteSupabaseServer } from "@/server/db/supabase-server";
import { obtenerClienteSupabaseAdmin } from "@/server/db/supabase-admin";
import { requerirSesion } from "@/server/security/sesion-actual";
import { invalidarConteoPortalPendientes } from "@/server/cache/contexto-operativo-cache";
import { obtenerConfiguracionOperativaAction } from "@/features/configuracion-operativa/actions";
import {
  asegurarSinClavesSensibles,
  ComprobanteDTOSchema,
  GuiaRemisionDTOSchema,
  sanitizarPedidoItemPorRol,
  sanitizarPedidoPorRol,
  type ComprobanteDTO,
  type GuiaRemisionDTO,
  type PedidoSegunRolDTO,
} from "@/server/security/redact";
import { UuidSchema } from "@/lib/validaciones/comunes";
import {
  AprobarPedidoSchema,
  GuardarPedidoSchema,
  type AprobarPedidoInput,
  type GuardarPedidoInput,
} from "@/lib/validaciones/pedidos";
import {
  exito,
  fallo,
  mapearErrorPostgres,
  type Resultado,
} from "@/lib/resultado";

const FiltroBandejaVentasSchema = z.object({
  almacenId: UuidSchema.nullable().optional(),
  estado: z.string().trim().max(30).optional(),
  tipo: z.enum(["PROFORMA", "SEPARACION", "PEDIDO"]).optional(),
  q: z.string().trim().max(100).optional(),
  fechaDesde: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .optional(),
  fechaHasta: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .optional(),
  cursor: z.string().nullable().optional(),
  limit: z.coerce.number().int().min(1).max(100).default(30),
});

export type FiltroBandejaVentasInput = z.infer<typeof FiltroBandejaVentasSchema>;

const CursorSchema = z.object({
  fecha_emision: z.string(),
  id: z.string().uuid(),
});

function codificarCursor(fechaEmision: string, id: string): string {
  return Buffer.from(
    JSON.stringify({ fecha_emision: fechaEmision, id }),
    "utf8"
  ).toString("base64url");
}

function decodificarCursor(
  cursor: string
): { fecha_emision: string; id: string } | null {
  try {
    const raw = Buffer.from(cursor, "base64url").toString("utf8");
    const parsed = CursorSchema.safeParse(JSON.parse(raw));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

export interface CorrelativoSerieDTO {
  id: string;
  tipo_documento: string;
  serie: string;
  ultimo_correlativo: number;
  siguiente_correlativo: number;
  es_electronica: boolean;
}

export interface PedidoBandejaItemDTO {
  pedido: PedidoSegunRolDTO;
  cliente: {
    id: string;
    tipo_documento: string;
    numero_documento: string;
    razon_social: string;
    nombre_comercial: string | null;
    es_moroso: boolean;
    bloqueado_venta: boolean;
  } | null;
  almacen: {
    id: string;
    codigo_tienda: string;
    nombre: string;
  } | null;
  vendedorNombre: string | null;
}

export type ResumenEstadoVentas = {
  PENDIENTE_APROBACION: number;
  SEPARADO: number;
  APROBADO: number;
  FACTURADO: number;
  LIBERADO: number;
  ANULADO: number;
};

const TIPOS_CORRELATIVO_BANDEJA = [
  "FACTURA",
  "BOLETA",
  "GUIA_ELECTRONICA",
  "GUIA_FISICA",
] as const;

export async function listarBandejaVentasAction(
  filtros?: Partial<FiltroBandejaVentasInput>
): Promise<
  Resultado<{
    pedidos: PedidoBandejaItemDTO[];
    cursorSiguiente: string | null;
    correlativosTienda: CorrelativoSerieDTO[];
    resumenEstado: ResumenEstadoVentas;
    almacenFiltroId: string | null;
  }>
> {
  const inicioMs = Date.now();
  const validacion = FiltroBandejaVentasSchema.safeParse(filtros ?? {});
  if (!validacion.success) {
    return fallo({
      codigo: "VALIDACION_FALLIDA",
      mensajeUsuario: "Filtros de bandeja de ventas invalidos.",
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
  const almacenFiltroId =
    f.almacenId !== undefined ? f.almacenId : sesion.almacenActivoId;

  const configRes = await obtenerConfiguracionOperativaAction(
    sesion.perfil.empresa_defecto_id ?? undefined
  );
  const habilitarBorradores = configRes.ok
    ? configRes.datos.habilitar_borradores_ventas
    : false;

  let cursorDecodificado: { fecha_emision: string; id: string } | null = null;
  if (f.cursor) {
    cursorDecodificado = decodificarCursor(f.cursor);
    if (!cursorDecodificado) {
      return fallo({
        codigo: "VALIDACION_FALLIDA",
        mensajeUsuario: "Cursor de paginacion invalido.",
        reintentable: false,
      });
    }
  }

  // Filtro textual por numero_pedido o cliente
  let clientesMatchIds: string[] | null = null;
  let numeroPedidoExacto: number | null = null;
  if (f.q && f.q.trim().length > 0) {
    const qClean = f.q.replace(/[%(),]/g, " ").trim();
    if (/^\d{5,10}$/.test(qClean)) {
      numeroPedidoExacto = Number.parseInt(qClean, 10);
    }
    const { data: cliMatches } = await supabase
      .from("clientes")
      .select("id")
      .or(
        `numero_documento.ilike.%${qClean}%,razon_social.ilike.%${qClean}%,nombre_comercial.ilike.%${qClean}%`
      )
      .limit(50);

    clientesMatchIds = (cliMatches ?? []).map((c) => c.id as string);
    if (clientesMatchIds.length === 0 && numeroPedidoExacto === null) {
      // Sin coincidencias
      clientesMatchIds = [];
    }
  }

  const [seriesRes, resumenRes] = await Promise.all([
    almacenFiltroId
      ? supabase
          .from("series_documentos")
          .select(
            "id, tipo_documento, serie, ultimo_correlativo, es_electronica"
          )
          .eq("almacen_id", almacenFiltroId)
          .eq("activo", true)
          .in("tipo_documento", [...TIPOS_CORRELATIVO_BANDEJA])
          .order("tipo_documento", { ascending: true })
      : Promise.resolve({ data: [], error: null }),
    (() => {
      let qEst = supabase
        .from("v_pedidos_operativos")
        .select("estado")
        .eq("oculto_bandeja", false)
        .neq("estado", "LIBERADO");
      if (!habilitarBorradores) {
        qEst = qEst.neq("estado", "BORRADOR");
      }
      if (almacenFiltroId) {
        qEst = qEst.eq("almacen_id", almacenFiltroId);
      }
      if (f.fechaDesde) {
        qEst = qEst.gte("fecha_emision", `${f.fechaDesde}T00:00:00-05:00`);
      }
      if (f.fechaHasta) {
        qEst = qEst.lte("fecha_emision", `${f.fechaHasta}T23:59:59-05:00`);
      }
      return qEst.limit(1000);
    })(),
  ]);

  const resumenEstado: ResumenEstadoVentas = {
    PENDIENTE_APROBACION: 0,
    SEPARADO: 0,
    APROBADO: 0,
    FACTURADO: 0,
    LIBERADO: 0,
    ANULADO: 0,
  };
  for (const row of resumenRes.data ?? []) {
    const est = row.estado as keyof ResumenEstadoVentas;
    if (est in resumenEstado) {
      resumenEstado[est] += 1;
    }
  }

  const correlativosTienda: CorrelativoSerieDTO[] = (seriesRes.data ?? []).map(
    (s) => ({
      id: s.id as string,
      tipo_documento: s.tipo_documento as string,
      serie: s.serie as string,
      ultimo_correlativo: Number(s.ultimo_correlativo ?? 0),
      siguiente_correlativo: Number(s.ultimo_correlativo ?? 0) + 1,
      es_electronica: Boolean(s.es_electronica),
    })
  );

  if (
    clientesMatchIds !== null &&
    clientesMatchIds.length === 0 &&
    numeroPedidoExacto === null
  ) {
    return exito(
      {
        pedidos: [],
        cursorSiguiente: null,
        correlativosTienda,
        resumenEstado,
        almacenFiltroId: almacenFiltroId ?? null,
      },
      { latenciaMs: Date.now() - inicioMs, cursorSiguiente: null }
    );
  }

  if ((!habilitarBorradores && f.estado === "BORRADOR") || f.estado === "LIBERADO") {
    return exito(
      {
        pedidos: [],
        cursorSiguiente: null,
        correlativosTienda,
        resumenEstado,
        almacenFiltroId: almacenFiltroId ?? null,
      },
      { latenciaMs: Date.now() - inicioMs, cursorSiguiente: null }
    );
  }

  let query = supabase
    .from("v_pedidos_operativos")
    .select("*")
    .eq("oculto_bandeja", false)
    .neq("estado", "LIBERADO")
    .order("fecha_emision", { ascending: false })
    .order("id", { ascending: false })
    .limit(f.limit + 1);

  if (!habilitarBorradores) {
    query = query.neq("estado", "BORRADOR");
  }
  if (almacenFiltroId) {
    query = query.eq("almacen_id", almacenFiltroId);
  }
  if (f.estado && f.estado !== "TODOS") {
    query = query.eq("estado", f.estado);
  }
  if (f.tipo) {
    query = query.eq("tipo", f.tipo);
  }
  if (f.fechaDesde) {
    query = query.gte("fecha_emision", `${f.fechaDesde}T00:00:00-05:00`);
  }
  if (f.fechaHasta) {
    query = query.lte("fecha_emision", `${f.fechaHasta}T23:59:59-05:00`);
  }
  if (numeroPedidoExacto !== null && clientesMatchIds && clientesMatchIds.length > 0) {
    query = query.or(
      `numero_pedido.eq.${numeroPedidoExacto},cliente_id.in.(${clientesMatchIds.join(",")})`
    );
  } else if (numeroPedidoExacto !== null) {
    query = query.eq("numero_pedido", numeroPedidoExacto);
  } else if (clientesMatchIds && clientesMatchIds.length > 0) {
    query = query.in("cliente_id", clientesMatchIds);
  }

  if (cursorDecodificado) {
    query = query.or(
      `fecha_emision.lt.${cursorDecodificado.fecha_emision},and(fecha_emision.eq.${cursorDecodificado.fecha_emision},id.lt.${cursorDecodificado.id})`
    );
  }

  const { data: rawPedidos, error: errPedidos } = await query;
  if (errPedidos) {
    return fallo(mapearErrorPostgres(errPedidos));
  }

  const filas = rawPedidos ?? [];
  const hayMas = filas.length > f.limit;
  const pagina = hayMas ? filas.slice(0, f.limit) : filas;

  const clienteIds = Array.from(
    new Set(pagina.map((p) => p.cliente_id as string))
  );
  const almacenIds = Array.from(
    new Set(pagina.map((p) => p.almacen_id as string))
  );
  const vendedorIds = Array.from(
    new Set(
      pagina
        .map((p) => p.vendedor_id as string | null)
        .filter((v): v is string => Boolean(v))
    )
  );

  const [clientesRes, almacenesRes, vendedoresRes] = await Promise.all([
    clienteIds.length > 0
      ? supabase
          .from("clientes")
          .select(
            "id, tipo_documento, numero_documento, razon_social, nombre_comercial, es_moroso, bloqueado_venta"
          )
          .in("id", clienteIds)
      : Promise.resolve({ data: [], error: null }),
    almacenIds.length > 0
      ? supabase
          .from("locales_almacenes")
          .select("id, codigo_tienda, nombre")
          .in("id", almacenIds)
      : Promise.resolve({ data: [], error: null }),
    vendedorIds.length > 0
      ? supabase
          .from("perfiles_usuario")
          .select("id, nombres_completos")
          .in("id", vendedorIds)
      : Promise.resolve({ data: [], error: null }),
  ]);

  const mapClientes = new Map(
    (clientesRes.data ?? []).map((c) => [
      c.id as string,
      {
        id: c.id as string,
        tipo_documento: c.tipo_documento as string,
        numero_documento: c.numero_documento as string,
        razon_social: c.razon_social as string,
        nombre_comercial: (c.nombre_comercial as string | null) ?? null,
        es_moroso: Boolean(c.es_moroso),
        bloqueado_venta: Boolean(c.bloqueado_venta),
      },
    ])
  );
  const mapAlmacenes = new Map(
    (almacenesRes.data ?? []).map((a) => [
      a.id as string,
      {
        id: a.id as string,
        codigo_tienda: a.codigo_tienda as string,
        nombre: a.nombre as string,
      },
    ])
  );
  const mapVendedores = new Map(
    (vendedoresRes.data ?? []).map((v) => [
      v.id as string,
      v.nombres_completos as string,
    ])
  );

  const pedidos: PedidoBandejaItemDTO[] = pagina.map((raw) => {
    const dto = sanitizarPedidoPorRol(sesion.rol, raw);
    const vendId = "vendedor_id" in dto ? dto.vendedor_id : null;
    return {
      pedido: dto,
      cliente: mapClientes.get(dto.cliente_id) ?? null,
      almacen: mapAlmacenes.get(dto.almacen_id) ?? null,
      vendedorNombre: vendId ? mapVendedores.get(vendId) ?? null : null,
    };
  });

  const ultimo = pagina[pagina.length - 1];
  const cursorSiguiente =
    hayMas && ultimo
      ? codificarCursor(ultimo.fecha_emision as string, ultimo.id as string)
      : null;

  const payload = asegurarSinClavesSensibles(sesion.rol, {
    pedidos,
    cursorSiguiente,
    correlativosTienda,
    resumenEstado,
    almacenFiltroId: almacenFiltroId ?? null,
  });

  return exito(payload, {
    latenciaMs: Date.now() - inicioMs,
    cursorSiguiente,
  });
}

export interface PedidoAprobacionDTO {
  id: string;
  usuario_id: string;
  usuario_nombre: string;
  rol_aprobador: string;
  es_aprobacion_directa: boolean;
  autorizo_excepcion: boolean;
  motivo: string | null;
  creado_en: string;
}

export interface PedidoDetalleDTO {
  pedido: PedidoSegunRolDTO;
  items: Array<{
    item: ReturnType<typeof sanitizarPedidoItemPorRol>;
    producto: {
      id: string;
      codigo: string;
      descripcion: string;
      marca: string;
      modelo: string | null;
      medida_busqueda: string | null;
      atributo_primario: string | null;
      unidad_medida_sunat: string;
      peso_kg: number;
    } | null;
    stockDisponibleTienda: number;
    zonasAsignadas: Array<{
      id: string;
      zona_id: string;
      codigo_zona: string;
      cantidad_asignada: number;
      cantidad_despachada: number;
    }>;
    stockZonasDisponibles: Array<{
      zona_id: string;
      codigo_zona: string;
      es_zona_defecto: boolean;
      cantidad_fisica: number;
      cantidad_reservada: number;
      cantidad_disponible: number;
    }>;
  }>;
  aprobaciones: PedidoAprobacionDTO[];
  aprobacionesRequeridas: number;
  cliente: {
    id: string;
    tipo_documento: string;
    numero_documento: string;
    razon_social: string;
    nombre_comercial: string | null;
    direccion_fiscal: string;
    ubigeo: string | null;
    email_facturacion: string | null;
    celular: string | null;
    lista_precio_id: string;
    condicion_habitual: string;
    dias_credito_autorizados: number;
    linea_credito_usd: number;
    deuda_actual_usd: number;
    es_moroso: boolean;
    bloqueado_venta: boolean;
    direcciones: Array<{
      id: string;
      etiqueta: string;
      direccion_entrega: string;
      ubigeo: string;
      es_principal: boolean;
    }>;
    contactos: Array<{
      id: string;
      nombres_completos: string;
      dni: string;
      cargo: string | null;
      celular: string | null;
      es_receptor_autorizado: boolean;
    }>;
  } | null;
  agencia: {
    id: string;
    ruc: string;
    razon_social: string;
    direccion_agencia: string;
    ubigeo: string | null;
    telefono: string | null;
  } | null;
  almacen: {
    id: string;
    codigo_tienda: string;
    nombre: string;
    direccion: string;
    ubigeo: string;
  } | null;
  comprobantes: ComprobanteDTO[];
  guias: GuiaRemisionDTO[];
}

export async function obtenerPedidoDetalleAction(
  pedidoId: string
): Promise<Resultado<PedidoDetalleDTO>> {
  const validacion = UuidSchema.safeParse(pedidoId);
  if (!validacion.success) {
    return fallo({
      codigo: "VALIDACION_FALLIDA",
      mensajeUsuario: "Identificador de pedido invalido.",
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

  const { data: pedidoRaw, error: errPed } = await supabase
    .from("v_pedidos_operativos")
    .select("*")
    .eq("id", validacion.data)
    .maybeSingle();

  if (errPed) return fallo(mapearErrorPostgres(errPed));
  if (!pedidoRaw) {
    return fallo({
      codigo: "VALIDACION_FALLIDA",
      mensajeUsuario: "Pedido no encontrado o sin autorizacion para visualizarlo.",
      reintentable: false,
    });
  }

  const pedidoDto = sanitizarPedidoPorRol(sesion.rol, pedidoRaw);

  const [
    itemsRes,
    clienteRes,
    dirsRes,
    contactosRes,
    almacenRes,
    agenciaRes,
    comprobantesRes,
    guiasRes,
  ] = await Promise.all([
    supabase
      .from("v_pedido_items_operativos")
      .select("*")
      .eq("pedido_id", pedidoDto.id)
      .order("numero_linea", { ascending: true }),
    supabase
      .from("clientes")
      .select(
        "id, tipo_documento, numero_documento, razon_social, nombre_comercial, direccion_fiscal, ubigeo, email_facturacion, celular, lista_precio_id, condicion_habitual, dias_credito_autorizados, linea_credito_usd, deuda_actual_usd, es_moroso, bloqueado_venta"
      )
      .eq("id", pedidoDto.cliente_id)
      .maybeSingle(),
    supabase
      .from("direcciones_cliente")
      .select("id, etiqueta, direccion_entrega, ubigeo, es_principal")
      .eq("cliente_id", pedidoDto.cliente_id)
      .eq("activo", true),
    supabase
      .from("contactos_cliente")
      .select("id, nombres_completos, dni, cargo, celular, es_receptor_autorizado")
      .eq("cliente_id", pedidoDto.cliente_id)
      .eq("activo", true),
    supabase
      .from("locales_almacenes")
      .select("id, codigo_tienda, nombre, direccion, ubigeo")
      .eq("id", pedidoDto.almacen_id)
      .maybeSingle(),
    "agencia_transporte_id" in pedidoDto && pedidoDto.agencia_transporte_id
      ? supabase
          .from("agencias_transporte")
          .select("id, ruc, razon_social, direccion_agencia, ubigeo, telefono")
          .eq("id", pedidoDto.agencia_transporte_id)
          .maybeSingle()
      : Promise.resolve({ data: null, error: null }),
    supabase
      .from("comprobantes")
      .select("*")
      .eq("pedido_id", pedidoDto.id)
      .order("fecha_emision", { ascending: false }),
    supabase
      .from("guias_remision")
      .select("*")
      .eq("pedido_id", pedidoDto.id)
      .order("fecha_emision", { ascending: false }),
  ]);

  if (itemsRes.error) return fallo(mapearErrorPostgres(itemsRes.error));

  const itemsRaw = itemsRes.data ?? [];
  const itemIds = itemsRaw.map((i) => i.id as string);
  const productoIds = Array.from(
    new Set(itemsRaw.map((i) => i.producto_id as string))
  );

  const [
    productosRes,
    itemZonasRes,
    stockZonasRes,
    stockAlmacenRes,
    aprobacionesRes,
    configRes,
  ] = await Promise.all([
    productoIds.length > 0
      ? supabase
          .from("productos")
          .select(
            "id, codigo, descripcion, marca, modelo, medida_busqueda, atributo_primario, unidad_medida_sunat, peso_kg"
          )
          .in("id", productoIds)
      : Promise.resolve({ data: [], error: null }),
    itemIds.length > 0
      ? supabase
          .from("pedido_item_zonas")
          .select(
            "id, pedido_item_id, zona_id, cantidad_asignada, cantidad_despachada, zonas_almacen(codigo_zona)"
          )
          .in("pedido_item_id", itemIds)
      : Promise.resolve({ data: [], error: null }),
    productoIds.length > 0 && sesion.rol !== "CAJA_CREDITOS"
      ? supabase
          .from("stock_zona")
          .select(
            "zona_id, producto_id, cantidad_fisica, cantidad_reservada, cantidad_disponible, zonas_almacen(codigo_zona, es_zona_defecto)"
          )
          .eq("almacen_id", pedidoDto.almacen_id)
          .in("producto_id", productoIds)
      : Promise.resolve({ data: [], error: null }),
    productoIds.length > 0
      ? supabase
          .from("v_stock_comercial")
          .select("producto_id, stock_disponible")
          .eq("almacen_id", pedidoDto.almacen_id)
          .in("producto_id", productoIds)
      : Promise.resolve({ data: [], error: null }),
    supabase
      .from("pedido_aprobaciones")
      .select(
        "id, usuario_id, usuario_nombre, rol_aprobador, es_aprobacion_directa, autorizo_excepcion, motivo, creado_en"
      )
      .eq("pedido_id", pedidoDto.id)
      .order("creado_en", { ascending: true }),
    obtenerConfiguracionOperativaAction(pedidoDto.empresa_id),
  ]);

  const mapStockAlmacen = new Map<string, number>(
    (stockAlmacenRes.data ?? []).map((s) => [
      s.producto_id as string,
      Number(s.stock_disponible ?? 0),
    ])
  );

  const mapProductos = new Map(
    (productosRes.data ?? []).map((p) => [
      p.id as string,
      {
        id: p.id as string,
        codigo: p.codigo as string,
        descripcion: p.descripcion as string,
        marca: p.marca as string,
        modelo: (p.modelo as string | null) ?? null,
        medida_busqueda: (p.medida_busqueda as string | null) ?? null,
        atributo_primario: (p.atributo_primario as string | null) ?? null,
        unidad_medida_sunat: p.unidad_medida_sunat as string,
        peso_kg: Number(p.peso_kg ?? 0),
      },
    ])
  );

  const mapItemZonas = new Map<
    string,
    PedidoDetalleDTO["items"][number]["zonasAsignadas"]
  >();
  for (const iz of itemZonasRes.data ?? []) {
    const rel = iz.zonas_almacen as
      | { codigo_zona?: string }
      | { codigo_zona?: string }[]
      | null;
    const codigoZona = Array.isArray(rel)
      ? rel[0]?.codigo_zona ?? ""
      : rel?.codigo_zona ?? "";
    const piId = iz.pedido_item_id as string;
    const arr = mapItemZonas.get(piId) ?? [];
    arr.push({
      id: iz.id as string,
      zona_id: iz.zona_id as string,
      codigo_zona: codigoZona,
      cantidad_asignada: Number(iz.cantidad_asignada),
      cantidad_despachada: Number(iz.cantidad_despachada),
    });
    mapItemZonas.set(piId, arr);
  }

  const mapStockZonas = new Map<
    string,
    PedidoDetalleDTO["items"][number]["stockZonasDisponibles"]
  >();
  for (const sz of stockZonasRes.data ?? []) {
    const rel = sz.zonas_almacen as
      | { codigo_zona?: string; es_zona_defecto?: boolean }
      | { codigo_zona?: string; es_zona_defecto?: boolean }[]
      | null;
    const zInfo = Array.isArray(rel) ? rel[0] : rel;
    const pid = sz.producto_id as string;
    const arr = mapStockZonas.get(pid) ?? [];
    arr.push({
      zona_id: sz.zona_id as string,
      codigo_zona: zInfo?.codigo_zona ?? "",
      es_zona_defecto: Boolean(zInfo?.es_zona_defecto),
      cantidad_fisica: Number(sz.cantidad_fisica),
      cantidad_reservada: Number(sz.cantidad_reservada),
      cantidad_disponible: Number(sz.cantidad_disponible),
    });
    mapStockZonas.set(pid, arr);
  }

  const items = itemsRaw.map((rawItem) => {
    const itemDto = sanitizarPedidoItemPorRol(sesion.rol, rawItem);
    const zonasItem = mapStockZonas.get(itemDto.producto_id) ?? [];
    const stockBase =
      mapStockAlmacen.get(itemDto.producto_id) ??
      zonasItem.reduce((acc, z) => acc + Number(z.cantidad_disponible ?? 0), 0);
    const stockDisponibleTienda =
      pedidoDto.estado === "SEPARADO"
        ? stockBase + Number(itemDto.cantidad)
        : stockBase;
    return {
      item: itemDto,
      producto: mapProductos.get(itemDto.producto_id) ?? null,
      stockDisponibleTienda,
      zonasAsignadas: mapItemZonas.get(itemDto.id) ?? [],
      stockZonasDisponibles: zonasItem,
    };
  });

  const cli = clienteRes.data;
  const cliente = cli
    ? {
        id: cli.id as string,
        tipo_documento: cli.tipo_documento as string,
        numero_documento: cli.numero_documento as string,
        razon_social: cli.razon_social as string,
        nombre_comercial: (cli.nombre_comercial as string | null) ?? null,
        direccion_fiscal: cli.direccion_fiscal as string,
        ubigeo: (cli.ubigeo as string | null) ?? null,
        email_facturacion: (cli.email_facturacion as string | null) ?? null,
        celular: (cli.celular as string | null) ?? null,
        lista_precio_id: cli.lista_precio_id as string,
        condicion_habitual: cli.condicion_habitual as string,
        dias_credito_autorizados: Number(cli.dias_credito_autorizados ?? 0),
        linea_credito_usd: Number(cli.linea_credito_usd ?? 0),
        deuda_actual_usd: Number(cli.deuda_actual_usd ?? 0),
        es_moroso: Boolean(cli.es_moroso),
        bloqueado_venta: Boolean(cli.bloqueado_venta),
        direcciones: (dirsRes.data ?? []).map((d) => ({
          id: d.id as string,
          etiqueta: d.etiqueta as string,
          direccion_entrega: d.direccion_entrega as string,
          ubigeo: d.ubigeo as string,
          es_principal: Boolean(d.es_principal),
        })),
        contactos: (contactosRes.data ?? []).map((c) => ({
          id: c.id as string,
          nombres_completos: c.nombres_completos as string,
          dni: c.dni as string,
          cargo: (c.cargo as string | null) ?? null,
          celular: (c.celular as string | null) ?? null,
          es_receptor_autorizado: Boolean(c.es_receptor_autorizado),
        })),
      }
    : null;

  const aprobaciones: PedidoAprobacionDTO[] = (aprobacionesRes.data ?? []).map(
    (a) => ({
      id: a.id as string,
      usuario_id: a.usuario_id as string,
      usuario_nombre: a.usuario_nombre as string,
      rol_aprobador: a.rol_aprobador as string,
      es_aprobacion_directa: Boolean(a.es_aprobacion_directa),
      autorizo_excepcion: Boolean(a.autorizo_excepcion),
      motivo: (a.motivo as string | null) ?? null,
      creado_en: a.creado_en as string,
    })
  );

  const aprobacionesRequeridas = configRes.ok
    ? configRes.datos.aprobaciones_requeridas_pedido
    : 1;

  const detalle: PedidoDetalleDTO = {
    pedido: pedidoDto,
    items,
    aprobaciones,
    aprobacionesRequeridas,
    cliente,
    agencia: agenciaRes.data
      ? {
          id: agenciaRes.data.id as string,
          ruc: agenciaRes.data.ruc as string,
          razon_social: agenciaRes.data.razon_social as string,
          direccion_agencia: agenciaRes.data.direccion_agencia as string,
          ubigeo: (agenciaRes.data.ubigeo as string | null) ?? null,
          telefono: (agenciaRes.data.telefono as string | null) ?? null,
        }
      : null,
    almacen: almacenRes.data
      ? {
          id: almacenRes.data.id as string,
          codigo_tienda: almacenRes.data.codigo_tienda as string,
          nombre: almacenRes.data.nombre as string,
          direccion: almacenRes.data.direccion as string,
          ubigeo: almacenRes.data.ubigeo as string,
        }
      : null,
    comprobantes: (comprobantesRes.data ?? []).map((c) =>
      ComprobanteDTOSchema.parse(c)
    ),
    guias: (guiasRes.data ?? []).map((g) => GuiaRemisionDTOSchema.parse(g)),
  };

  return exito(asegurarSinClavesSensibles(sesion.rol, detalle));
}

export async function guardarPedidoAction(
  input: GuardarPedidoInput
): Promise<Resultado<PedidoSegunRolDTO>> {
  const validacion = GuardarPedidoSchema.safeParse(input);
  if (!validacion.success) {
    return fallo({
      codigo: "VALIDACION_FALLIDA",
      mensajeUsuario:
        validacion.error.issues[0]?.message ??
        "Datos de pedido invalidos. Verifique cabecera e items.",
      reintentable: false,
    });
  }

  const sesionRes = await requerirSesion([
    "ADMIN",
    "VENDEDOR",
    "CAJA_CREDITOS",
  ]);
  if (!sesionRes.ok) return sesionRes;

  const sesion = sesionRes.datos;
  const d = validacion.data;

  const configRes = await obtenerConfiguracionOperativaAction(
    d.cabecera.empresaId
  );
  if (configRes.ok) {
    if (
      d.accion === "GUARDAR_BORRADOR" &&
      !configRes.datos.habilitar_borradores_ventas
    ) {
      return fallo({
        codigo: "NO_AUTORIZADO",
        mensajeUsuario:
          "La creacion de borradores en ventas esta desactivada en Configuracion.",
        reintentable: false,
      });
    }
    if (
      d.cabecera.esExportacionFob &&
      !configRes.datos.habilitar_exportacion_fob
    ) {
      return fallo({
        codigo: "NO_AUTORIZADO",
        mensajeUsuario:
          "La exportacion FOB esta desactivada en Configuracion.",
        reintentable: false,
      });
    }
  }

  const supabase = await crearClienteSupabaseServer();

  const pCabecera = {
    empresa_id: d.cabecera.empresaId,
    almacen_id: d.cabecera.almacenId,
    cliente_id: d.cabecera.clienteId,
    vendedor_id: d.cabecera.vendedorId ?? sesion.usuarioId,
    condicion_venta: d.cabecera.condicionVenta,
    dias_vencimiento: d.cabecera.diasVencimiento,
    modalidad_cobro_credito: d.cabecera.modalidadCobroCredito ?? null,
    lista_precio_id: d.cabecera.listaPrecioId ?? null,
    moneda_facturacion: d.cabecera.monedaFacturacion,
    es_exportacion_fob: d.cabecera.esExportacionFob,
    orden_compra_cliente: d.cabecera.ordenCompraCliente ?? null,
    observaciones_despacho_pago: d.cabecera.observacionesDespachoPago ?? null,
    requiere_guia: d.cabecera.requiereGuia,
    punto_entrega_direccion: d.cabecera.puntoEntregaDireccion ?? null,
    punto_entrega_ubigeo: d.cabecera.puntoEntregaUbigeo ?? null,
    receptor_nombre: d.cabecera.receptorNombre ?? null,
    receptor_dni: d.cabecera.receptorDni ?? null,
    agencia_transporte_id: d.cabecera.agenciaTransporteId ?? null,
    tipo_transporte: d.cabecera.tipoTransporte,
    fecha_despacho_programada: d.cabecera.fechaDespachoProgramada ?? null,
  };

  if (sesion.rol !== "ADMIN" && d.cabecera.tipoTransporte === "PUBLICO" && !d.pedidoId) {
    return fallo({
      codigo: "NO_AUTORIZADO",
      mensajeUsuario: "Solo el rol ADMIN puede asignar transporte PUBLICO.",
      reintentable: false,
    });
  }

  const pItems = d.items.map((it) => ({
    producto_id: it.productoId,
    cantidad: it.cantidad,
    pu_usd_con_igv: it.puUsdConIgv,
    zonas: it.zonas.map((z) => ({
      zona_id: z.zonaId,
      cantidad_asignada: z.cantidadAsignada,
    })),
  }));

  const { data: rpcRes, error: errRpc } = await supabase.rpc(
    "rpc_guardar_o_separar_pedido",
    {
      p_pedido_id: d.pedidoId ?? null,
      p_cabecera: pCabecera,
      p_items: pItems,
      p_accion: d.accion,
      p_idempotency_key: d.idempotencyKey,
    }
  );

  if (errRpc) {
    return fallo(mapearErrorPostgres(errRpc));
  }

  const resMeta = rpcRes as {
    pedido_id?: string;
    total_usd?: number;
  } | null;
  const pedidoOutId = resMeta?.pedido_id;
  if (!pedidoOutId) {
    return fallo({
      codigo: "ERROR_INTERNO",
      mensajeUsuario: "No se pudo recuperar el pedido guardado.",
      reintentable: false,
    });
  }

  const totalRpcUsd = Number(resMeta?.total_usd ?? 0);
  const adelantoClamped =
    d.accion === "GENERAR_SEPARACION"
      ? Number(
          Math.min(totalRpcUsd, Math.max(0, d.cabecera.adelantoUsd ?? 0)).toFixed(2)
        )
      : 0;

  const patchPedido: Record<string, unknown> = {};
  if (d.accion === "GENERAR_SEPARACION" || adelantoClamped > 0) {
    patchPedido.adelanto_usd = adelantoClamped;
  }
  if (d.cabecera.notaRuta !== undefined) {
    patchPedido.nota_ruta = d.cabecera.notaRuta.trim() || null;
  }
  if (Object.keys(patchPedido).length > 0) {
    await obtenerClienteSupabaseAdmin()
      .from("pedidos")
      .update(patchPedido)
      .eq("id", pedidoOutId);
  }

  const { data: pedidoRow, error: errFetch } = await supabase
    .from("v_pedidos_operativos")
    .select("*")
    .eq("id", pedidoOutId)
    .single();

  if (errFetch || !pedidoRow) {
    return fallo(mapearErrorPostgres(errFetch));
  }

  await invalidarConteoPortalPendientes();
  const dto = sanitizarPedidoPorRol(sesion.rol, pedidoRow);
  return exito(asegurarSinClavesSensibles(sesion.rol, dto));
}

export async function aprobarPedidoAction(
  input: AprobarPedidoInput
): Promise<
  Resultado<{
    pedido: PedidoSegunRolDTO;
    aprobacionesActuales: number;
    aprobacionesRequeridas: number;
    confirmacionInmediata: boolean;
  }>
> {
  const validacion = AprobarPedidoSchema.safeParse(input);
  if (!validacion.success) {
    return fallo({
      codigo: "VALIDACION_FALLIDA",
      mensajeUsuario:
        validacion.error.issues[0]?.message ?? "Parametros de aprobacion invalidos.",
      reintentable: false,
    });
  }

  const sesionRes = await requerirSesion([
    "ADMIN",
    "CAJA_CREDITOS",
    "VENDEDOR",
  ]);
  if (!sesionRes.ok) return sesionRes;

  const sesion = sesionRes.datos;
  const d = validacion.data;
  const supabase = await crearClienteSupabaseServer();

  const { data: rpcData, error: errRpc } = await supabase.rpc(
    "rpc_aprobar_pedido",
    {
      p_pedido_id: d.pedidoId,
      p_autorizar_excepcion: d.autorizarExcepcion,
      p_motivo_autorizacion: d.motivo ?? null,
    }
  );

  if (errRpc) {
    return fallo(mapearErrorPostgres(errRpc));
  }

  const { data: pedidoRow, error: errFetch } = await supabase
    .from("v_pedidos_operativos")
    .select("*")
    .eq("id", d.pedidoId)
    .single();

  if (errFetch || !pedidoRow) {
    return fallo(mapearErrorPostgres(errFetch));
  }

  await invalidarConteoPortalPendientes();
  const dto = sanitizarPedidoPorRol(sesion.rol, pedidoRow);
  const rpcObj = (rpcData ?? {}) as {
    aprobaciones_actuales?: number;
    aprobaciones_requeridas?: number;
    confirmacion_inmediata?: boolean;
  };
  return exito({
    pedido: asegurarSinClavesSensibles(sesion.rol, dto),
    aprobacionesActuales: Number(rpcObj.aprobaciones_actuales ?? 1),
    aprobacionesRequeridas: Number(rpcObj.aprobaciones_requeridas ?? 1),
    confirmacionInmediata: Boolean(rpcObj.confirmacion_inmediata),
  });
}

export async function rechazarPedidoAction(input: {
  pedidoId: string;
  motivo: string;
}): Promise<Resultado<{ pedidoId: string; estado: string }>> {
  const validId = UuidSchema.safeParse(input.pedidoId);
  const motivo = input.motivo.trim();
  if (!validId.success || motivo.length < 3) {
    return fallo({
      codigo: "VALIDACION_FALLIDA",
      mensajeUsuario: "Indica un motivo de rechazo de al menos 3 caracteres.",
      reintentable: false,
    });
  }

  const sesionRes = await requerirSesion(["ADMIN", "CAJA_CREDITOS"]);
  if (!sesionRes.ok) return sesionRes;

  const supabase = await crearClienteSupabaseServer();
  const { error } = await supabase.rpc("rpc_rechazar_pedido", {
    p_pedido_id: validId.data,
    p_motivo: motivo,
  });

  if (error) return fallo(mapearErrorPostgres(error));

  await invalidarConteoPortalPendientes();
  return exito({ pedidoId: validId.data, estado: "RECHAZADO" });
}

const LimpiarBandejaSchema = z.object({
  estados: z
    .array(
      z.enum([
        "BORRADOR",
        "PROFORMA",
        "PENDIENTE_APROBACION",
        "FACTURADO",
        "ANULADO",
        "RECHAZADO",
      ])
    )
    .min(1, "Selecciona al menos un estado para limpiar."),
  almacenId: UuidSchema.nullable().optional(),
});

export async function limpiarBandejaPorEstadoAction(
  input: z.input<typeof LimpiarBandejaSchema>
): Promise<Resultado<{ limpiados: number }>> {
  const validacion = LimpiarBandejaSchema.safeParse(input);
  if (!validacion.success) {
    return fallo({
      codigo: "VALIDACION_FALLIDA",
      mensajeUsuario:
        validacion.error.issues[0]?.message ?? "Parametros invalidos.",
      reintentable: false,
    });
  }

  const sesionRes = await requerirSesion(["ADMIN"]);
  if (!sesionRes.ok) return sesionRes;

  const d = validacion.data;
  const supabase = await crearClienteSupabaseServer();
  const { data: rpcData, error: errRpc } = await supabase.rpc(
    "rpc_limpiar_bandeja_por_estado",
    {
      p_estados: d.estados,
      p_almacen_id: d.almacenId ?? null,
    }
  );

  if (errRpc) {
    return fallo(mapearErrorPostgres(errRpc));
  }

  const resObj = (rpcData ?? {}) as { limpiados?: number };
  return exito({
    limpiados: Number(resObj.limpiados ?? 0),
  });
}

export async function editarPedidoAprobadoAdminAction(
  input: GuardarPedidoInput
): Promise<Resultado<PedidoSegunRolDTO>> {
  const validacion = GuardarPedidoSchema.safeParse(input);
  if (!validacion.success) {
    return fallo({
      codigo: "VALIDACION_FALLIDA",
      mensajeUsuario:
        validacion.error.issues[0]?.message ?? "Datos del pedido invalidos.",
      reintentable: false,
    });
  }

  const sesionRes = await requerirSesion(["ADMIN"]);
  if (!sesionRes.ok) return sesionRes;
  const sesion = sesionRes.datos;
  const d = validacion.data;

  if (!d.pedidoId) {
    return fallo({
      codigo: "VALIDACION_FALLIDA",
      mensajeUsuario: "Se requiere el identificador del pedido aprobado.",
      reintentable: false,
    });
  }

  const supabase = await crearClienteSupabaseServer();
  const pCabecera = {
    empresa_id: d.cabecera.empresaId,
    almacen_id: d.cabecera.almacenId,
    cliente_id: d.cabecera.clienteId,
    vendedor_id: d.cabecera.vendedorId ?? sesion.usuarioId,
    condicion_venta: d.cabecera.condicionVenta,
    dias_vencimiento:
      d.cabecera.condicionVenta === "CREDITO" ? d.cabecera.diasVencimiento : 0,
    modalidad_cobro_credito:
      d.cabecera.condicionVenta === "CREDITO"
        ? d.cabecera.modalidadCobroCredito ?? null
        : null,
    lista_precio_id: d.cabecera.listaPrecioId ?? null,
    moneda_facturacion: d.cabecera.monedaFacturacion,
    es_exportacion_fob: d.cabecera.esExportacionFob,
    orden_compra_cliente: d.cabecera.ordenCompraCliente ?? null,
    observaciones_despacho_pago: d.cabecera.observacionesDespachoPago ?? null,
    requiere_guia: d.cabecera.requiereGuia,
    punto_entrega_direccion: d.cabecera.puntoEntregaDireccion ?? null,
    punto_entrega_ubigeo: d.cabecera.puntoEntregaUbigeo ?? null,
    receptor_nombre: d.cabecera.receptorNombre ?? null,
    receptor_dni: d.cabecera.receptorDni ?? null,
    agencia_transporte_id: d.cabecera.agenciaTransporteId ?? null,
    tipo_transporte: d.cabecera.tipoTransporte,
    fecha_despacho_programada: d.cabecera.fechaDespachoProgramada ?? null,
    nota_ruta: d.cabecera.notaRuta?.trim() || null,
  };

  const pItems = d.items.map((it) => ({
    producto_id: it.productoId,
    cantidad: it.cantidad,
    pu_usd_con_igv: it.puUsdConIgv,
    zonas: it.zonas.map((z) => ({
      zona_id: z.zonaId,
      cantidad_asignada: z.cantidadAsignada,
    })),
  }));

  const { data: rpcRes, error: errRpc } = await supabase.rpc(
    "rpc_editar_pedido_aprobado_admin",
    {
      p_pedido_id: d.pedidoId,
      p_cabecera: pCabecera,
      p_items: pItems,
    }
  );

  if (errRpc) {
    return fallo(mapearErrorPostgres(errRpc));
  }

  const resMeta = rpcRes as { total_usd?: number } | null;
  const totalRpcUsd = Number(resMeta?.total_usd ?? 0);
  if (d.cabecera.adelantoUsd !== undefined) {
    const adelantoClamped = Number(
      Math.min(totalRpcUsd, Math.max(0, d.cabecera.adelantoUsd)).toFixed(2)
    );
    await obtenerClienteSupabaseAdmin()
      .from("pedidos")
      .update({ adelanto_usd: adelantoClamped })
      .eq("id", d.pedidoId);
  }

  const { data: pedidoRow, error: errFetch } = await supabase
    .from("v_pedidos_operativos")
    .select("*")
    .eq("id", d.pedidoId)
    .single();

  if (errFetch || !pedidoRow) {
    return fallo(mapearErrorPostgres(errFetch));
  }

  await invalidarConteoPortalPendientes();
  const dto = sanitizarPedidoPorRol(sesion.rol, pedidoRow);
  return exito(asegurarSinClavesSensibles(sesion.rol, dto));
}
