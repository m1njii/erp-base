import { z } from "zod";
import { MonedaSchema, RucSchema, UbigeoSchema, UuidSchema } from "./comunes";

export const GuardarLocalSchema = z.object({
  id: UuidSchema.nullable().optional(),
  empresaId: UuidSchema,
  codigoTienda: z
    .string()
    .trim()
    .min(1, "El codigo de tienda es obligatorio")
    .max(20)
    .transform((v) => v.toUpperCase()),
  codigoSubalmacen: z
    .string()
    .trim()
    .max(20)
    .nullable()
    .optional(),
  nombre: z.string().trim().min(2, "El nombre es obligatorio").max(150),
  direccion: z.string().trim().min(4, "La direccion es obligatoria").max(300),
  ubigeo: UbigeoSchema,
  visiblePortalCliente: z.boolean().default(true),
  activo: z.boolean().default(true),
});

export type GuardarLocalInput = z.infer<typeof GuardarLocalSchema>;

export const GuardarSerieSchema = z.object({
  id: UuidSchema.nullable().optional(),
  empresaId: UuidSchema,
  almacenId: UuidSchema,
  tipoDocumento: z.enum([
    "FACTURA",
    "BOLETA",
    "NOTA_CREDITO",
    "NOTA_DEBITO",
    "GUIA_ELECTRONICA",
    "GUIA_FISICA",
    "NOTA_INGRESO",
    "TRASLADO",
  ]),
  serie: z
    .string()
    .trim()
    .min(2, "La serie debe tener al menos 2 caracteres")
    .max(6, "Maximo 6 caracteres")
    .transform((v) => v.toUpperCase()),
  ultimoCorrelativo: z.coerce
    .number()
    .int("El correlativo debe ser entero")
    .min(0, "El correlativo no puede ser negativo")
    .max(99999999),
  esElectronica: z.boolean().default(true),
  activo: z.boolean().default(true),
});

export type GuardarSerieInput = z.infer<typeof GuardarSerieSchema>;

export const GuardarListaPrecioSchema = z.object({
  id: UuidSchema.nullable().optional(),
  codigo: z
    .string()
    .trim()
    .min(2, "El codigo es obligatorio")
    .max(20)
    .transform((v) => v.toUpperCase()),
  nombre: z.string().trim().min(2, "El nombre es obligatorio").max(80),
  monedaBase: MonedaSchema.default("USD"),
  incluyeIgv: z.boolean().default(true),
  porcentajeDescuentoReferencia: z.coerce
    .number()
    .min(0, "Descuento >= 0%")
    .max(95, "Descuento <= 95%"),
  ordenVisual: z.coerce.number().int().min(1).max(99).default(1),
  activo: z.boolean().default(true),
});

export type GuardarListaPrecioInput = z.infer<typeof GuardarListaPrecioSchema>;

export const GuardarAgenciaSchema = z.object({
  id: UuidSchema.nullable().optional(),
  ruc: RucSchema,
  razonSocial: z
    .string()
    .trim()
    .min(3, "La razon social es obligatoria")
    .max(200),
  direccionAgencia: z
    .string()
    .trim()
    .min(4, "La direccion es obligatoria")
    .max(300),
  ubigeo: UbigeoSchema.nullable().optional(),
  telefono: z.string().trim().max(30).nullable().optional(),
  registroMtc: z.string().trim().max(40).nullable().optional(),
  activo: z.boolean().default(true),
});

export type GuardarAgenciaInput = z.infer<typeof GuardarAgenciaSchema>;

export const GuardarChoferSchema = z.object({
  id: UuidSchema.nullable().optional(),
  dniConductor: z
    .string()
    .trim()
    .min(8, "DNI invalido (8-12 caracteres)")
    .max(12),
  nombresConductor: z
    .string()
    .trim()
    .min(3, "El nombre del conductor es obligatorio")
    .max(150),
  licenciaConducir: z
    .string()
    .trim()
    .min(4, "La licencia de conducir es obligatoria")
    .max(20)
    .transform((v) => v.toUpperCase()),
  placaTracto: z
    .string()
    .trim()
    .min(5, "La placa del tracto es obligatoria")
    .max(15)
    .transform((v) => v.toUpperCase()),
  placaCarreta: z.string().trim().max(15).nullable().optional(),
  marcaVehiculo: z.string().trim().max(60).nullable().optional(),
  cargaUtilKg: z.coerce.number().min(0).max(100000).nullable().optional(),
  certificadoHabilitacion: z.string().trim().max(40).nullable().optional(),
  activo: z.boolean().default(true),
});

export type GuardarChoferInput = z.infer<typeof GuardarChoferSchema>;
