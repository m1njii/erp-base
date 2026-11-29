import { z } from "zod";
import { CodigoProductoSchema, MonedaSchema, UuidSchema } from "./comunes";

export const BuscarStockGlobalSchema = z.object({
  query: z.string().trim().max(120).default(""),
  almacenContextoId: UuidSchema.nullable().optional(),
  categoriaCodigo: z.string().trim().max(20).optional(),
  limit: z.coerce.number().int().min(1).max(100).default(40),
});

export type BuscarStockGlobalInput = z.infer<typeof BuscarStockGlobalSchema>;

export const ListarCatalogoProductosSchema = z.object({
  q: z.string().trim().max(120).optional(),
  codigo: z.string().trim().max(20).optional(),
  categoria: z.string().trim().max(30).optional(),
  atributoPrimario: z.string().trim().max(40).optional(),
  atributoSecundario: z.string().trim().max(40).optional(),
  atributoTerciario: z.string().trim().max(40).optional(),
  marca: z.string().trim().max(80).optional(),
  soloActivos: z.boolean().default(true),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(30),
});

export type ListarCatalogoProductosInput = z.infer<
  typeof ListarCatalogoProductosSchema
>;

export const PrecioListaProductoInputSchema = z.object({
  listaPrecioId: UuidSchema,
  precioUsdConIgv: z.coerce.number().nonnegative(),
  precioMinimoUsdConIgv: z.coerce.number().nonnegative(),
});

export const GuardarProductoSchema = z.object({
  id: UuidSchema.nullable().optional(),
  codigo: CodigoProductoSchema.nullable().optional(),
  codigoProveedor: z.string().trim().max(60).nullable().optional(),
  codigoSunat: z
    .string()
    .trim()
    .regex(/^[0-9]{6,12}$/, "Codigo SUNAT invalido")
    .default("27112700"),
  categoriaId: UuidSchema,
  descripcion: z
    .string()
    .trim()
    .min(3, "La descripcion debe tener al menos 3 caracteres")
    .max(300),
  marca: z.string().trim().min(1, "La marca es obligatoria").max(80),
  modelo: z.string().trim().max(100).nullable().optional(),
  medidaBusqueda: z.string().trim().max(60).nullable().optional(),
  atributoPrimario: z.string().trim().max(40).nullable().optional(),
  atributoSecundario: z.string().trim().max(40).nullable().optional(),
  atributoTerciario: z.string().trim().max(40).nullable().optional(),
  aplicacion: z.string().trim().max(50).nullable().optional(),
  unidadMedidaSunat: z.string().trim().min(2).max(5).default("NIU"),
  pesoKg: z.coerce.number().min(0).default(0),
  cubicaje: z.coerce.number().min(0).default(0),
  monedaOrigen: MonedaSchema.default("USD"),
  afectoPercepcion: z.boolean().default(false),
  perucompras: z.boolean().default(false),
  garantiaMeses: z.coerce.number().int().min(0).max(120).optional(),
  voltajeNominal: z.string().trim().max(30).nullable().optional(),
  potenciaNominal: z.string().trim().max(40).nullable().optional(),
  especificaciones: z.record(z.unknown()).default({}),
  urlFoto: z.string().trim().max(500).nullable().optional(),
  urlFichaTecnica: z.string().trim().max(500).nullable().optional(),
  urlsVideo: z.array(z.string().trim().max(500)).max(4).default([]),
  publicadoPortal: z.boolean().default(true),
  activo: z.boolean().default(true),
  empresaId: UuidSchema.optional(),
  precios: z.array(PrecioListaProductoInputSchema).optional(),
});

export type GuardarProductoInput = z.infer<typeof GuardarProductoSchema>;
