"use server";

import { z } from "zod";
import { crearClienteSupabaseServer } from "@/server/db/supabase-server";
import { requerirSesion } from "@/server/security/sesion-actual";
import { invalidarConteoPortalPendientes } from "@/server/cache/contexto-operativo-cache";
import {
  asegurarSinClavesSensibles,
  ComprobanteDTOSchema,
  GuiaRemisionDTOSchema,
  PedidoClientePortalDTOSchema,
  StockPortalClienteDTOSchema,
  type ComprobanteDTO,
  type GuiaRemisionDTO,
  type PedidoClientePortalDTO,
} from "@/server/security/redact";
import { redondear } from "@/lib/calculo-fiscal";
import {
  SolicitudPortalSchema,
  type SolicitudPortalInput,
} from "@/lib/validaciones/pedidos";
import {
  exito,
  fallo,
  mapearErrorPostgres,
  type Resultado,
} from "@/lib/resultado";

const FiltroCatalogoPortalSchema = z.object({
  q: z.string().trim().max(100).optional(),
  categoria: z.string().trim().max(30).optional(),
  atributoPrimario: z.string().trim().max(40).optional(),
  atributoSecundario: z.string().trim().max(40).optional(),
  atributoTerciario: z.string().trim().max(40).optional(),
  marca: z.string().trim().max(80).optional(),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(60).default(24),
});

export type FiltroCatalogoPortalInput = z.infer<
  typeof FiltroCatalogoPortalSchema
>;

export interface ProductoPortalDTO {
  id: string;
  codigo: string;
  descripcion: string;
  marca: string;
  modelo: string | null;
  medida_busqueda: string | null;
  atributo_primario: string | null;
  atributo_secundario: string | null;
  atributo_terciario: string | null;
  aplicacion: string | null;
  peso_kg: number;
  categoria_codigo: string;
  categoria_nombre: string;
  esquema_atributos: string;
  especificaciones: Record<string, unknown>;
  url_foto: string | null;
  url_ficha_tecnica: string | null;
  urls_video: string[];
  precio_usd_con_igv: number;
  precio_pen_con_igv: number;
  disponibilidad: z.infer<typeof StockPortalClienteDTOSchema> | null;
}

export async function listarCatalogoPortalAction(
  filtros?: Partial<FiltroCatalogoPortalInput>
): Promise<
  Resultado<{
    empresaId: string;
    tcTiendaVenta: number;
    cliente: {
      id: string;
      razon_social: string;
      lista_precio_id: string;
      condicion_habitual: string;
      es_moroso: boolean;
      bloqueado_venta: boolean;
    };
    sedesVisibles: Array<{
      id: string;
      nombre: string;
      direccion: string;
    }>;
    categorias: Array<{
      id: string;
      codigo: string;
      nombre: string;
      esquema_atributos: string;
    }>;
    productos: ProductoPortalDTO[];
    total: number;
    page: number;
    pageSize: number;
  }>
> {
  const validacion = FiltroCatalogoPortalSchema.safeParse(filtros ?? {});
  if (!validacion.success) {
    return fallo({
      codigo: "VALIDACION_FALLIDA",
      mensajeUsuario: "Filtros de catalogo portal invalidos.",
      reintentable: false,
    });
  }

  const sesionRes = await requerirSesion(["CLIENTE"]);
  if (!sesionRes.ok) return sesionRes;

  const sesion = sesionRes.datos;
  const clienteId = sesion.perfil.cliente_id;
  if (!clienteId) {
    return fallo({
      codigo: "NO_AUTORIZADO",
      mensajeUsuario: "Cuenta de portal sin cliente asociado.",
      reintentable: false,
    });
  }

  const f = validacion.data;
  const supabase = await crearClienteSupabaseServer();

  const [clienteRes, empresaRes, sedesRes, catsRes, tcRes] = await Promise.all([
    supabase
      .from("clientes")
      .select(
        "id, razon_social, lista_precio_id, condicion_habitual, es_moroso, bloqueado_venta"
      )
      .eq("id", clienteId)
      .single(),
    supabase
      .from("empresas")
      .select("id")
      .eq("activo", true)
      .order("codigo", { ascending: true })
      .limit(1)
      .single(),
    supabase
      .from("locales_almacenes")
      .select("id, nombre, direccion")
      .eq("activo", true)
      .eq("visible_portal_cliente", true)
      .order("codigo_tienda", { ascending: true }),
    supabase
      .from("categorias")
      .select("id, codigo, nombre, esquema_atributos")
      .eq("activo", true)
      .order("codigo", { ascending: true }),
    supabase
      .from("tipos_cambio_diario")
      .select("tc_tienda_venta")
      .eq("vigente", true)
      .order("fecha", { ascending: false })
      .limit(1)
      .maybeSingle(),
  ]);

  if (clienteRes.error || !clienteRes.data) {
    return fallo(mapearErrorPostgres(clienteRes.error));
  }
  if (empresaRes.error || !empresaRes.data) {
    return fallo(mapearErrorPostgres(empresaRes.error));
  }

  const cliente = clienteRes.data;
  const empresaId = empresaRes.data.id as string;
  const tcTienda = Number(tcRes.data?.tc_tienda_venta ?? 3.52);
  const categorias = (catsRes.data ?? []).map((c) => ({
    id: c.id as string,
    codigo: c.codigo as string,
    nombre: c.nombre as string,
    esquema_atributos: c.esquema_atributos as string,
  }));

  const desdeIdx = (f.page - 1) * f.pageSize;
  const hastaIdx = desdeIdx + f.pageSize - 1;

  let qProd = supabase
    .from("productos")
    .select(
      "id, codigo, categoria_id, descripcion, marca, modelo, medida_busqueda, atributo_primario, atributo_secundario, atributo_terciario, aplicacion, peso_kg, especificaciones, url_foto, url_ficha_tecnica, urls_video",
      { count: "exact" }
    )
    .eq("activo", true)
    .eq("publicado_portal", true)
    .order("codigo", { ascending: true })
    .range(desdeIdx, hastaIdx);

  if (f.categoria) {
    const catMatch = categorias.find(
      (c) =>
        c.codigo.toUpperCase() === f.categoria?.toUpperCase() ||
        c.esquema_atributos.toUpperCase() === f.categoria?.toUpperCase() ||
        c.id === f.categoria
    );
    if (catMatch) qProd = qProd.eq("categoria_id", catMatch.id);
  }
  if (f.atributoPrimario) {
    qProd = qProd.ilike(
      "atributo_primario",
      `%${f.atributoPrimario.replace(/[%(),]/g, "")}%`
    );
  }
  if (f.atributoSecundario) {
    qProd = qProd.ilike(
      "atributo_secundario",
      `%${f.atributoSecundario.replace(/[%(),]/g, "")}%`
    );
  }
  if (f.atributoTerciario) {
    qProd = qProd.ilike(
      "atributo_terciario",
      `%${f.atributoTerciario.replace(/[%(),]/g, "")}%`
    );
  }
  if (f.marca)
    qProd = qProd.ilike("marca", `%${f.marca.replace(/[%(),]/g, "")}%`);
  if (f.q && f.q.trim().length > 0) {
    const qClean = f.q.replace(/[%(),]/g, " ").trim();
    const compacto = qClean.replace(/[^0-9A-Za-z.]/g, "").toUpperCase();
    const orList = [
      `codigo.ilike.%${qClean}%`,
      `descripcion.ilike.%${qClean}%`,
      `marca.ilike.%${qClean}%`,
      `modelo.ilike.%${qClean}%`,
      `medida_busqueda.ilike.%${qClean}%`,
    ];
    if (compacto.length >= 3 && compacto !== qClean.toUpperCase()) {
      orList.push(`medida_busqueda.ilike.%${compacto}%`);
    }
    qProd = qProd.or(orList.join(","));
  }

  const { data: prodsRaw, error: errProds, count } = await qProd;
  if (errProds) return fallo(mapearErrorPostgres(errProds));

  const prodList = prodsRaw ?? [];
  const prodIds = prodList.map((p) => p.id as string);

  const [preciosRes, stockRes] =
    prodIds.length === 0
      ? [
          { data: [], error: null },
          { data: [], error: null },
        ]
      : await Promise.all([
          supabase
            .from("precios_producto")
            .select("producto_id, precio_usd_con_igv")
            .eq("empresa_id", empresaId)
            .eq("lista_precio_id", cliente.lista_precio_id as string)
            .in("producto_id", prodIds),
          supabase
            .from("v_stock_portal_cliente")
            .select(
              "producto_id, stock_disponible_total, estado_disponibilidad, sedes_disponibilidad"
            )
            .in("producto_id", prodIds),
        ]);

  if (preciosRes.error) return fallo(mapearErrorPostgres(preciosRes.error));
  if (stockRes.error) return fallo(mapearErrorPostgres(stockRes.error));

  const mapPrecios = new Map(
    (preciosRes.data ?? []).map((pr) => [
      pr.producto_id as string,
      Number(pr.precio_usd_con_igv ?? 0),
    ])
  );

  const mapStock = new Map(
    (stockRes.data ?? []).map((st) => [
      st.producto_id as string,
      StockPortalClienteDTOSchema.parse(st),
    ])
  );

  const catMap = new Map(categorias.map((c) => [c.id, c]));

  const productos: ProductoPortalDTO[] = prodList.map((p) => {
    const cat = catMap.get(p.categoria_id as string);
    const puUsd = mapPrecios.get(p.id as string) ?? 0;
    const puPen = redondear(puUsd * tcTienda, 2);
    const videosRaw = Array.isArray(p.urls_video)
      ? (p.urls_video as unknown[]).filter(
          (v): v is string => typeof v === "string"
        )
      : [];

    return {
      id: p.id as string,
      codigo: p.codigo as string,
      descripcion: p.descripcion as string,
      marca: p.marca as string,
      modelo: (p.modelo as string | null) ?? null,
      medida_busqueda: (p.medida_busqueda as string | null) ?? null,
      atributo_primario: (p.atributo_primario as string | null) ?? null,
      atributo_secundario: (p.atributo_secundario as string | null) ?? null,
      atributo_terciario: (p.atributo_terciario as string | null) ?? null,
      aplicacion: (p.aplicacion as string | null) ?? null,
      peso_kg: Number(p.peso_kg ?? 0),
      categoria_codigo: cat?.codigo ?? "GENERAL",
      categoria_nombre: cat?.nombre ?? "GENERAL",
      esquema_atributos: cat?.esquema_atributos ?? "GENERAL",
      especificaciones:
        (p.especificaciones as Record<string, unknown> | null) ?? {},
      url_foto: (p.url_foto as string | null) ?? null,
      url_ficha_tecnica: (p.url_ficha_tecnica as string | null) ?? null,
      urls_video: videosRaw,
      precio_usd_con_igv: puUsd,
      precio_pen_con_igv: puPen,
      disponibilidad: mapStock.get(p.id as string) ?? null,
    };
  });

  const payload = asegurarSinClavesSensibles("CLIENTE", {
    empresaId,
    tcTiendaVenta: tcTienda,
    cliente: {
      id: cliente.id as string,
      razon_social: cliente.razon_social as string,
      lista_precio_id: cliente.lista_precio_id as string,
      condicion_habitual: cliente.condicion_habitual as string,
      es_moroso: Boolean(cliente.es_moroso),
      bloqueado_venta: Boolean(cliente.bloqueado_venta),
    },
    sedesVisibles: (sedesRes.data ?? []).map((s) => ({
      id: s.id as string,
      nombre: s.nombre as string,
      direccion: s.direccion as string,
    })),
    categorias,
    productos,
    total: count ?? productos.length,
    page: f.page,
    pageSize: f.pageSize,
  });

  return exito(payload);
}

export async function crearSolicitudPortalAction(
  input: SolicitudPortalInput
): Promise<Resultado<PedidoClientePortalDTO>> {
  const validacion = SolicitudPortalSchema.safeParse(input);
  if (!validacion.success) {
    return fallo({
      codigo: "VALIDACION_FALLIDA",
      mensajeUsuario:
        validacion.error.issues[0]?.message ??
        "Datos de solicitud invalidos.",
      reintentable: false,
    });
  }

  const sesionRes = await requerirSesion(["CLIENTE"]);
  if (!sesionRes.ok) return sesionRes;

  const sesion = sesionRes.datos;
  const clienteId = sesion.perfil.cliente_id;
  if (!clienteId) {
    return fallo({
      codigo: "NO_AUTORIZADO",
      mensajeUsuario: "Cuenta sin cliente vinculado.",
      reintentable: false,
    });
  }

  const d = validacion.data;
  const supabase = await crearClienteSupabaseServer();
  const accionRpc =
    d.tipo === "PROFORMA" ? "GENERAR_PROFORMA" : "ENVIAR_APROBACION";

  const pCabecera = {
    empresa_id: d.empresaId,
    almacen_id: d.almacenId,
    cliente_id: clienteId,
    orden_compra_cliente: d.ordenCompra ?? null,
    observaciones_despacho_pago: d.observaciones ?? null,
    punto_entrega_direccion: d.direccionEntrega,
    punto_entrega_ubigeo: d.ubigeoEntrega,
    agencia_transporte_id: d.agenciaTransporteId ?? null,
    requiere_guia: true,
  };

  // El RPC ignora cualquier precio enviado por CLIENTE y aplica la lista asignada
  const pItems = d.items.map((it) => ({
    producto_id: it.productoId,
    cantidad: it.cantidad,
    zonas: [],
  }));

  const { data: rpcRes, error: errRpc } = await supabase.rpc(
    "rpc_guardar_o_separar_pedido",
    {
      p_pedido_id: null,
      p_cabecera: pCabecera,
      p_items: pItems,
      p_accion: accionRpc,
      p_idempotency_key: d.idempotencyKey,
    }
  );

  if (errRpc) {
    return fallo(mapearErrorPostgres(errRpc));
  }

  const pedidoId = (rpcRes as { pedido_id?: string } | null)?.pedido_id;
  if (!pedidoId) {
    return fallo({
      codigo: "ERROR_INTERNO",
      mensajeUsuario: "No se pudo confirmar la solicitud creada.",
      reintentable: false,
    });
  }

  const { data: pedidoRow, error: errFetch } = await supabase
    .from("v_pedidos_operativos")
    .select("*")
    .eq("id", pedidoId)
    .eq("cliente_id", clienteId)
    .single();

  if (errFetch || !pedidoRow) {
    return fallo(mapearErrorPostgres(errFetch));
  }

  await invalidarConteoPortalPendientes();
  const dto = PedidoClientePortalDTOSchema.parse(pedidoRow);
  return exito(asegurarSinClavesSensibles("CLIENTE", dto));
}

export interface PedidoPortalDetalleItemDTO {
  id: string;
  numero_linea: number;
  producto_id: string;
  codigo: string;
  descripcion: string;
  marca: string;
  cantidad: number;
  pu_usd_con_igv: number;
  total_linea_usd: number;
  pu_pen_con_igv: number;
  total_linea_pen: number;
}

export async function listarMisPedidosPortalAction(): Promise<
  Resultado<
    Array<{
      pedido: PedidoClientePortalDTO;
      almacenNombre: string | null;
      items: PedidoPortalDetalleItemDTO[];
      comprobantes: ComprobanteDTO[];
      guias: GuiaRemisionDTO[];
    }>
  >
> {
  const sesionRes = await requerirSesion(["CLIENTE"]);
  if (!sesionRes.ok) return sesionRes;

  const clienteId = sesionRes.datos.perfil.cliente_id;
  if (!clienteId) {
    return fallo({
      codigo: "NO_AUTORIZADO",
      mensajeUsuario: "Cuenta sin cliente vinculado.",
      reintentable: false,
    });
  }

  const supabase = await crearClienteSupabaseServer();

  const { data: pedidosRaw, error: errPed } = await supabase
    .from("v_pedidos_operativos")
    .select("*")
    .eq("cliente_id", clienteId)
    .order("fecha_emision", { ascending: false })
    .limit(50);

  if (errPed) return fallo(mapearErrorPostgres(errPed));

  const pedidosDto = (pedidosRaw ?? []).map((p) =>
    PedidoClientePortalDTOSchema.parse(p)
  );
  if (pedidosDto.length === 0) return exito([]);

  const pedidoIds = pedidosDto.map((p) => p.id);
  const almacenIds = Array.from(new Set(pedidosDto.map((p) => p.almacen_id)));

  const [itemsRes, almsRes, compsRes, guiasRes] = await Promise.all([
    supabase
      .from("v_pedido_items_operativos")
      .select(
        "id, pedido_id, numero_linea, producto_id, cantidad, pu_usd_con_igv, total_linea_usd, pu_pen_con_igv, total_linea_pen"
      )
      .in("pedido_id", pedidoIds)
      .order("numero_linea", { ascending: true }),
    supabase
      .from("locales_almacenes")
      .select("id, nombre")
      .in("id", almacenIds),
    supabase
      .from("comprobantes")
      .select("*")
      .eq("cliente_id", clienteId)
      .in("pedido_id", pedidoIds),
    supabase
      .from("guias_remision")
      .select("*")
      .in("pedido_id", pedidoIds),
  ]);

  const prodIds = Array.from(
    new Set((itemsRes.data ?? []).map((i) => i.producto_id as string))
  );
  const { data: prodsRaw } =
    prodIds.length > 0
      ? await supabase
          .from("productos")
          .select("id, codigo, descripcion, marca")
          .in("id", prodIds)
      : { data: [] };

  const mapProds = new Map(
    (prodsRaw ?? []).map((p) => [
      p.id as string,
      {
        codigo: p.codigo as string,
        descripcion: p.descripcion as string,
        marca: p.marca as string,
      },
    ])
  );
  const mapAlms = new Map(
    (almsRes.data ?? []).map((a) => [a.id as string, a.nombre as string])
  );

  const mapItems = new Map<string, PedidoPortalDetalleItemDTO[]>();
  for (const it of itemsRes.data ?? []) {
    const pid = it.pedido_id as string;
    const prod = mapProds.get(it.producto_id as string);
    const arr = mapItems.get(pid) ?? [];
    arr.push({
      id: it.id as string,
      numero_linea: Number(it.numero_linea),
      producto_id: it.producto_id as string,
      codigo: prod?.codigo ?? "",
      descripcion: prod?.descripcion ?? "",
      marca: prod?.marca ?? "",
      cantidad: Number(it.cantidad),
      pu_usd_con_igv: Number(it.pu_usd_con_igv),
      total_linea_usd: Number(it.total_linea_usd),
      pu_pen_con_igv: Number(it.pu_pen_con_igv),
      total_linea_pen: Number(it.total_linea_pen),
    });
    mapItems.set(pid, arr);
  }

  const mapComps = new Map<string, ComprobanteDTO[]>();
  for (const c of compsRes.data ?? []) {
    const dto = ComprobanteDTOSchema.parse(c);
    if (!dto.pedido_id) continue;
    const arr = mapComps.get(dto.pedido_id) ?? [];
    arr.push(dto);
    mapComps.set(dto.pedido_id, arr);
  }

  const mapGuias = new Map<string, GuiaRemisionDTO[]>();
  for (const g of guiasRes.data ?? []) {
    const dto = GuiaRemisionDTOSchema.parse(g);
    if (!dto.pedido_id) continue;
    const arr = mapGuias.get(dto.pedido_id) ?? [];
    arr.push(dto);
    mapGuias.set(dto.pedido_id, arr);
  }

  const resultado = pedidosDto.map((pedido) => ({
    pedido,
    almacenNombre: mapAlms.get(pedido.almacen_id) ?? null,
    items: mapItems.get(pedido.id) ?? [],
    comprobantes: mapComps.get(pedido.id) ?? [],
    guias: mapGuias.get(pedido.id) ?? [],
  }));

  return exito(asegurarSinClavesSensibles("CLIENTE", resultado));
}

export async function listarEstadoCuentaPortalAction(): Promise<
  Resultado<{
    cliente: {
      id: string;
      tipo_documento: string;
      numero_documento: string;
      razon_social: string;
      direccion_fiscal: string;
      condicion_habitual: string;
      dias_credito_autorizados: number;
      linea_credito_usd: number;
      deuda_actual_usd: number;
      credito_disponible_usd: number;
      es_moroso: boolean;
      bloqueado_venta: boolean;
    };
    comprobantes: ComprobanteDTO[];
    direcciones: Array<{
      id: string;
      etiqueta: string;
      direccion_entrega: string;
      ubigeo: string;
      es_principal: boolean;
    }>;
    agencias: Array<{
      id: string;
      ruc: string;
      razon_social: string;
      direccion_agencia: string;
    }>;
    pagos: Array<{
      id: string;
      comprobante_id: string;
      comprobante_numero: string;
      fecha_pago: string;
      metodo_pago: string;
      moneda: string;
      monto_original: number;
      monto_usd_equivalente: number;
      numero_operacion: string | null;
      numero_letra: string | null;
      estado_letra: string | null;
    }>;
  }>
> {
  const sesionRes = await requerirSesion(["CLIENTE"]);
  if (!sesionRes.ok) return sesionRes;

  const clienteId = sesionRes.datos.perfil.cliente_id;
  if (!clienteId) {
    return fallo({
      codigo: "NO_AUTORIZADO",
      mensajeUsuario: "Cuenta sin cliente vinculado.",
      reintentable: false,
    });
  }

  const supabase = await crearClienteSupabaseServer();

  const [cliRes, compRes, dirRes, agRes, pagosRes] = await Promise.all([
    supabase
      .from("clientes")
      .select(
        "id, tipo_documento, numero_documento, razon_social, direccion_fiscal, condicion_habitual, dias_credito_autorizados, linea_credito_usd, deuda_actual_usd, es_moroso, bloqueado_venta"
      )
      .eq("id", clienteId)
      .single(),
    supabase
      .from("comprobantes")
      .select("*")
      .eq("cliente_id", clienteId)
      .order("fecha_emision", { ascending: false })
      .limit(100),
    supabase
      .from("direcciones_cliente")
      .select("id, etiqueta, direccion_entrega, ubigeo, es_principal")
      .eq("cliente_id", clienteId)
      .eq("activo", true),
    supabase
      .from("agencias_transporte")
      .select("id, ruc, razon_social, direccion_agencia")
      .eq("activo", true)
      .order("razon_social", { ascending: true }),
    supabase
      .from("pagos_cobranzas")
      .select(
        "id, comprobante_id, fecha_pago, metodo_pago, moneda, monto_original, monto_usd_equivalente, numero_operacion, numero_letra, estado_letra"
      )
      .eq("cliente_id", clienteId)
      .order("fecha_pago", { ascending: false })
      .limit(50),
  ]);

  if (cliRes.error || !cliRes.data) {
    return fallo(mapearErrorPostgres(cliRes.error));
  }

  const c = cliRes.data;
  const linea = Number(c.linea_credito_usd ?? 0);
  const deuda = Number(c.deuda_actual_usd ?? 0);
  const compDtos = (compRes.data ?? []).map((comp) =>
    ComprobanteDTOSchema.parse(comp)
  );
  const mapCompNum = new Map(
    compDtos.map((comp) => [comp.id, comp.numero_formateado])
  );

  const payload = asegurarSinClavesSensibles("CLIENTE", {
    cliente: {
      id: c.id as string,
      tipo_documento: c.tipo_documento as string,
      numero_documento: c.numero_documento as string,
      razon_social: c.razon_social as string,
      direccion_fiscal: c.direccion_fiscal as string,
      condicion_habitual: c.condicion_habitual as string,
      dias_credito_autorizados: Number(c.dias_credito_autorizados ?? 0),
      linea_credito_usd: linea,
      deuda_actual_usd: deuda,
      credito_disponible_usd: Math.max(0, Number((linea - deuda).toFixed(2))),
      es_moroso: Boolean(c.es_moroso),
      bloqueado_venta: Boolean(c.bloqueado_venta),
    },
    comprobantes: compDtos,
    direcciones: (dirRes.data ?? []).map((d) => ({
      id: d.id as string,
      etiqueta: d.etiqueta as string,
      direccion_entrega: d.direccion_entrega as string,
      ubigeo: d.ubigeo as string,
      es_principal: Boolean(d.es_principal),
    })),
    agencias: (agRes.data ?? []).map((a) => ({
      id: a.id as string,
      ruc: a.ruc as string,
      razon_social: a.razon_social as string,
      direccion_agencia: a.direccion_agencia as string,
    })),
    pagos: (pagosRes.data ?? []).map((p) => ({
      id: p.id as string,
      comprobante_id: p.comprobante_id as string,
      comprobante_numero:
        mapCompNum.get(p.comprobante_id as string) ?? "COMPROBANTE",
      fecha_pago: p.fecha_pago as string,
      metodo_pago: p.metodo_pago as string,
      moneda: p.moneda as string,
      monto_original: Number(p.monto_original ?? 0),
      monto_usd_equivalente: Number(p.monto_usd_equivalente ?? 0),
      numero_operacion: (p.numero_operacion as string | null) ?? null,
      numero_letra: (p.numero_letra as string | null) ?? null,
      estado_letra: (p.estado_letra as string | null) ?? null,
    })),
  });

  return exito(payload);
}
