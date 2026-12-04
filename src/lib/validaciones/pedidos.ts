import { z } from "zod";
import { MonedaSchema, UbigeoSchema, UuidSchema } from "./comunes";

export const PedidoItemZonaInputSchema = z.object({
  zonaId: UuidSchema,
  cantidadAsignada: z.coerce.number().int().positive(),
});

export const PedidoItemInputSchema = z.object({
  productoId: UuidSchema,
  cantidad: z.coerce.number().int().positive("Cantidad debe ser mayor a 0"),
  puUsdConIgv: z.coerce.number().nonnegative(),
  zonas: z.array(PedidoItemZonaInputSchema).default([]),
});

export const GuardarPedidoSchema = z.object({
  pedidoId: UuidSchema.nullable().optional(),
  accion: z.enum([
    "GUARDAR_BORRADOR",
    "GENERAR_PROFORMA",
    "GENERAR_SEPARACION",
    "ENVIAR_APROBACION",
  ]),
  idempotencyKey: UuidSchema,
  cabecera: z.object({
    empresaId: UuidSchema,
    almacenId: UuidSchema,
    clienteId: UuidSchema,
    vendedorId: UuidSchema.nullable().optional(),
    condicionVenta: z.enum(["CONTADO", "CREDITO"]).default("CONTADO"),
    diasVencimiento: z.coerce.number().int().min(0).max(365).default(0),
    modalidadCobroCredito: z.string().trim().max(40).optional(),
    listaPrecioId: UuidSchema.optional(),
    monedaFacturacion: MonedaSchema.default("USD"),
    esExportacionFob: z.boolean().default(false),
    adelantoUsd: z.coerce.number().min(0).max(10000000).default(0),
    ordenCompraCliente: z.string().trim().max(50).optional(),
    observacionesDespachoPago: z.string().trim().max(1000).optional(),
    requiereGuia: z.boolean().default(true),
    puntoEntregaDireccion: z.string().trim().max(300).optional(),
    puntoEntregaUbigeo: UbigeoSchema.optional(),
    receptorNombre: z.string().trim().max(150).optional(),
    receptorDni: z.string().trim().max(12).optional(),
    agenciaTransporteId: UuidSchema.nullable().optional(),
    tipoTransporte: z.enum(["PRIVADO", "PUBLICO"]).default("PRIVADO"),
    fechaDespachoProgramada: z
      .string()
      .regex(/^\d{4}-\d{2}-\d{2}$/)
      .optional(),
    notaRuta: z.string().trim().max(500).optional(),
  }),
  items: z.array(PedidoItemInputSchema).min(1, "Agregue al menos un producto"),
});

export const AprobarPedidoSchema = z.object({
  pedidoId: UuidSchema,
  autorizarExcepcion: z.boolean().default(false),
  motivo: z.string().trim().max(250).optional(),
});

export const FacturarPedidoSchema = z.object({
  pedidoId: UuidSchema,
  tipoComprobante: z.enum(["FACTURA", "BOLETA"]),
  serieId: UuidSchema,
  emitirGuia: z.boolean().default(false),
  serieGuiaId: UuidSchema.nullable().optional(),
  idempotencyKey: UuidSchema.optional(),
  transporte: z
    .object({
      modalidadTransporte: z.enum(["01", "02"]).default("01"),
      fechaInicioTraslado: z
        .string()
        .regex(/^\d{4}-\d{2}-\d{2}$/)
        .optional(),
      numeroBultos: z.coerce.number().int().min(1).default(1),
      choferVehiculoId: UuidSchema.nullable().optional(),
    })
    .optional(),
});

export const AnularComprobanteSchema = z.object({
  comprobanteId: UuidSchema,
  modo: z.enum(["ANULACION_DIRECTA", "NOTA_CREDITO_TOTAL"]),
  serieNcId: UuidSchema.nullable().optional(),
  motivo: z
    .string()
    .trim()
    .min(10, "El motivo de anulacion debe tener al menos 10 caracteres")
    .max(250),
});

export const LiberarPedidoSchema = z.object({
  pedidoId: UuidSchema,
  motivo: z
    .string()
    .trim()
    .min(5, "Indique un motivo valido para liberar el pedido")
    .max(250),
});

export const SolicitudPortalSchema = z.object({
  tipo: z.enum(["PROFORMA", "PEDIDO"]),
  empresaId: UuidSchema,
  almacenId: UuidSchema,
  direccionEntrega: z.string().trim().min(5).max(300),
  ubigeoEntrega: UbigeoSchema,
  agenciaTransporteId: UuidSchema.nullable().optional(),
  ordenCompra: z.string().trim().max(50).optional(),
  observaciones: z.string().trim().max(500).optional(),
  idempotencyKey: UuidSchema,
  items: z
    .array(
      z.object({
        productoId: UuidSchema,
        cantidad: z.coerce.number().int().positive(),
      })
    )
    .min(1),
});

export type GuardarPedidoInput = z.infer<typeof GuardarPedidoSchema>;
export type AprobarPedidoInput = z.infer<typeof AprobarPedidoSchema>;
export type FacturarPedidoInput = z.infer<typeof FacturarPedidoSchema>;
export type AnularComprobanteInput = z.infer<typeof AnularComprobanteSchema>;
export type LiberarPedidoInput = z.infer<typeof LiberarPedidoSchema>;
export type SolicitudPortalInput = z.infer<typeof SolicitudPortalSchema>;
