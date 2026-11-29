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

export const GuardarZonaAlmacenSchema = z.object({
  zonaId: UuidSchema.nullable().optional(),
  almacenId: UuidSchema,
  codigoZona: z
    .string()
    .trim()
    .min(1, "El codigo de zona es obligatorio")
    .max(20, "Maximo 20 caracteres")
    .transform((v) => v.toUpperCase()),
  nombre: z
    .string()
    .trim()
    .max(100, "Maximo 100 caracteres")
    .nullable()
    .optional(),
  pasillo: z
    .string()
    .trim()
    .max(20, "Maximo 20 caracteres")
    .nullable()
    .optional(),
  nivel: z
    .string()
    .trim()
    .max(20, "Maximo 20 caracteres")
    .nullable()
    .optional(),
  capacidadMaxUnidades: z
    .union([z.coerce.number().int().min(0, "Capacidad >= 0"), z.null()])
    .optional(),
  esZonaDefecto: z.boolean().default(false),
});

export type GuardarZonaAlmacenInput = z.infer<typeof GuardarZonaAlmacenSchema>;

export const CambiarEstadoZonaAlmacenSchema = z.object({
  zonaId: UuidSchema,
  activo: z.boolean(),
  motivo: z.string().trim().max(200).optional(),
});

export type CambiarEstadoZonaAlmacenInput = z.infer<
  typeof CambiarEstadoZonaAlmacenSchema
>;

export const GuardarImportacionSchema = z.object({
  importacionId: UuidSchema.nullable().optional(),
  empresaId: UuidSchema,
  codigoCarpeta: z
    .string()
    .trim()
    .min(3, "Codigo de carpeta minimo 3 caracteres")
    .max(40)
    .transform((v) => v.toUpperCase()),
  almacenDestinoId: UuidSchema,
  estado: z
    .enum([
      "PROFORMA",
      "VIAJANDO",
      "EN_ADUANA",
      "INGRESADO_ALMACEN",
      "CANCELADO",
    ])
    .default("VIAJANDO"),
  fechaEmbarque: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .nullable()
    .optional(),
  fechaArriboEstimada: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, "Fecha ETA invalida (YYYY-MM-DD)"),
  marca: z.string().trim().min(1, "La marca es obligatoria").max(80),
  paisOrigen: z.string().trim().max(60).nullable().optional(),
  codigoImportacion: z
    .string()
    .trim()
    .min(2, "El codigo de importacion es obligatorio")
    .max(60),
  numeroContenedor: z
    .string()
    .trim()
    .min(3, "El numero de contenedor es obligatorio")
    .max(40),
  codigoFolderSunat: z
    .string()
    .trim()
    .min(2, "El codigo de folder SUNAT es obligatorio")
    .max(60),
  colorContenedor: z
    .string()
    .trim()
    .min(2, "El color de contenedor es obligatorio")
    .max(40),
  proveedorExterior: z.string().trim().max(150).nullable().optional(),
  numeroInvoiceCi: z.string().trim().max(60).nullable().optional(),
  certificadoHomologacionNro: z.string().trim().max(60).nullable().optional(),
  certificadoTecnicoNro: z.string().trim().max(60).nullable().optional(),
});

export type GuardarImportacionInput = z.infer<typeof GuardarImportacionSchema>;
