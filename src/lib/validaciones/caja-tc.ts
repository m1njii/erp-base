import { z } from "zod";
import { UuidSchema } from "./comunes";

export const AperturaCajaTcSchema = z.object({
  empresaId: UuidSchema,
  almacenId: UuidSchema,
  fecha: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, "Formato de fecha invalido (YYYY-MM-DD)"),
  montoAperturaPen: z.coerce
    .number()
    .min(0, "El monto de apertura no puede ser negativo")
    .max(999999.99),
  tcSunatCompra: z.coerce
    .number()
    .positive("T.C. Compra SUNAT debe ser mayor a 0")
    .max(20, "Tipo de cambio fuera de rango"),
  tcSunatVenta: z.coerce
    .number()
    .positive("T.C. Venta SUNAT debe ser mayor a 0")
    .max(20, "Tipo de cambio fuera de rango"),
  tcTiendaVenta: z.coerce
    .number()
    .positive("T.C. Tienda debe ser mayor a 0")
    .max(20, "Tipo de cambio fuera de rango"),
  motivo: z
    .string()
    .trim()
    .min(3, "Indique el motivo de apertura o ajuste")
    .max(250),
  pinSupervisor: z.string().trim().max(32).optional(),
});

export type AperturaCajaTcInput = z.infer<typeof AperturaCajaTcSchema>;

export const FiltroTcHistoricoSchema = z.object({
  empresaId: UuidSchema.optional(),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(10).max(100).default(25),
  fechaDesde: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .optional(),
  fechaHasta: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .optional(),
  busqueda: z.string().trim().max(40).optional(),
});

export type FiltroTcHistoricoInput = z.infer<typeof FiltroTcHistoricoSchema>;
