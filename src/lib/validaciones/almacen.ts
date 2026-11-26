import { z } from "zod";
import { UuidSchema } from "./comunes";

export const MovimientoAlmacenItemSchema = z.object({
  productoId: UuidSchema,
  zonaOrigenId: UuidSchema,
  zonaDestinoId: UuidSchema.nullable().optional(),
  cantidad: z.coerce.number().int().positive("Cantidad debe ser mayor a 0"),
  costoUnitarioUsd: z.coerce.number().nonnegative().default(0),
});

export const MovimientoAlmacenZonasSchema = z.object({
  tipoOperacion: z.enum([
    "NOTA_INGRESO",
    "AJUSTE_INGRESO",
    "AJUSTE_SALIDA",
    "TRASLADO_INTERNO_ZONA",
    "TRASLADO_SALIDA_SEDE",
    "TRASLADO_RECEPCION_SEDE",
  ]),
  empresaId: UuidSchema,
  almacenOrigenId: UuidSchema,
  almacenDestinoId: UuidSchema.nullable().optional(),
  motivo: z.string().trim().min(3, "Indique el motivo del movimiento").max(250),
  documentoSoporte: z.string().trim().max(40).default(""),
  items: z
    .array(MovimientoAlmacenItemSchema)
    .min(1, "Debe incluir al menos un producto"),
});

export type MovimientoAlmacenZonasInput = z.infer<
  typeof MovimientoAlmacenZonasSchema
>;

export const FiltroKardexSchema = z.object({
  almacenId: UuidSchema.optional(),
  productoId: UuidSchema.optional(),
  tipoMovimiento: z.string().trim().max(40).optional(),
  fechaDesde: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .optional(),
  fechaHasta: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .optional(),
  q: z.string().trim().max(100).optional(),
  limit: z.coerce.number().int().min(1).max(200).default(80),
});

export type FiltroKardexInput = z.infer<typeof FiltroKardexSchema>;

export const EstadoDespachoGuiaSchema = z.enum([
  "PENDIENTE",
  "EN_RUTA",
  "ENTREGADO",
  "ANULADO",
]);

export type EstadoDespachoGuia = z.infer<typeof EstadoDespachoGuiaSchema>;
