import { z } from "zod";
import { RolSistemaSchema } from "@/lib/validaciones/comunes";
import { ConfiguracionOperativaDTOSchema } from "@/lib/validaciones/configuracion-operativa";

export type RolSistema = z.infer<typeof RolSistemaSchema>;

// ---------------------------------------------------------------------------
// DTOs de Contexto, Caja y Tipo de Cambio
// ---------------------------------------------------------------------------
export const PerfilPublicoDTOSchema = z
  .object({
    id: z.string().uuid(),
    codigo_empleado: z.string().nullable(),
    username: z.string(),
    email_login: z.string().email(),
    nombres_completos: z.string(),
    rol: RolSistemaSchema,
    empresa_defecto_id: z.string().uuid().nullable(),
    almacen_defecto_id: z.string().uuid().nullable(),
    almacenes_autorizados: z.array(z.string().uuid()),
    cliente_id: z.string().uuid().nullable(),
  })
  .strip();

export type PerfilPublicoDTO = z.infer<typeof PerfilPublicoDTOSchema>;

export const AlmacenDTOSchema = z
  .object({
    id: z.string().uuid(),
    empresa_id: z.string().uuid(),
    codigo_tienda: z.string(),
    codigo_subalmacen: z.string().nullable(),
    nombre: z.string(),
    direccion: z.string(),
    ubigeo: z.string(),
  })
  .strip();

export type AlmacenDTO = z.infer<typeof AlmacenDTOSchema>;

export const TcDTOSchema = z
  .object({
    id: z.string().uuid(),
    fecha: z.string(),
    tc_sunat_compra: z.coerce.number(),
    tc_sunat_venta: z.coerce.number(),
    tc_tienda_venta: z.coerce.number(),
    motivo_cambio: z.string().nullable(),
    vigente: z.boolean(),
  })
  .strip();

export type TcDTO = z.infer<typeof TcDTOSchema>;

export const TcHistoricoDTOSchema = TcDTOSchema.extend({
  almacen_id: z.string().uuid().nullable(),
  almacen_nombre: z.string().nullable().optional(),
  autorizado_por_nombre: z.string().nullable().optional(),
  creado_en: z.string(),
}).strip();

export type TcHistoricoDTO = z.infer<typeof TcHistoricoDTOSchema>;

export const AperturaCajaDTOSchema = z
  .object({
    apertura_caja_id: z.string().uuid(),
    tipo_cambio_id: z.string().uuid(),
    almacen_id: z.string().uuid(),
    fecha: z.string(),
    monto_apertura_pen: z.coerce.number(),
    tc_sunat_compra: z.coerce.number(),
    tc_sunat_venta: z.coerce.number(),
    tc_tienda_venta: z.coerce.number(),
    estado: z.enum(["ABIERTA", "CERRADA"]).default("ABIERTA"),
  })
  .strip();

export type AperturaCajaDTO = z.infer<typeof AperturaCajaDTOSchema>;

export const ContextoOperativoDTOSchema = z
  .object({
    perfil: PerfilPublicoDTOSchema,
    empresa: z
      .object({
        id: z.string().uuid(),
        codigo: z.string(),
        ruc: z.string(),
        razon_social: z.string(),
        nombre_comercial: z.string().nullable(),
      })
      .strip(),
    almacenActivo: AlmacenDTOSchema.nullable(),
    almacenesAutorizados: z.array(AlmacenDTOSchema),
    tcVigente: TcDTOSchema.nullable(),
    aperturaCajaHoy: z
      .object({
        id: z.string().uuid(),
        monto_apertura_pen: z.coerce.number(),
        estado: z.string(),
        abierta_en: z.string(),
      })
      .strip()
      .nullable(),
    cumpleanosHoy: z.array(
      z
        .object({
          id: z.string().uuid(),
          nombres_completos: z.string(),
          codigo_empleado: z.string().nullable(),
        })
        .strip()
    ),
    pedidosPortalPendientesCount: z.coerce.number().int().min(0).default(0),
    configuracionOperativa: ConfiguracionOperativaDTOSchema,
  })
  .strip();

export type ContextoOperativoDTO = z.infer<typeof ContextoOperativoDTOSchema>;

// ---------------------------------------------------------------------------
// DTOs de Pedidos, Stock e Importaciones con Poda Estricta por Rol (.strip())
// ---------------------------------------------------------------------------
const PedidoBaseSchema = z.object({
  id: z.string().uuid(),
  numero_pedido: z.coerce.number(),
  empresa_id: z.string().uuid(),
  almacen_id: z.string().uuid(),
  cliente_id: z.string().uuid(),
  origen_canal: z.enum(["INTERNO", "PORTAL_CLIENTE"]),
  tipo: z.enum(["PROFORMA", "SEPARACION", "PEDIDO"]),
  estado: z.string(),
  fecha_emision: z.string(),
  fecha_despacho_programada: z.string().nullable(),
  nota_ruta: z.string().nullable().optional(),
  despachado_ruta_en: z.string().nullable().optional(),
  condicion_venta: z.enum(["CONTADO", "CREDITO"]),
  dias_vencimiento: z.coerce.number(),
  moneda_facturacion: z.enum(["USD", "PEN"]),
  es_exportacion_fob: z.boolean(),
  tc_tienda_aplicado: z.coerce.number(),
  tc_sunat_aplicado: z.coerce.number(),
  peso_total_kg: z.coerce.number(),
  subtotal_usd: z.coerce.number(),
  igv_usd: z.coerce.number(),
  total_usd: z.coerce.number(),
  subtotal_pen: z.coerce.number(),
  igv_pen: z.coerce.number(),
  total_pen: z.coerce.number(),
  adelanto_usd: z.coerce.number().optional().default(0),
  punto_entrega_direccion: z.string().nullable(),
  punto_entrega_ubigeo: z.string().nullable(),
  tipo_transporte: z.enum(["PRIVADO", "PUBLICO"]).optional().default("PRIVADO"),
});

export const PedidoAdminDTOSchema = PedidoBaseSchema.extend({
  vendedor_id: z.string().uuid().nullable(),
  creado_por: z.string().uuid(),
  expira_separacion_en: z.string().nullable(),
  modalidad_cobro_credito: z.string().nullable(),
  lista_precio_id: z.string().uuid(),
  orden_compra_cliente: z.string().nullable(),
  observaciones_despacho_pago: z.string().nullable(),
  requiere_guia: z.boolean(),
  receptor_nombre: z.string().nullable(),
  receptor_dni: z.string().nullable(),
  agencia_transporte_id: z.string().uuid().nullable(),
  costo_total_usd: z.coerce.number().nullable(),
  utilidad_neta_usd: z.coerce.number().nullable(),
  porcentaje_utilidad: z.coerce.number().nullable(),
}).strip();

export const PedidoComercialDTOSchema = PedidoBaseSchema.extend({
  vendedor_id: z.string().uuid().nullable(),
  expira_separacion_en: z.string().nullable(),
  modalidad_cobro_credito: z.string().nullable(),
  lista_precio_id: z.string().uuid(),
  orden_compra_cliente: z.string().nullable(),
  observaciones_despacho_pago: z.string().nullable(),
  requiere_guia: z.boolean(),
  receptor_nombre: z.string().nullable(),
  receptor_dni: z.string().nullable(),
  agencia_transporte_id: z.string().uuid().nullable(),
}).strip();

export const PedidoClientePortalDTOSchema = PedidoBaseSchema.extend({
  orden_compra_cliente: z.string().nullable(),
  observaciones_despacho_pago: z.string().nullable(),
  agencia_transporte_id: z.string().uuid().nullable(),
}).strip();

export type PedidoAdminDTO = z.infer<typeof PedidoAdminDTOSchema>;
export type PedidoComercialDTO = z.infer<typeof PedidoComercialDTOSchema>;
export type PedidoClientePortalDTO = z.infer<typeof PedidoClientePortalDTOSchema>;
export type PedidoSegunRolDTO =
  | PedidoAdminDTO
  | PedidoComercialDTO
  | PedidoClientePortalDTO;

export const PedidoItemAdminDTOSchema = z
  .object({
    id: z.string().uuid(),
    pedido_id: z.string().uuid(),
    numero_linea: z.coerce.number(),
    producto_id: z.string().uuid(),
    cantidad: z.coerce.number(),
    pu_usd_con_igv: z.coerce.number(),
    total_linea_usd: z.coerce.number(),
    pu_pen_con_igv: z.coerce.number(),
    total_linea_pen: z.coerce.number(),
    peso_unitario_kg: z.coerce.number(),
    peso_linea_kg: z.coerce.number(),
    costo_unitario_usd: z.coerce.number().nullable(),
    costo_linea_usd: z.coerce.number().nullable(),
    semaforo_precio: z.enum(["OPTIMO", "MINIMO", "REQUIERE_AUTORIZACION"]),
  })
  .strip();

export const PedidoItemComercialDTOSchema = z
  .object({
    id: z.string().uuid(),
    pedido_id: z.string().uuid(),
    numero_linea: z.coerce.number(),
    producto_id: z.string().uuid(),
    cantidad: z.coerce.number(),
    pu_usd_con_igv: z.coerce.number(),
    total_linea_usd: z.coerce.number(),
    pu_pen_con_igv: z.coerce.number(),
    total_linea_pen: z.coerce.number(),
    peso_unitario_kg: z.coerce.number(),
    peso_linea_kg: z.coerce.number(),
    semaforo_precio: z.enum(["OPTIMO", "MINIMO", "REQUIERE_AUTORIZACION"]),
  })
  .strip();

export const StockAdminDTOSchema = z
  .object({
    almacen_id: z.string().uuid(),
    producto_id: z.string().uuid(),
    stock_fisico: z.coerce.number(),
    stock_reservado: z.coerce.number(),
    stock_disponible: z.coerce.number(),
    stock_transito_entrante: z.coerce.number(),
    costo_promedio_usd: z.coerce.number(),
    costo_promedio_pen: z.coerce.number(),
  })
  .strip();

export const StockComercialDTOSchema = z
  .object({
    almacen_id: z.string().uuid(),
    producto_id: z.string().uuid(),
    stock_fisico: z.coerce.number(),
    stock_reservado: z.coerce.number(),
    stock_disponible: z.coerce.number(),
    stock_transito_entrante: z.coerce.number(),
  })
  .strip();

export const StockPortalClienteDTOSchema = z
  .object({
    producto_id: z.string().uuid(),
    stock_disponible_total: z.coerce.number(),
    estado_disponibilidad: z.enum([
      "DISPONIBLE",
      "ULTIMAS_UNIDADES",
      "POR_CONFIRMAR",
    ]),
    sedes_disponibilidad: z.array(
      z
        .object({
          almacen_id: z.string().uuid(),
          nombre: z.string(),
          disponibilidad: z.enum([
            "DISPONIBLE",
            "ULTIMAS_UNIDADES",
            "POR_CONFIRMAR",
          ]),
        })
        .strip()
    ),
  })
  .strip();

export const ImportacionAdminDTOSchema = z
  .object({
    id: z.string().uuid(),
    empresa_id: z.string().uuid(),
    codigo_carpeta: z.string(),
    proveedor_exterior: z.string(),
    numero_invoice_ci: z.string().nullable(),
    almacen_destino_id: z.string().uuid(),
    fecha_embarque: z.string().nullable(),
    fecha_arribo_estimada: z.string(),
    estado: z.string(),
    certificado_homologacion_nro: z.string().nullable(),
    certificado_tecnico_nro: z.string().nullable(),
    url_pdf_homologacion: z.string().nullable(),
    marca: z.string().nullable().optional(),
    pais_origen: z.string().nullable().optional(),
    codigo_importacion: z.string().nullable().optional(),
    numero_contenedor: z.string().nullable().optional(),
    codigo_folder_sunat: z.string().nullable().optional(),
    color_contenedor: z.string().nullable().optional(),
    items_viajando: z.array(z.record(z.unknown())),
    costos_importacion_privado: z.record(z.unknown()),
  })
  .strip();

export const ImportacionComercialDTOSchema = z
  .object({
    id: z.string().uuid(),
    empresa_id: z.string().uuid(),
    codigo_carpeta: z.string(),
    almacen_destino_id: z.string().uuid(),
    fecha_embarque: z.string().nullable(),
    fecha_arribo_estimada: z.string(),
    estado: z.string(),
    certificado_homologacion_nro: z.string().nullable(),
    certificado_tecnico_nro: z.string().nullable(),
    url_pdf_homologacion: z.string().nullable(),
    marca: z.string().nullable().optional(),
    pais_origen: z.string().nullable().optional(),
    codigo_importacion: z.string().nullable().optional(),
    numero_contenedor: z.string().nullable().optional(),
    codigo_folder_sunat: z.string().nullable().optional(),
    color_contenedor: z.string().nullable().optional(),
    items_viajando: z.array(z.record(z.unknown())),
  })
  .strip();

// ---------------------------------------------------------------------------
// Sanitizadores Deterministas por Rol
// ---------------------------------------------------------------------------
export function sanitizarPedidoPorRol(
  rol: RolSistema,
  raw: unknown
): PedidoSegunRolDTO {
  if (rol === "ADMIN") {
    return PedidoAdminDTOSchema.parse(raw);
  }
  if (rol === "CLIENTE") {
    return PedidoClientePortalDTOSchema.parse(raw);
  }
  return PedidoComercialDTOSchema.parse(raw);
}

export function sanitizarPedidoItemPorRol(rol: RolSistema, raw: unknown) {
  if (rol === "ADMIN") {
    return PedidoItemAdminDTOSchema.parse(raw);
  }
  return PedidoItemComercialDTOSchema.parse(raw);
}

export function sanitizarStockPorRol(rol: RolSistema, raw: unknown) {
  if (rol === "ADMIN") {
    return StockAdminDTOSchema.parse(raw);
  }
  if (rol === "CLIENTE") {
    return StockPortalClienteDTOSchema.parse(raw);
  }
  return StockComercialDTOSchema.parse(raw);
}

export function sanitizarImportacionPorRol(rol: RolSistema, raw: unknown) {
  if (rol === "ADMIN") {
    return ImportacionAdminDTOSchema.parse(raw);
  }
  return ImportacionComercialDTOSchema.parse(raw);
}

// ---------------------------------------------------------------------------
// DTOs de Kardex, Comprobantes y Guías (con poda estricta de costos)
// ---------------------------------------------------------------------------
const KardexBaseSchema = z.object({
  id: z.string().uuid(),
  correlativo_kardex: z.coerce.number(),
  empresa_id: z.string().uuid(),
  almacen_id: z.string().uuid(),
  zona_id: z.string().uuid().nullable(),
  producto_id: z.string().uuid(),
  fecha_movimiento: z.string(),
  tipo_movimiento: z.string(),
  documento_tipo: z.string(),
  documento_serie: z.string().nullable(),
  documento_numero: z.string(),
  referencia_operacion_id: z.string().uuid(),
  detalle_operacion: z.string(),
  cantidad_entrada: z.coerce.number(),
  cantidad_salida: z.coerce.number(),
  saldo_cantidad: z.coerce.number(),
  precio_venta_usd: z.coerce.number().nullable(),
  tc_sunat_aplicado: z.coerce.number(),
  movimiento_origen_id: z.string().uuid().nullable(),
  creado_por: z.string().uuid(),
});

export const KardexAdminDTOSchema = KardexBaseSchema.extend({
  costo_unitario_usd: z.coerce.number(),
}).strip();

export const KardexOperativoDTOSchema = KardexBaseSchema.strip();

export type KardexAdminDTO = z.infer<typeof KardexAdminDTOSchema>;
export type KardexOperativoDTO = z.infer<typeof KardexOperativoDTOSchema>;
export type KardexSegunRolDTO = KardexAdminDTO | KardexOperativoDTO;

export function sanitizarKardexPorRol(
  rol: RolSistema,
  raw: unknown
): KardexSegunRolDTO {
  if (rol === "ADMIN") {
    return KardexAdminDTOSchema.parse(raw);
  }
  return KardexOperativoDTOSchema.parse(raw);
}

export const ComprobanteDTOSchema = z
  .object({
    id: z.string().uuid(),
    empresa_id: z.string().uuid(),
    almacen_id: z.string().uuid(),
    pedido_id: z.string().uuid().nullable(),
    cliente_id: z.string().uuid(),
    tipo: z.enum(["FACTURA", "BOLETA", "NOTA_CREDITO", "NOTA_DEBITO"]),
    serie_id: z.string().uuid(),
    serie: z.string(),
    correlativo: z.coerce.number(),
    numero_formateado: z.string(),
    fecha_emision: z.string(),
    fecha_vencimiento: z.string(),
    moneda: z.enum(["USD", "PEN"]),
    condicion_venta: z.enum(["CONTADO", "CREDITO"]),
    tc_tienda: z.coerce.number(),
    tc_sunat_venta: z.coerce.number(),
    subtotal_usd: z.coerce.number(),
    igv_usd: z.coerce.number(),
    total_usd: z.coerce.number(),
    subtotal_pen: z.coerce.number(),
    igv_pen: z.coerce.number(),
    total_pen: z.coerce.number(),
    saldo_pendiente_usd: z.coerce.number(),
    comprobante_afectado_id: z.string().uuid().nullable(),
    motivo_nota_o_anulacion: z.string().nullable(),
    estado_tributario: z.string(),
    hash_cpe: z.string().nullable(),
    url_pdf: z.string().nullable(),
    url_xml: z.string().nullable(),
    url_cdr: z.string().nullable(),
    emitido_por: z.string().uuid(),
    anulado_por: z.string().uuid().nullable(),
    anulado_en: z.string().nullable(),
  })
  .strip();

export type ComprobanteDTO = z.infer<typeof ComprobanteDTOSchema>;

export const ComprobanteItemPublicoDTOSchema = z
  .object({
    id: z.string().uuid(),
    comprobante_id: z.string().uuid(),
    numero_linea: z.coerce.number(),
    producto_id: z.string().uuid(),
    codigo_producto: z.string(),
    codigo_sunat: z.string(),
    descripcion_impresa: z.string(),
    unidad_medida: z.string(),
    cantidad: z.coerce.number(),
    valor_unitario_sin_igv: z.coerce.number(),
    precio_unitario_con_igv: z.coerce.number(),
    subtotal_linea: z.coerce.number(),
    igv_linea: z.coerce.number(),
    total_linea: z.coerce.number(),
  })
  .strip();

export type ComprobanteItemPublicoDTO = z.infer<
  typeof ComprobanteItemPublicoDTOSchema
>;

export const GuiaRemisionDTOSchema = z
  .object({
    id: z.string().uuid(),
    empresa_id: z.string().uuid(),
    almacen_origen_id: z.string().uuid(),
    pedido_id: z.string().uuid().nullable(),
    comprobante_id: z.string().uuid().nullable(),
    traslado_id: z.string().uuid().nullable(),
    serie_id: z.string().uuid(),
    serie: z.string(),
    correlativo: z.coerce.number(),
    es_electronica: z.boolean(),
    motivo_traslado_sunat: z.string(),
    modalidad_transporte: z.string(),
    fecha_emision: z.string(),
    fecha_inicio_traslado: z.string(),
    punto_partida_direccion: z.string(),
    punto_partida_ubigeo: z.string(),
    punto_llegada_direccion: z.string(),
    punto_llegada_ubigeo: z.string(),
    peso_bruto_total_kg: z.coerce.number(),
    numero_bultos: z.coerce.number(),
    agencia_transporte_id: z.string().uuid().nullable(),
    chofer_vehiculo_id: z.string().uuid().nullable(),
    receptor_nombre: z.string().nullable(),
    receptor_dni: z.string().nullable(),
    es_despacho_parcial: z.boolean(),
    numero_fraccion: z.coerce.number(),
    estado_despacho: z.string(),
    estado_tributario: z.string(),
    url_pdf: z.string().nullable(),
    url_xml: z.string().nullable(),
    url_foto_guia: z.string().nullable().optional(),
    url_foto_ticket: z.string().nullable().optional(),
    fotos_entrega_urls: z.array(z.string()).optional().default([]),
    evidencia_subida_en: z.string().nullable().optional(),
    evidencia_subida_por: z.string().uuid().nullable().optional(),
    emitido_por: z.string().uuid(),
  })
  .strip();

export type GuiaRemisionDTO = z.infer<typeof GuiaRemisionDTOSchema>;

/**
 * Verificación defensiva de frontera: garantiza que ningún payload enviado
 * a roles no administrativos contenga claves confidenciales.
 */
const PATRONES_CLAVES_PROHIBIDAS = [
  "costo_",
  "utilidad_",
  "porcentaje_utilidad",
  "fob_",
  "pin_autorizacion_hash",
  "costos_importacion_privado",
];

export function asegurarSinClavesSensibles<T>(
  rol: RolSistema,
  payload: T
): T {
  if (rol === "ADMIN") return payload;
  const serializado = JSON.stringify(payload);
  for (const patron of PATRONES_CLAVES_PROHIBIDAS) {
    if (serializado.includes(`"${patron}`)) {
      throw new Error(
        `BLOQUEO_SEGURIDAD: intento de serializar campo confidencial (${patron}) hacia rol ${rol}`
      );
    }
  }
  return payload;
}
