"use server";

import { z } from "zod";
import { crearClienteSupabaseServer } from "@/server/db/supabase-server";
import { obtenerClienteSupabaseAdmin } from "@/server/db/supabase-admin";
import { requerirSesion } from "@/server/security/sesion-actual";
import {
  AlmacenDTOSchema,
  asegurarSinClavesSensibles,
  GuiaRemisionDTOSchema,
  sanitizarImportacionPorRol,
  sanitizarKardexPorRol,
  type AlmacenDTO,
  type GuiaRemisionDTO,
  type KardexSegunRolDTO,
} from "@/server/security/redact";
import { UuidSchema } from "@/lib/validaciones/comunes";
import {
  CACHE_TAGS,
  invalidarTagsCache,
} from "@/server/cache/vercel-cache";
import {
  CambiarEstadoZonaAlmacenSchema,
  EstadoDespachoGuiaSchema,
  FiltroKardexSchema,
  GuardarImportacionSchema,
  GuardarZonaAlmacenSchema,
  MovimientoAlmacenZonasSchema,
  type CambiarEstadoZonaAlmacenInput,
  type EstadoDespachoGuia,
  type FiltroKardexInput,
  type GuardarImportacionInput,
  type GuardarZonaAlmacenInput,
  type MovimientoAlmacenZonasInput,
} from "@/lib/validaciones/almacen";
import {
  LiberarPedidoSchema,
  type LiberarPedidoInput,
} from "@/lib/validaciones/pedidos";
import {
  exito,
  fallo,
  mapearErrorPostgres,
  type Resultado,
} from "@/lib/resultado";

export interface ZonaAlmacenDTO {
  id: string;
  almacen_id: string;
  codigo_zona: string;
  nombre: string | null;
  pasillo: string | null;
  nivel: string | null;
  capacidad_max_unidades: number | null;
  es_zona_defecto: boolean;
  activo: boolean;
  unidadesActuales: number;
}

export interface StockZonaDetalleDTO {
  id: string;
  almacen_id: string;
  zona_id: string;
  codigo_zona: string;
  es_zona_defecto: boolean;
  producto_id: string;
  producto_codigo: string;
  producto_descripcion: string;
  producto_marca: string;
  producto_medida: string | null;
  cantidad_fisica: number;
  cantidad_reservada: number;
  cantidad_disponible: number;
  actualizado_en: string;
}

export async function listarStockPorZonasAction(
  almacenId?: string | null,
  q: string = ""
): Promise<
  Resultado<{
    almacenId: string | null;
    zonas: ZonaAlmacenDTO[];
    items: StockZonaDetalleDTO[];
    resumenInvariante: {
      totalEnZonas: number;
      totalEnAlmacen: number;
      cuadraExacto: boolean;
    };
  }>
> {
  const sesionRes = await requerirSesion(["ADMIN", "ALMACENERO", "VENDEDOR"]);
  if (!sesionRes.ok) return sesionRes;

  const sesion = sesionRes.datos;
  const almResuelto = almacenId ?? sesion.almacenActivoId ?? null;
  if (!almResuelto || !UuidSchema.safeParse(almResuelto).success) {
    return fallo({
      codigo: "VALIDACION_FALLIDA",
      mensajeUsuario: "Debe seleccionar un almacen valido.",
      reintentable: false,
    });
  }

  const supabase = await crearClienteSupabaseServer();
  const termino = q.replace(/[%(),]/g, " ").trim().toUpperCase();

  const [zonasRes, stockZonaRes, stockAlmRes] = await Promise.all([
    supabase
      .from("zonas_almacen")
      .select(
        "id, almacen_id, codigo_zona, nombre, pasillo, nivel, capacidad_max_unidades, es_zona_defecto, activo"
      )
      .eq("almacen_id", almResuelto)
      .order("activo", { ascending: false })
      .order("es_zona_defecto", { ascending: false })
      .order("codigo_zona", { ascending: true }),
    supabase
      .from("stock_zona")
      .select(
        "id, almacen_id, zona_id, producto_id, cantidad_fisica, cantidad_reservada, cantidad_disponible, actualizado_en"
      )
      .eq("almacen_id", almResuelto)
      .gt("cantidad_fisica", 0),
    supabase
      .from("v_stock_comercial")
      .select("producto_id, stock_fisico")
      .eq("almacen_id", almResuelto),
  ]);

  if (zonasRes.error) return fallo(mapearErrorPostgres(zonasRes.error));
  if (stockZonaRes.error) return fallo(mapearErrorPostgres(stockZonaRes.error));
  if (stockAlmRes.error) return fallo(mapearErrorPostgres(stockAlmRes.error));

  const szRows = stockZonaRes.data ?? [];
  const prodIds = Array.from(new Set(szRows.map((s) => s.producto_id as string)));

  const { data: prodsRaw, error: errProd } =
    prodIds.length > 0
      ? await supabase
          .from("productos")
          .select("id, codigo, descripcion, marca, medida_busqueda")
          .in("id", prodIds)
      : { data: [], error: null };

  if (errProd) return fallo(mapearErrorPostgres(errProd));

  const mapProds = new Map(
    (prodsRaw ?? []).map((p) => [
      p.id as string,
      {
        codigo: p.codigo as string,
        descripcion: p.descripcion as string,
        marca: p.marca as string,
        medida_busqueda: (p.medida_busqueda as string | null) ?? null,
      },
    ])
  );

  const mapZonasBase = new Map(
    (zonasRes.data ?? []).map((z) => [
      z.id as string,
      {
        codigo_zona: z.codigo_zona as string,
        es_zona_defecto: Boolean(z.es_zona_defecto),
      },
    ])
  );

  const unidadesPorZona = new Map<string, number>();
  let totalEnZonas = 0;

  const itemsAll: StockZonaDetalleDTO[] = szRows.map((sz) => {
    const zInfo = mapZonasBase.get(sz.zona_id as string);
    const pInfo = mapProds.get(sz.producto_id as string);
    const fisica = Number(sz.cantidad_fisica ?? 0);
    totalEnZonas += fisica;
    unidadesPorZona.set(
      sz.zona_id as string,
      (unidadesPorZona.get(sz.zona_id as string) ?? 0) + fisica
    );

    return {
      id: sz.id as string,
      almacen_id: sz.almacen_id as string,
      zona_id: sz.zona_id as string,
      codigo_zona: zInfo?.codigo_zona ?? "",
      es_zona_defecto: zInfo?.es_zona_defecto ?? false,
      producto_id: sz.producto_id as string,
      producto_codigo: pInfo?.codigo ?? "",
      producto_descripcion: pInfo?.descripcion ?? "",
      producto_marca: pInfo?.marca ?? "",
      producto_medida: pInfo?.medida_busqueda ?? null,
      cantidad_fisica: fisica,
      cantidad_reservada: Number(sz.cantidad_reservada ?? 0),
      cantidad_disponible: Number(sz.cantidad_disponible ?? 0),
      actualizado_en: sz.actualizado_en as string,
    };
  });

  const itemsFiltrados =
    termino.length > 0
      ? itemsAll.filter(
          (it) =>
            it.producto_codigo.toUpperCase().includes(termino) ||
            it.producto_descripcion.toUpperCase().includes(termino) ||
            it.producto_marca.toUpperCase().includes(termino) ||
            it.codigo_zona.toUpperCase().includes(termino) ||
            (it.producto_medida ?? "").toUpperCase().includes(termino)
        )
      : itemsAll;

  itemsFiltrados.sort((a, b) =>
    a.codigo_zona.localeCompare(b.codigo_zona) ||
    a.producto_codigo.localeCompare(b.producto_codigo)
  );

  const zonas: ZonaAlmacenDTO[] = (zonasRes.data ?? []).map((z) => ({
    id: z.id as string,
    almacen_id: z.almacen_id as string,
    codigo_zona: z.codigo_zona as string,
    nombre: (z.nombre as string | null) ?? null,
    pasillo: (z.pasillo as string | null) ?? null,
    nivel: (z.nivel as string | null) ?? null,
    capacidad_max_unidades:
      z.capacidad_max_unidades !== null
        ? Number(z.capacidad_max_unidades)
        : null,
    es_zona_defecto: Boolean(z.es_zona_defecto),
    activo: Boolean(z.activo ?? true),
    unidadesActuales: unidadesPorZona.get(z.id as string) ?? 0,
  }));

  const totalEnAlmacen = (stockAlmRes.data ?? []).reduce(
    (acc, r) => acc + Number(r.stock_fisico ?? 0),
    0
  );

  const payload = asegurarSinClavesSensibles(sesion.rol, {
    almacenId: almResuelto,
    zonas,
    items: itemsFiltrados,
    resumenInvariante: {
      totalEnZonas,
      totalEnAlmacen,
      cuadraExacto: totalEnZonas === totalEnAlmacen,
    },
  });

  return exito(payload);
}

export async function guardarZonaAlmacenAction(
  input: GuardarZonaAlmacenInput
): Promise<Resultado<ZonaAlmacenDTO>> {
  const validacion = GuardarZonaAlmacenSchema.safeParse(input);
  if (!validacion.success) {
    return fallo({
      codigo: "VALIDACION_FALLIDA",
      mensajeUsuario:
        validacion.error.issues[0]?.message ??
        "Datos de zona de almacen invalidos.",
      reintentable: false,
    });
  }

  const sesionRes = await requerirSesion(["ADMIN", "ALMACENERO"]);
  if (!sesionRes.ok) return sesionRes;

  const sesion = sesionRes.datos;
  const v = validacion.data;
  if (
    sesion.rol === "ALMACENERO" &&
    !sesion.perfil.almacenes_autorizados.includes(v.almacenId)
  ) {
    return fallo({
      codigo: "NO_AUTORIZADO",
      mensajeUsuario: "No tiene autorizacion para gestionar zonas en esta sede.",
      reintentable: false,
    });
  }

  const supabase = await crearClienteSupabaseServer();
  const { data, error } = await supabase.rpc("rpc_guardar_zona_almacen", {
    p_zona_id: v.zonaId ?? null,
    p_almacen_id: v.almacenId,
    p_codigo_zona: v.codigoZona,
    p_nombre: v.nombre ?? null,
    p_pasillo: v.pasillo ?? null,
    p_nivel: v.nivel ?? null,
    p_capacidad_max_unidades:
      v.capacidadMaxUnidades === undefined ? null : v.capacidadMaxUnidades,
    p_es_zona_defecto: v.esZonaDefecto,
  });

  if (error) return fallo(mapearErrorPostgres(error));

  await invalidarTagsCache([CACHE_TAGS.MAESTROS_PEDIDO]);

  const row = (data ?? {}) as Record<string, unknown>;
  return exito({
    id: String(row.id),
    almacen_id: String(row.almacen_id),
    codigo_zona: String(row.codigo_zona),
    nombre: (row.nombre as string | null) ?? null,
    pasillo: (row.pasillo as string | null) ?? null,
    nivel: (row.nivel as string | null) ?? null,
    capacidad_max_unidades:
      row.capacidad_max_unidades !== null && row.capacidad_max_unidades !== undefined
        ? Number(row.capacidad_max_unidades)
        : null,
    es_zona_defecto: Boolean(row.es_zona_defecto),
    activo: Boolean(row.activo ?? true),
    unidadesActuales: 0,
  });
}

export async function cambiarEstadoZonaAlmacenAction(
  input: CambiarEstadoZonaAlmacenInput
): Promise<Resultado<{ id: string; activo: boolean }>> {
  const validacion = CambiarEstadoZonaAlmacenSchema.safeParse(input);
  if (!validacion.success) {
    return fallo({
      codigo: "VALIDACION_FALLIDA",
      mensajeUsuario:
        validacion.error.issues[0]?.message ?? "Solicitud de estado invalida.",
      reintentable: false,
    });
  }

  const sesionRes = await requerirSesion(["ADMIN", "ALMACENERO"]);
  if (!sesionRes.ok) return sesionRes;

  const supabase = await crearClienteSupabaseServer();
  const { data, error } = await supabase.rpc("rpc_cambiar_estado_zona_almacen", {
    p_zona_id: validacion.data.zonaId,
    p_activo: validacion.data.activo,
    p_motivo:
      validacion.data.motivo ??
      (validacion.data.activo ? "Reactivacion de zona" : "Desactivacion de zona"),
  });

  if (error) return fallo(mapearErrorPostgres(error));

  await invalidarTagsCache([CACHE_TAGS.MAESTROS_PEDIDO]);

  const row = (data ?? {}) as Record<string, unknown>;
  return exito({
    id: String(row.id ?? validacion.data.zonaId),
    activo: Boolean(row.activo ?? validacion.data.activo),
  });
}

export async function ejecutarMovimientoAlmacenAction(
  input: MovimientoAlmacenZonasInput
): Promise<
  Resultado<{
    referenciaId: string;
    tipoOperacion: string;
    movimientosGenerados: number;
  }>
> {
  const validacion = MovimientoAlmacenZonasSchema.safeParse(input);
  if (!validacion.success) {
    return fallo({
      codigo: "VALIDACION_FALLIDA",
      mensajeUsuario:
        validacion.error.issues[0]?.message ??
        "Datos de movimiento de almacen invalidos.",
      reintentable: false,
    });
  }

  const sesionRes = await requerirSesion(["ADMIN", "ALMACENERO"]);
  if (!sesionRes.ok) return sesionRes;

  const sesion = sesionRes.datos;
  const d = validacion.data;
  const supabase = await crearClienteSupabaseServer();

  const pItems = d.items.map((it) => ({
    producto_id: it.productoId,
    zona_origen_id: it.zonaOrigenId,
    zona_destino_id: it.zonaDestinoId ?? null,
    cantidad: it.cantidad,
    // Solo ADMIN puede inyectar costo unitario manual en notas de ingreso
    costo_unitario_usd: sesion.rol === "ADMIN" ? it.costoUnitarioUsd : 0,
  }));

  const { data: rpcData, error } = await supabase.rpc(
    "rpc_movimiento_almacen_zonas",
    {
      p_tipo_operacion: d.tipoOperacion,
      p_empresa_id: d.empresaId,
      p_almacen_origen_id: d.almacenOrigenId,
      p_almacen_destino_id: d.almacenDestinoId ?? null,
      p_motivo: d.motivo,
      p_documento_soporte: d.documentoSoporte,
      p_items: pItems,
    }
  );

  if (error) {
    return fallo(mapearErrorPostgres(error));
  }

  const resObj = rpcData as {
    referencia_id?: string;
    tipo_operacion?: string;
    movimientos_generados?: number;
  } | null;

  return exito({
    referenciaId: resObj?.referencia_id ?? "",
    tipoOperacion: resObj?.tipo_operacion ?? d.tipoOperacion,
    movimientosGenerados: Number(resObj?.movimientos_generados ?? 0),
  });
}

export interface TrasladoEnTransitoDTO {
  id: string;
  numero_traslado: number;
  almacen_origen_id: string;
  almacen_origen_nombre: string;
  almacen_destino_id: string;
  almacen_destino_nombre: string;
  motivo: string;
  despachado_en: string | null;
  items: Array<{
    id: string;
    producto_id: string;
    producto_codigo: string;
    producto_descripcion: string;
    cantidad_enviada: number;
  }>;
}

export async function listarTrasladosEnTransitoAction(
  almacenId?: string
): Promise<Resultado<TrasladoEnTransitoDTO[]>> {
  const sesionRes = await requerirSesion(["ADMIN", "ALMACENERO"]);
  if (!sesionRes.ok) return sesionRes;
  const sesion = sesionRes.datos;
  const supabase = await crearClienteSupabaseServer();

  let q = supabase
    .from("traslados_almacen")
    .select(
      "id, numero_traslado, almacen_origen_id, almacen_destino_id, motivo, despachado_en"
    )
    .eq("estado", "EN_TRANSITO")
    .order("despachado_en", { ascending: false })
    .limit(40);

  if (almacenId) {
    q = q.or(`almacen_destino_id.eq.${almacenId},almacen_origen_id.eq.${almacenId}`);
  } else if (sesion.rol !== "ADMIN" && sesion.perfil.almacenes_autorizados.length > 0) {
    const lista = sesion.perfil.almacenes_autorizados.join(",");
    q = q.or(`almacen_destino_id.in.(${lista}),almacen_origen_id.in.(${lista})`);
  }

  const { data: traslados, error } = await q;
  if (error) return fallo(mapearErrorPostgres(error));

  const ids = (traslados ?? []).map((t) => t.id as string);
  if (ids.length === 0) return exito([]);

  const [almacenesRes, itemsRes] = await Promise.all([
    supabase.from("locales_almacenes").select("id, codigo_tienda, nombre"),
    supabase
      .from("traslado_items")
      .select("id, traslado_id, producto_id, cantidad_enviada")
      .in("traslado_id", ids),
  ]);

  const almMap = new Map(
    (almacenesRes.data ?? []).map((a) => [
      a.id as string,
      `${a.codigo_tienda}: ${a.nombre}`,
    ])
  );

  const prodIds = Array.from(
    new Set((itemsRes.data ?? []).map((i) => i.producto_id as string))
  );
  const { data: prods } =
    prodIds.length > 0
      ? await supabase
          .from("productos")
          .select("id, codigo, descripcion")
          .in("id", prodIds)
      : { data: [] };

  const prodMap = new Map(
    (prods ?? []).map((p) => [
      p.id as string,
      { codigo: String(p.codigo ?? ""), descripcion: String(p.descripcion ?? "") },
    ])
  );

  const itemsPorTraslado = new Map<string, TrasladoEnTransitoDTO["items"]>();
  for (const it of itemsRes.data ?? []) {
    const tId = it.traslado_id as string;
    const pInfo = prodMap.get(it.producto_id as string);
    const arr = itemsPorTraslado.get(tId) ?? [];
    arr.push({
      id: it.id as string,
      producto_id: it.producto_id as string,
      producto_codigo: pInfo?.codigo ?? "-",
      producto_descripcion: pInfo?.descripcion ?? "Producto",
      cantidad_enviada: Number(it.cantidad_enviada ?? 0),
    });
    itemsPorTraslado.set(tId, arr);
  }

  return exito(
    (traslados ?? []).map((t) => ({
      id: t.id as string,
      numero_traslado: Number(t.numero_traslado ?? 0),
      almacen_origen_id: t.almacen_origen_id as string,
      almacen_origen_nombre: almMap.get(t.almacen_origen_id as string) ?? "-",
      almacen_destino_id: t.almacen_destino_id as string,
      almacen_destino_nombre: almMap.get(t.almacen_destino_id as string) ?? "-",
      motivo: String(t.motivo ?? ""),
      despachado_en: (t.despachado_en as string | null) ?? null,
      items: itemsPorTraslado.get(t.id as string) ?? [],
    }))
  );
}

export async function recibirTrasladoSedeAction(input: {
  trasladoId: string;
  observacion?: string;
}): Promise<Resultado<{ trasladoId: string; numeroTraslado: number; itemsRecibidos: number }>> {
  const validId = UuidSchema.safeParse(input.trasladoId);
  if (!validId.success) {
    return fallo({
      codigo: "VALIDACION_FALLIDA",
      mensajeUsuario: "Identificador de traslado invalido.",
      reintentable: false,
    });
  }

  const sesionRes = await requerirSesion(["ADMIN", "ALMACENERO"]);
  if (!sesionRes.ok) return sesionRes;

  const supabase = await crearClienteSupabaseServer();
  const { data, error } = await supabase.rpc("rpc_recibir_traslado_sede", {
    p_traslado_id: validId.data,
    p_observacion: input.observacion?.trim() || null,
  });

  if (error) return fallo(mapearErrorPostgres(error));

  const obj = (data ?? {}) as Record<string, unknown>;
  return exito({
    trasladoId: String(obj.traslado_id ?? validId.data),
    numeroTraslado: Number(obj.numero_traslado ?? 0),
    itemsRecibidos: Number(obj.items_recibidos ?? 0),
  });
}

export async function liberarPedidoAction(
  input: LiberarPedidoInput
): Promise<
  Resultado<{
    pedidoId: string;
    unidadesLiberadas: number;
    estado: string;
  }>
> {
  const validacion = LiberarPedidoSchema.safeParse(input);
  if (!validacion.success) {
    return fallo({
      codigo: "VALIDACION_FALLIDA",
      mensajeUsuario:
        validacion.error.issues[0]?.message ??
        "Datos de liberacion de pedido invalidos.",
      reintentable: false,
    });
  }

  const sesionRes = await requerirSesion([
    "ADMIN",
    "ALMACENERO",
    "CAJA_CREDITOS",
  ]);
  if (!sesionRes.ok) return sesionRes;

  const d = validacion.data;
  const supabase = await crearClienteSupabaseServer();

  const { data: rpcData, error } = await supabase.rpc("rpc_liberar_pedido", {
    p_pedido_id: d.pedidoId,
    p_motivo: d.motivo,
  });

  if (error) {
    return fallo(mapearErrorPostgres(error));
  }

  const resObj = rpcData as {
    pedido_id?: string;
    unidades_liberadas?: number;
    estado?: string;
  } | null;

  return exito({
    pedidoId: resObj?.pedido_id ?? d.pedidoId,
    unidadesLiberadas: Number(resObj?.unidades_liberadas ?? 0),
    estado: resObj?.estado ?? "LIBERADO",
  });
}

export interface KardexEnriquecidoDTO {
  movimiento: KardexSegunRolDTO;
  producto: {
    id: string;
    codigo: string;
    descripcion: string;
    marca: string;
  } | null;
  almacenNombre: string | null;
  zonaCodigo: string | null;
  usuarioNombre: string | null;
}

export async function listarKardexAction(
  filtros?: Partial<FiltroKardexInput>
): Promise<Resultado<KardexEnriquecidoDTO[]>> {
  const validacion = FiltroKardexSchema.safeParse(filtros ?? {});
  if (!validacion.success) {
    return fallo({
      codigo: "VALIDACION_FALLIDA",
      mensajeUsuario: "Filtros de Kardex invalidos.",
      reintentable: false,
    });
  }

  // Bloqueado estrictamente para VENDEDOR y CLIENTE
  const sesionRes = await requerirSesion([
    "ADMIN",
    "ALMACENERO",
    "CAJA_CREDITOS",
  ]);
  if (!sesionRes.ok) return sesionRes;

  const sesion = sesionRes.datos;
  const f = validacion.data;

  if (
    sesion.rol === "ALMACENERO" &&
    f.almacenId &&
    !sesion.perfil.almacenes_autorizados.includes(f.almacenId)
  ) {
    return fallo({
      codigo: "NO_AUTORIZADO",
      mensajeUsuario: "No tiene autorizacion para consultar el Kardex de este almacen.",
      reintentable: false,
    });
  }

  const supabase = await crearClienteSupabaseServer();
  const almacenFiltro =
    f.almacenId ??
    (sesion.rol === "ALMACENERO" ? sesion.almacenActivoId ?? undefined : undefined);

  // ADMIN consulta via service_role (tras validar rol) para leer costo_unitario_usd
  // ALMACENERO y CAJA_CREDITOS leen exclusivamente columnas sin costo via RLS
  const baseClient =
    sesion.rol === "ADMIN" ? obtenerClienteSupabaseAdmin() : supabase;

  const columnas =
    sesion.rol === "ADMIN"
      ? "id, correlativo_kardex, empresa_id, almacen_id, zona_id, producto_id, fecha_movimiento, tipo_movimiento, documento_tipo, documento_serie, documento_numero, referencia_operacion_id, detalle_operacion, cantidad_entrada, cantidad_salida, saldo_cantidad, costo_unitario_usd, precio_venta_usd, tc_sunat_aplicado, movimiento_origen_id, creado_por"
      : "id, correlativo_kardex, empresa_id, almacen_id, zona_id, producto_id, fecha_movimiento, tipo_movimiento, documento_tipo, documento_serie, documento_numero, referencia_operacion_id, detalle_operacion, cantidad_entrada, cantidad_salida, saldo_cantidad, precio_venta_usd, tc_sunat_aplicado, movimiento_origen_id, creado_por";

  let query = baseClient
    .from("movimientos_kardex")
    .select(columnas)
    .order("fecha_movimiento", { ascending: false })
    .order("correlativo_kardex", { ascending: false })
    .limit(f.limit);

  if (almacenFiltro) {
    query = query.eq("almacen_id", almacenFiltro);
  } else if (
    sesion.rol === "ALMACENERO" &&
    sesion.perfil.almacenes_autorizados.length > 0
  ) {
    query = query.in("almacen_id", sesion.perfil.almacenes_autorizados);
  }

  if (f.productoId) query = query.eq("producto_id", f.productoId);
  if (f.tipoMovimiento) query = query.eq("tipo_movimiento", f.tipoMovimiento);
  if (f.fechaDesde) {
    query = query.gte("fecha_movimiento", `${f.fechaDesde}T00:00:00-05:00`);
  }
  if (f.fechaHasta) {
    query = query.lte("fecha_movimiento", `${f.fechaHasta}T23:59:59-05:00`);
  }
  if (f.q && f.q.trim().length > 0) {
    const qClean = f.q.replace(/[%(),]/g, " ").trim();
    const { data: prodsMatch } = await supabase
      .from("productos")
      .select("id")
      .or(
        `codigo.ilike.%${qClean}%,descripcion.ilike.%${qClean}%,marca.ilike.%${qClean}%`
      )
      .limit(40);

    const pIds = (prodsMatch ?? []).map((p) => p.id as string);
    if (pIds.length > 0) {
      query = query.or(
        `documento_numero.ilike.%${qClean}%,detalle_operacion.ilike.%${qClean}%,producto_id.in.(${pIds.join(",")})`
      );
    } else {
      query = query.or(
        `documento_numero.ilike.%${qClean}%,detalle_operacion.ilike.%${qClean}%`
      );
    }
  }

  const { data: rows, error } = await query;
  if (error) return fallo(mapearErrorPostgres(error));

  const lista = (rows ?? []) as unknown as Array<Record<string, unknown>>;
  if (lista.length === 0) return exito([]);

  const prodIds = Array.from(new Set(lista.map((r) => r.producto_id as string)));
  const almIds = Array.from(new Set(lista.map((r) => r.almacen_id as string)));
  const zonaIds = Array.from(
    new Set(
      lista
        .map((r) => r.zona_id as string | null)
        .filter((z): z is string => Boolean(z))
    )
  );
  const userIds = Array.from(new Set(lista.map((r) => r.creado_por as string)));

  const [prodsRes, almsRes, zonasRes, usersRes] = await Promise.all([
    supabase
      .from("productos")
      .select("id, codigo, descripcion, marca")
      .in("id", prodIds),
    supabase
      .from("locales_almacenes")
      .select("id, nombre")
      .in("id", almIds),
    zonaIds.length > 0 && sesion.rol !== "CAJA_CREDITOS"
      ? supabase
          .from("zonas_almacen")
          .select("id, codigo_zona")
          .in("id", zonaIds)
      : Promise.resolve({ data: [], error: null }),
    supabase
      .from("perfiles_usuario")
      .select("id, nombres_completos")
      .in("id", userIds),
  ]);

  const mapProds = new Map(
    (prodsRes.data ?? []).map((p) => [
      p.id as string,
      {
        id: p.id as string,
        codigo: p.codigo as string,
        descripcion: p.descripcion as string,
        marca: p.marca as string,
      },
    ])
  );
  const mapAlms = new Map(
    (almsRes.data ?? []).map((a) => [a.id as string, a.nombre as string])
  );
  const mapZonas = new Map(
    (zonasRes.data ?? []).map((z) => [z.id as string, z.codigo_zona as string])
  );
  const mapUsers = new Map(
    (usersRes.data ?? []).map((u) => [
      u.id as string,
      u.nombres_completos as string,
    ])
  );

  const resultado: KardexEnriquecidoDTO[] = lista.map((r) => {
    const mov = sanitizarKardexPorRol(sesion.rol, r);
    return {
      movimiento: mov,
      producto: mapProds.get(mov.producto_id) ?? null,
      almacenNombre: mapAlms.get(mov.almacen_id) ?? null,
      zonaCodigo: mov.zona_id ? mapZonas.get(mov.zona_id) ?? null : null,
      usuarioNombre: mapUsers.get(mov.creado_por) ?? null,
    };
  });

  return exito(asegurarSinClavesSensibles(sesion.rol, resultado));
}

export async function listarDespachosYFlotaAction(
  almacenId?: string | null
): Promise<
  Resultado<{
    guias: Array<{
      guia: GuiaRemisionDTO;
      almacenOrigenNombre: string | null;
      agenciaRazonSocial: string | null;
      choferConductor: string | null;
      choferPlaca: string | null;
      pedidoNumero: number | null;
    }>;
    choferes: Array<{
      id: string;
      dni_conductor: string;
      nombres_conductor: string;
      licencia_conducir: string;
      placa_tracto: string;
      placa_carreta: string | null;
      marca_vehiculo: string | null;
      carga_util_kg: number | null;
      certificado_habilitacion: string | null;
    }>;
    agencias: Array<{
      id: string;
      ruc: string;
      razon_social: string;
      direccion_agencia: string;
      telefono: string | null;
      registro_mtc: string | null;
    }>;
    pedidosPendientesDespacho: Array<{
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
    }>;
  }>
> {
  const sesionRes = await requerirSesion([
    "ADMIN",
    "ALMACENERO",
    "CAJA_CREDITOS",
    "VENDEDOR",
  ]);
  if (!sesionRes.ok) return sesionRes;

  const sesion = sesionRes.datos;
  const almFiltro =
    almacenId !== undefined ? almacenId : sesion.almacenActivoId;
  const supabase = await crearClienteSupabaseServer();

  let qGuias = supabase
    .from("guias_remision")
    .select("*")
    .order("fecha_emision", { ascending: false })
    .limit(80);
  if (almFiltro) qGuias = qGuias.eq("almacen_origen_id", almFiltro);

  let qPed = supabase
    .from("v_pedidos_operativos")
    .select(
      "id, numero_pedido, estado, fecha_emision, fecha_despacho_programada, peso_total_kg, punto_entrega_direccion, receptor_nombre, cliente_id"
    )
    .in("estado", ["APROBADO", "FACTURADO", "EN_DESPACHO", "DESPACHADO_PARCIAL"])
    .order("fecha_emision", { ascending: false })
    .limit(50);
  if (almFiltro) qPed = qPed.eq("almacen_id", almFiltro);

  const [guiasRes, choferesRes, agenciasRes, pedRes] = await Promise.all([
    qGuias,
    supabase
      .from("choferes_vehiculos")
      .select(
        "id, dni_conductor, nombres_conductor, licencia_conducir, placa_tracto, placa_carreta, marca_vehiculo, carga_util_kg, certificado_habilitacion"
      )
      .eq("activo", true)
      .order("nombres_conductor", { ascending: true }),
    supabase
      .from("agencias_transporte")
      .select("id, ruc, razon_social, direccion_agencia, telefono, registro_mtc")
      .eq("activo", true)
      .order("razon_social", { ascending: true }),
    qPed,
  ]);

  if (guiasRes.error) return fallo(mapearErrorPostgres(guiasRes.error));
  if (choferesRes.error) return fallo(mapearErrorPostgres(choferesRes.error));
  if (agenciasRes.error) return fallo(mapearErrorPostgres(agenciasRes.error));

  const guiasDtos = (guiasRes.data ?? []).map((g) =>
    GuiaRemisionDTOSchema.parse(g)
  );
  const choferes = (choferesRes.data ?? []).map((c) => ({
    id: c.id as string,
    dni_conductor: c.dni_conductor as string,
    nombres_conductor: c.nombres_conductor as string,
    licencia_conducir: c.licencia_conducir as string,
    placa_tracto: c.placa_tracto as string,
    placa_carreta: (c.placa_carreta as string | null) ?? null,
    marca_vehiculo: (c.marca_vehiculo as string | null) ?? null,
    carga_util_kg:
      c.carga_util_kg !== null ? Number(c.carga_util_kg) : null,
    certificado_habilitacion:
      (c.certificado_habilitacion as string | null) ?? null,
  }));
  const agencias = (agenciasRes.data ?? []).map((a) => ({
    id: a.id as string,
    ruc: a.ruc as string,
    razon_social: a.razon_social as string,
    direccion_agencia: a.direccion_agencia as string,
    telefono: (a.telefono as string | null) ?? null,
    registro_mtc: (a.registro_mtc as string | null) ?? null,
  }));

  const almIds = Array.from(new Set(guiasDtos.map((g) => g.almacen_origen_id)));
  const pedIds = Array.from(
    new Set(
      guiasDtos
        .map((g) => g.pedido_id)
        .filter((id): id is string => Boolean(id))
    )
  );
  const cliIds = Array.from(
    new Set((pedRes.data ?? []).map((p) => p.cliente_id as string))
  );
  const pendPedIds = (pedRes.data ?? []).map((p) => p.id as string);

  const [almsRes, pedsMapRes, clisRes, pedsRutaRes] = await Promise.all([
    almIds.length > 0
      ? supabase
          .from("locales_almacenes")
          .select("id, nombre")
          .in("id", almIds)
      : Promise.resolve({ data: [], error: null }),
    pedIds.length > 0
      ? supabase
          .from("v_pedidos_operativos")
          .select("id, numero_pedido")
          .in("id", pedIds)
      : Promise.resolve({ data: [], error: null }),
    cliIds.length > 0
      ? supabase.from("clientes").select("id, razon_social").in("id", cliIds)
      : Promise.resolve({ data: [], error: null }),
    pendPedIds.length > 0
      ? supabase
          .from("pedidos")
          .select("id, nota_ruta, despachado_ruta_en")
          .in("id", pendPedIds)
      : Promise.resolve({ data: [], error: null }),
  ]);

  const mapAlms = new Map(
    (almsRes.data ?? []).map((a) => [a.id as string, a.nombre as string])
  );
  const mapPedsNum = new Map(
    (pedsMapRes.data ?? []).map((p) => [
      p.id as string,
      Number(p.numero_pedido),
    ])
  );
  const mapClis = new Map(
    (clisRes.data ?? []).map((c) => [c.id as string, c.razon_social as string])
  );
  const mapPedsRuta = new Map(
    (pedsRutaRes.data ?? []).map((p) => [
      p.id as string,
      {
        nota_ruta: (p.nota_ruta as string | null) ?? null,
        despachado_ruta_en: (p.despachado_ruta_en as string | null) ?? null,
      },
    ])
  );
  const mapAgencias = new Map(agencias.map((a) => [a.id, a.razon_social]));
  const mapChoferes = new Map(choferes.map((c) => [c.id, c]));

  const payload = asegurarSinClavesSensibles(sesion.rol, {
    guias: guiasDtos.map((guia) => {
      const ch = guia.chofer_vehiculo_id
        ? mapChoferes.get(guia.chofer_vehiculo_id)
        : undefined;
      return {
        guia,
        almacenOrigenNombre: mapAlms.get(guia.almacen_origen_id) ?? null,
        agenciaRazonSocial: guia.agencia_transporte_id
          ? mapAgencias.get(guia.agencia_transporte_id) ?? null
          : null,
        choferConductor: ch?.nombres_conductor ?? null,
        choferPlaca: ch?.placa_tracto ?? null,
        pedidoNumero: guia.pedido_id
          ? mapPedsNum.get(guia.pedido_id) ?? null
          : null,
      };
    }),
    choferes,
    agencias,
    pedidosPendientesDespacho: (pedRes.data ?? []).map((p) => {
      const rutaInfo = mapPedsRuta.get(p.id as string);
      return {
        id: p.id as string,
        numero_pedido: Number(p.numero_pedido),
        estado: p.estado as string,
        fecha_emision: p.fecha_emision as string,
        fecha_despacho_programada:
          (p.fecha_despacho_programada as string | null) ?? null,
        nota_ruta: rutaInfo?.nota_ruta ?? null,
        despachado_ruta_en: rutaInfo?.despachado_ruta_en ?? null,
        peso_total_kg: Number(p.peso_total_kg ?? 0),
        punto_entrega_direccion:
          (p.punto_entrega_direccion as string | null) ?? null,
        receptor_nombre: (p.receptor_nombre as string | null) ?? null,
        cliente_razon_social: mapClis.get(p.cliente_id as string) ?? null,
      };
    }),
  });

  return exito(payload);
}

export async function marcarPedidoEnRutaAction(input: {
  pedidoId: string;
  observacion?: string;
}): Promise<Resultado<{ pedidoId: string; despachadoRutaEn: string }>> {
  const validId = UuidSchema.safeParse(input.pedidoId);
  if (!validId.success) {
    return fallo({
      codigo: "VALIDACION_FALLIDA",
      mensajeUsuario: "Identificador de pedido invalido.",
      reintentable: false,
    });
  }

  const sesionRes = await requerirSesion(["ADMIN", "ALMACENERO"]);
  if (!sesionRes.ok) return sesionRes;

  const supabase = await crearClienteSupabaseServer();
  const { data: rpcData, error: errRpc } = await supabase.rpc(
    "rpc_marcar_pedido_en_ruta",
    {
      p_pedido_id: validId.data,
      p_observacion: input.observacion?.trim() || null,
    }
  );

  if (errRpc) {
    return fallo(mapearErrorPostgres(errRpc));
  }

  const obj = (rpcData ?? {}) as { despachado_ruta_en?: string };
  return exito({
    pedidoId: validId.data,
    despachadoRutaEn: obj.despachado_ruta_en ?? new Date().toISOString(),
  });
}

export async function actualizarEstadoDespachoGuiaAction(
  guiaId: string,
  estado: EstadoDespachoGuia
): Promise<Resultado<{ guiaId: string; estadoDespacho: EstadoDespachoGuia }>> {
  const validId = UuidSchema.safeParse(guiaId);
  const validEst = EstadoDespachoGuiaSchema.safeParse(estado);
  if (!validId.success || !validEst.success) {
    return fallo({
      codigo: "VALIDACION_FALLIDA",
      mensajeUsuario: "Guia o estado de despacho invalido.",
      reintentable: false,
    });
  }

  const sesionRes = await requerirSesion(["ADMIN", "ALMACENERO"]);
  if (!sesionRes.ok) return sesionRes;

  const sesion = sesionRes.datos;
  const supabase = await crearClienteSupabaseServer();

  const { data: guiaActual, error: errFind } = await supabase
    .from("guias_remision")
    .select("id, almacen_origen_id, pedido_id, estado_despacho, es_despacho_parcial")
    .eq("id", validId.data)
    .maybeSingle();

  if (errFind) return fallo(mapearErrorPostgres(errFind));
  if (!guiaActual) {
    return fallo({
      codigo: "NO_AUTORIZADO",
      mensajeUsuario: "Guia de remision no encontrada o sin acceso.",
      reintentable: false,
    });
  }

  if (
    sesion.rol === "ALMACENERO" &&
    !sesion.perfil.almacenes_autorizados.includes(
      guiaActual.almacen_origen_id as string
    )
  ) {
    return fallo({
      codigo: "NO_AUTORIZADO",
      mensajeUsuario: "No autorizado para actualizar despachos de este almacen.",
      reintentable: false,
    });
  }

  const admin = obtenerClienteSupabaseAdmin();
  const { error: errUpd } = await admin
    .from("guias_remision")
    .update({ estado_despacho: validEst.data })
    .eq("id", validId.data);

  if (errUpd) return fallo(mapearErrorPostgres(errUpd));

  if (guiaActual.pedido_id) {
    const nuevoEstadoPedido =
      validEst.data === "EN_RUTA"
        ? "EN_DESPACHO"
        : validEst.data === "ENTREGADO"
          ? guiaActual.es_despacho_parcial
            ? "DESPACHADO_PARCIAL"
            : "ENTREGADO"
          : null;

    if (nuevoEstadoPedido) {
      await admin
        .from("pedidos")
        .update({ estado: nuevoEstadoPedido })
        .eq("id", guiaActual.pedido_id as string);
    }
  }

  await admin.from("auditoria_eventos").insert({
    usuario_id: sesion.usuarioId,
    rol_ejecutor: sesion.rol,
    almacen_contexto_id: guiaActual.almacen_origen_id as string,
    modulo: "DESPACHOS",
    accion: "ACTUALIZAR_ESTADO_GUIA",
    entidad_tabla: "guias_remision",
    entidad_id: validId.data,
    motivo: `Cambio de estado de despacho a ${validEst.data}`,
    estado_anterior: { estado_despacho: guiaActual.estado_despacho },
    estado_nuevo: { estado_despacho: validEst.data },
  });

  return exito({
    guiaId: validId.data,
    estadoDespacho: validEst.data,
  });
}

export async function listarImportacionesViajandoAction(): Promise<
  Resultado<
    Array<{
      importacion: ReturnType<typeof sanitizarImportacionPorRol>;
      almacenDestinoNombre: string | null;
    }>
  >
> {
  const sesionRes = await requerirSesion([
    "ADMIN",
    "VENDEDOR",
    "ALMACENERO",
    "CAJA_CREDITOS",
  ]);
  if (!sesionRes.ok) return sesionRes;

  const sesion = sesionRes.datos;
  const supabase = await crearClienteSupabaseServer();

  const impPromise =
    sesion.rol === "ADMIN"
      ? obtenerClienteSupabaseAdmin()
          .from("importaciones_transito")
          .select(
            "id, empresa_id, codigo_carpeta, proveedor_exterior, numero_invoice_ci, almacen_destino_id, fecha_embarque, fecha_arribo_estimada, estado, certificado_homologacion_nro, certificado_tecnico_nro, url_pdf_homologacion, marca, pais_origen, codigo_importacion, numero_contenedor, codigo_folder_sunat, color_contenedor, items_viajando, costos_importacion_privado"
          )
          .order("fecha_arribo_estimada", { ascending: true })
      : supabase
          .from("v_importaciones_comercial")
          .select(
            "id, empresa_id, codigo_carpeta, almacen_destino_id, fecha_embarque, fecha_arribo_estimada, estado, certificado_homologacion_nro, certificado_tecnico_nro, url_pdf_homologacion, marca, pais_origen, codigo_importacion, numero_contenedor, codigo_folder_sunat, color_contenedor, items_viajando"
          )
          .order("fecha_arribo_estimada", { ascending: true });

  const [impRes, almsRes] = await Promise.all([
    impPromise,
    supabase.from("locales_almacenes").select("id, nombre").eq("activo", true),
  ]);

  if (impRes.error) return fallo(mapearErrorPostgres(impRes.error));

  const mapAlms = new Map(
    (almsRes.data ?? []).map((a) => [a.id as string, a.nombre as string])
  );

  const resultado = (impRes.data ?? []).map((raw) => {
    const dto = sanitizarImportacionPorRol(sesion.rol, raw);
    return {
      importacion: dto,
      almacenDestinoNombre: mapAlms.get(dto.almacen_destino_id) ?? null,
    };
  });

  return exito(asegurarSinClavesSensibles(sesion.rol, resultado));
}

export async function guardarImportacionAction(
  input: GuardarImportacionInput
): Promise<Resultado<Record<string, unknown>>> {
  const validacion = GuardarImportacionSchema.safeParse(input);
  if (!validacion.success) {
    return fallo({
      codigo: "VALIDACION_FALLIDA",
      mensajeUsuario:
        validacion.error.issues[0]?.message ??
        "Datos de importacion invalidos.",
      reintentable: false,
    });
  }

  const sesionRes = await requerirSesion(["ADMIN", "ALMACENERO"]);
  if (!sesionRes.ok) return sesionRes;

  const d = validacion.data;
  const supabase = await crearClienteSupabaseServer();
  const { data, error } = await supabase.rpc("rpc_guardar_importacion", {
    p_importacion_id: d.importacionId ?? null,
    p_empresa_id: d.empresaId,
    p_codigo_carpeta: d.codigoCarpeta,
    p_almacen_destino_id: d.almacenDestinoId,
    p_estado: d.estado,
    p_fecha_embarque: d.fechaEmbarque ?? null,
    p_fecha_arribo_estimada: d.fechaArriboEstimada,
    p_marca: d.marca,
    p_pais_origen: d.paisOrigen ?? null,
    p_codigo_importacion: d.codigoImportacion,
    p_numero_contenedor: d.numeroContenedor,
    p_codigo_folder_sunat: d.codigoFolderSunat,
    p_color_contenedor: d.colorContenedor,
    p_proveedor_exterior: d.proveedorExterior ?? null,
    p_numero_invoice_ci: d.numeroInvoiceCi ?? null,
    p_certificado_homologacion_nro: d.certificadoHomologacionNro ?? null,
    p_certificado_tecnico_nro: d.certificadoTecnicoNro ?? null,
  });

  if (error) return fallo(mapearErrorPostgres(error));

  return exito((data ?? {}) as Record<string, unknown>);
}

const FiltroReportesSchema = z.object({
  almacenId: UuidSchema.nullable().optional(),
  fechaDesde: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .optional(),
  fechaHasta: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .optional(),
});

export async function listarReportesOperativosAction(
  filtros?: z.input<typeof FiltroReportesSchema>
): Promise<
  Resultado<{
    ventasResumen: {
      totalPedidos: number;
      facturados: number;
      separados: number;
      pendientes: number;
      proformas: number;
      liberados: number;
      anulados: number;
      montoTotalUsd: number;
      montoTotalPen: number;
      adelantoSeparacionesUsd?: number;
      utilidadNetaUsd?: number;
      margenPromedioPct?: number;
    };
    inventarioResumen: {
      totalSkusConStock: number;
      totalUnidadesFisicas: number;
      totalUnidadesReservadas: number;
      totalUnidadesDisponibles: number;
      skusStockBajo: number;
      valorInventarioUsd?: number;
    };
    creditosResumen: {
      totalPorCobrarUsd: number;
      saldoSeparacionesUsd?: number;
      clientesMorosos: number;
      clientesBloqueados: number;
    };
    ventasPorSede: Array<{
      almacen_id: string;
      nombre: string;
      pedidos: number;
      total_usd: number;
      total_pen: number;
    }>;
  }>
> {
  const validacion = FiltroReportesSchema.safeParse(filtros ?? {});
  if (!validacion.success) {
    return fallo({
      codigo: "VALIDACION_FALLIDA",
      mensajeUsuario: "Filtros de reporte invalidos.",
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
  const esAlmacenero = sesion.rol === "ALMACENERO";
  const f = validacion.data;
  const supabase = await crearClienteSupabaseServer();

  const stockPromise =
    sesion.rol === "ADMIN"
      ? (() => {
          let q = obtenerClienteSupabaseAdmin()
            .from("stock_almacen")
            .select(
              "almacen_id, producto_id, stock_fisico, stock_reservado, stock_disponible, costo_promedio_usd"
            );
          if (f.almacenId) q = q.eq("almacen_id", f.almacenId);
          return q;
        })()
      : (() => {
          let q = supabase
            .from("v_stock_comercial")
            .select(
              "almacen_id, producto_id, stock_fisico, stock_reservado, stock_disponible"
            );
          if (f.almacenId) q = q.eq("almacen_id", f.almacenId);
          return q;
        })();

  const pedidosPromise = esAlmacenero
    ? Promise.resolve({ data: [], error: null })
    : (() => {
        let q = supabase
          .from("v_pedidos_operativos")
          .select(
            sesion.rol === "ADMIN"
              ? "id, almacen_id, estado, total_usd, total_pen, subtotal_usd, adelanto_usd, utilidad_neta_usd"
              : "id, almacen_id, estado, total_usd, total_pen, subtotal_usd, adelanto_usd"
          )
          .neq("estado", "BORRADOR");
        if (f.almacenId) q = q.eq("almacen_id", f.almacenId);
        if (f.fechaDesde) {
          q = q.gte("fecha_emision", `${f.fechaDesde}T00:00:00-05:00`);
        }
        if (f.fechaHasta) {
          q = q.lte("fecha_emision", `${f.fechaHasta}T23:59:59-05:00`);
        }
        return q;
      })();

  const clientesPromise = esAlmacenero
    ? Promise.resolve({ data: [], error: null })
    : supabase
        .from("clientes")
        .select("deuda_actual_usd, es_moroso, bloqueado_venta")
        .eq("activo", true);

  const [pedRes, stockRes, cliRes, almRes] = await Promise.all([
    pedidosPromise,
    stockPromise,
    clientesPromise,
    supabase.from("locales_almacenes").select("id, nombre").eq("activo", true),
  ]);

  if (pedRes.error) return fallo(mapearErrorPostgres(pedRes.error));
  if (stockRes.error) return fallo(mapearErrorPostgres(stockRes.error));

  const mapAlms = new Map(
    (almRes.data ?? []).map((a) => [a.id as string, a.nombre as string])
  );

  let totalPedidos = 0;
  let facturados = 0;
  let separados = 0;
  let pendientes = 0;
  let proformas = 0;
  let liberados = 0;
  let anulados = 0;
  let montoTotalUsd = 0;
  let montoTotalPen = 0;
  let adelantoSeparacionesUsd = 0;
  let saldoSeparacionesUsd = 0;
  let subtotalTotalUsd = 0;
  let utilidadTotalUsd = 0;

  const porSedeMap = new Map<
    string,
    { pedidos: number; total_usd: number; total_pen: number }
  >();

  if (!esAlmacenero) {
    for (const p of (pedRes.data ?? []) as unknown as Array<
      Record<string, unknown>
    >) {
      const est = p.estado as string;
      if (est === "BORRADOR") continue;

      totalPedidos += 1;
      const usdTotal = Number(p.total_usd ?? 0);
      const penTotal = Number(p.total_pen ?? 0);
      const subUsd = Number(p.subtotal_usd ?? 0);
      const utilUsd = Number(p.utilidad_neta_usd ?? 0);

      if (
        est === "FACTURADO" ||
        est === "ENTREGADO" ||
        est === "EN_DESPACHO" ||
        est === "DESPACHADO_PARCIAL"
      ) {
        facturados += 1;
        montoTotalUsd += usdTotal;
        montoTotalPen += penTotal;
        subtotalTotalUsd += subUsd;
        if (sesion.rol === "ADMIN") {
          utilidadTotalUsd += utilUsd;
        }
        const almId = p.almacen_id as string;
        const prev = porSedeMap.get(almId) ?? {
          pedidos: 0,
          total_usd: 0,
          total_pen: 0,
        };
        porSedeMap.set(almId, {
          pedidos: prev.pedidos + 1,
          total_usd: Number((prev.total_usd + usdTotal).toFixed(2)),
          total_pen: Number((prev.total_pen + penTotal).toFixed(2)),
        });
      } else if (est === "SEPARADO") {
        separados += 1;
        const adelanto = Math.min(
          usdTotal,
          Math.max(0, Number(p.adelanto_usd ?? 0))
        );
        const saldoRestante = Math.max(
          0,
          Number((usdTotal - adelanto).toFixed(2))
        );
        const factor = usdTotal > 0 ? adelanto / usdTotal : 0;
        const adelantoPen = Number((penTotal * factor).toFixed(2));

        adelantoSeparacionesUsd += adelanto;
        saldoSeparacionesUsd += saldoRestante;
        montoTotalUsd += adelanto;
        montoTotalPen += adelantoPen;
        subtotalTotalUsd += Number((subUsd * factor).toFixed(2));
        if (sesion.rol === "ADMIN") {
          utilidadTotalUsd += Number((utilUsd * factor).toFixed(2));
        }

        const almId = p.almacen_id as string;
        const prev = porSedeMap.get(almId) ?? {
          pedidos: 0,
          total_usd: 0,
          total_pen: 0,
        };
        porSedeMap.set(almId, {
          pedidos: prev.pedidos + 1,
          total_usd: Number((prev.total_usd + adelanto).toFixed(2)),
          total_pen: Number((prev.total_pen + adelantoPen).toFixed(2)),
        });
      } else if (est === "PENDIENTE_APROBACION" || est === "APROBADO") {
        pendientes += 1;
      } else if (est === "PROFORMA") {
        proformas += 1;
      } else if (est === "LIBERADO") {
        liberados += 1;
      } else {
        anulados += 1;
      }
    }
  }

  let totalUnidadesFisicas = 0;
  let totalUnidadesReservadas = 0;
  let totalUnidadesDisponibles = 0;
  let skusStockBajo = 0;
  let valorInventarioUsd = 0;
  const skusConStock = new Set<string>();

  for (const s of (stockRes.data ?? []) as unknown as Array<
    Record<string, unknown>
  >) {
    const fis = Number(s.stock_fisico ?? 0);
    const res = Number(s.stock_reservado ?? 0);
    const disp = Number(s.stock_disponible ?? 0);
    if (fis > 0) skusConStock.add(s.producto_id as string);
    if (disp > 0 && disp <= 4) skusStockBajo += 1;
    totalUnidadesFisicas += fis;
    totalUnidadesReservadas += res;
    totalUnidadesDisponibles += disp;
    if (sesion.rol === "ADMIN") {
      valorInventarioUsd += fis * Number(s.costo_promedio_usd ?? 0);
    }
  }

  let totalPorCobrarUsd = saldoSeparacionesUsd;
  let clientesMorosos = 0;
  let clientesBloqueados = 0;
  if (!esAlmacenero) {
    for (const c of cliRes.data ?? []) {
      totalPorCobrarUsd += Number(c.deuda_actual_usd ?? 0);
      if (c.es_moroso) clientesMorosos += 1;
      if (c.bloqueado_venta) clientesBloqueados += 1;
    }
  }

  const ventasResumen: {
    totalPedidos: number;
    facturados: number;
    separados: number;
    pendientes: number;
    proformas: number;
    liberados: number;
    anulados: number;
    montoTotalUsd: number;
    montoTotalPen: number;
    adelantoSeparacionesUsd?: number;
    utilidadNetaUsd?: number;
    margenPromedioPct?: number;
  } = {
    totalPedidos,
    facturados,
    separados,
    pendientes,
    proformas,
    liberados,
    anulados,
    montoTotalUsd: Number(montoTotalUsd.toFixed(2)),
    montoTotalPen: Number(montoTotalPen.toFixed(2)),
    adelantoSeparacionesUsd: Number(adelantoSeparacionesUsd.toFixed(2)),
  };

  const inventarioResumen: {
    totalSkusConStock: number;
    totalUnidadesFisicas: number;
    totalUnidadesReservadas: number;
    totalUnidadesDisponibles: number;
    skusStockBajo: number;
    valorInventarioUsd?: number;
  } = {
    totalSkusConStock: skusConStock.size,
    totalUnidadesFisicas,
    totalUnidadesReservadas,
    totalUnidadesDisponibles,
    skusStockBajo,
  };

  if (sesion.rol === "ADMIN") {
    ventasResumen.utilidadNetaUsd = Number(utilidadTotalUsd.toFixed(2));
    ventasResumen.margenPromedioPct =
      subtotalTotalUsd > 0
        ? Number(((utilidadTotalUsd / subtotalTotalUsd) * 100).toFixed(2))
        : 0;
    inventarioResumen.valorInventarioUsd = Number(valorInventarioUsd.toFixed(2));
  }

  const ventasPorSede = Array.from(porSedeMap.entries()).map(
    ([almacen_id, stats]) => ({
      almacen_id,
      nombre: mapAlms.get(almacen_id) ?? almacen_id,
      ...stats,
    })
  );

  const payload = asegurarSinClavesSensibles(sesion.rol, {
    ventasResumen,
    inventarioResumen,
    creditosResumen: {
      totalPorCobrarUsd: Number(totalPorCobrarUsd.toFixed(2)),
      saldoSeparacionesUsd: Number(saldoSeparacionesUsd.toFixed(2)),
      clientesMorosos,
      clientesBloqueados,
    },
    ventasPorSede,
  });

  return exito(payload);
}

export async function listarConfiguracionMaestrosAction(): Promise<
  Resultado<{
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
    usuarios: Array<{
      id: string;
      codigo_empleado: string | null;
      username: string;
      email_login: string;
      nombres_completos: string;
      rol: string;
      empresa_defecto_id: string | null;
      almacen_defecto_id: string | null;
      almacenes_autorizados: string[];
      cliente_id: string | null;
      fecha_nacimiento: string | null;
      activo: boolean;
      ultimo_acceso_en: string | null;
    }>;
    clientes: Array<{
      id: string;
      numero_documento: string;
      razon_social: string;
    }>;
  }>
> {
  const sesionRes = await requerirSesion([
    "ADMIN",
    "VENDEDOR",
    "ALMACENERO",
    "CAJA_CREDITOS",
  ]);
  if (!sesionRes.ok) return sesionRes;

  const sesion = sesionRes.datos;
  const esConfigFull = sesion.rol === "ADMIN" || sesion.rol === "CAJA_CREDITOS";
  const supabase = await crearClienteSupabaseServer();

  const [empRes, almRes, catRes, lpRes, serRes, usrRes, cliRes] = await Promise.all([
    esConfigFull
      ? supabase
          .from("empresas")
          .select(
            "id, codigo, ruc, razon_social, nombre_comercial, direccion_fiscal, ubigeo, activo"
          )
          .order("codigo", { ascending: true })
      : Promise.resolve({ data: [], error: null }),
    supabase
      .from("locales_almacenes")
      .select(
        "id, empresa_id, codigo_tienda, codigo_subalmacen, nombre, direccion, ubigeo"
      )
      .eq("activo", true)
      .order("codigo_tienda", { ascending: true }),
    supabase
      .from("categorias")
      .select("id, codigo, nombre, esquema_atributos, prefijo_correlativo")
      .eq("activo", true)
      .order("codigo", { ascending: true }),
    esConfigFull
      ? supabase
          .from("listas_precios")
          .select(
            "id, codigo, nombre, moneda_base, incluye_igv, porcentaje_descuento_referencia, orden_visual"
          )
          .eq("activo", true)
          .order("orden_visual", { ascending: true })
      : Promise.resolve({ data: [], error: null }),
    esConfigFull
      ? supabase
          .from("series_documentos")
          .select(
            "id, empresa_id, almacen_id, tipo_documento, serie, ultimo_correlativo, es_electronica, activo"
          )
          .eq("activo", true)
          .order("serie", { ascending: true })
      : Promise.resolve({ data: [], error: null }),
    sesion.rol === "ADMIN"
      ? supabase
          .from("perfiles_usuario")
          .select(
            "id, codigo_empleado, username, email_login, nombres_completos, rol, empresa_defecto_id, almacen_defecto_id, almacenes_autorizados, cliente_id, fecha_nacimiento, activo, ultimo_acceso_en"
          )
          .order("nombres_completos", { ascending: true })
      : Promise.resolve({ data: [], error: null }),
    sesion.rol === "ADMIN"
      ? supabase
          .from("clientes")
          .select("id, numero_documento, razon_social")
          .eq("activo", true)
          .order("razon_social", { ascending: true })
          .limit(200)
      : Promise.resolve({ data: [], error: null }),
  ]);

  const payload = asegurarSinClavesSensibles(sesion.rol, {
    empresas: (empRes.data ?? []).map((e) => ({
      id: e.id as string,
      codigo: e.codigo as string,
      ruc: e.ruc as string,
      razon_social: e.razon_social as string,
      nombre_comercial: (e.nombre_comercial as string | null) ?? null,
      direccion_fiscal: e.direccion_fiscal as string,
      ubigeo: e.ubigeo as string,
      activo: Boolean(e.activo),
    })),
    almacenes: (almRes.data ?? []).map((a) => AlmacenDTOSchema.parse(a)),
    categorias: (catRes.data ?? []).map((c) => ({
      id: c.id as string,
      codigo: c.codigo as string,
      nombre: c.nombre as string,
      esquema_atributos: c.esquema_atributos as string,
      prefijo_correlativo: c.prefijo_correlativo as string,
    })),
    listasPrecios: (lpRes.data ?? []).map((l) => ({
      id: l.id as string,
      codigo: l.codigo as string,
      nombre: l.nombre as string,
      moneda_base: l.moneda_base as string,
      incluye_igv: Boolean(l.incluye_igv),
      porcentaje_descuento_referencia: Number(
        l.porcentaje_descuento_referencia ?? 0
      ),
      orden_visual: Number(l.orden_visual ?? 1),
    })),
    series: (serRes.data ?? []).map((s) => ({
      id: s.id as string,
      empresa_id: s.empresa_id as string,
      almacen_id: s.almacen_id as string,
      tipo_documento: s.tipo_documento as string,
      serie: s.serie as string,
      ultimo_correlativo: Number(s.ultimo_correlativo ?? 0),
      es_electronica: Boolean(s.es_electronica),
      activo: Boolean(s.activo),
    })),
    usuarios: (usrRes.data ?? []).map((u) => ({
      id: u.id as string,
      codigo_empleado: (u.codigo_empleado as string | null) ?? null,
      username: u.username as string,
      email_login: u.email_login as string,
      nombres_completos: u.nombres_completos as string,
      rol: u.rol as string,
      empresa_defecto_id: (u.empresa_defecto_id as string | null) ?? null,
      almacen_defecto_id: (u.almacen_defecto_id as string | null) ?? null,
      almacenes_autorizados: Array.isArray(u.almacenes_autorizados)
        ? (u.almacenes_autorizados as string[])
        : [],
      cliente_id: (u.cliente_id as string | null) ?? null,
      fecha_nacimiento: (u.fecha_nacimiento as string | null) ?? null,
      activo: Boolean(u.activo),
      ultimo_acceso_en: (u.ultimo_acceso_en as string | null) ?? null,
    })),
    clientes: (cliRes.data ?? []).map((c) => ({
      id: c.id as string,
      numero_documento: c.numero_documento as string,
      razon_social: c.razon_social as string,
    })),
  });

  return exito(payload);
}
