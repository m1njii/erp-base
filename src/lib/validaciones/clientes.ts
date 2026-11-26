import { z } from "zod";
import { RucSchema, UbigeoSchema, UuidSchema } from "./comunes";

export const CrearClienteRapidoSchema = z
  .object({
    tipoDocumento: z.enum(["RUC", "DNI", "CE", "PAS"]),
    numeroDocumento: z
      .string()
      .trim()
      .min(8, "Numero de documento invalido")
      .max(15),
    razonSocial: z.string().trim().min(2).max(200),
    nombreComercial: z.string().trim().max(150).nullable().optional(),
    direccionFiscal: z.string().trim().min(4).max(300),
    ubigeo: UbigeoSchema.nullable().optional(),
    emailFacturacion: z.string().trim().email().max(150).nullable().optional(),
    celular: z.string().trim().max(30).nullable().optional(),
    listaPrecioId: UuidSchema.optional(),
  })
  .superRefine((val, ctx) => {
    if (val.tipoDocumento === "RUC" && !/^[0-9]{11}$/.test(val.numeroDocumento)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["numeroDocumento"],
        message: "El RUC debe tener exactamente 11 digitos",
      });
    }
    if (val.tipoDocumento === "DNI" && !/^[0-9]{8}$/.test(val.numeroDocumento)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["numeroDocumento"],
        message: "El DNI debe tener exactamente 8 digitos",
      });
    }
  });

export type CrearClienteRapidoInput = z.infer<typeof CrearClienteRapidoSchema>;

export const GuardarReceptorRapidoSchema = z.object({
  clienteId: UuidSchema,
  nombresCompletos: z.string().trim().min(3).max(150),
  dni: z
    .string()
    .trim()
    .regex(/^[0-9A-Za-z]{8,12}$/, "Documento de receptor invalido"),
  cargo: z.string().trim().max(80).nullable().optional(),
  celular: z.string().trim().max(30).nullable().optional(),
});

export type GuardarReceptorRapidoInput = z.infer<
  typeof GuardarReceptorRapidoSchema
>;

export const CrearAgenciaRapidaSchema = z.object({
  ruc: RucSchema,
  razonSocial: z.string().trim().min(3).max(200),
  direccionAgencia: z.string().trim().min(4).max(300),
  ubigeo: UbigeoSchema.nullable().optional(),
  telefono: z.string().trim().max(30).nullable().optional(),
  registroMtc: z.string().trim().max(40).nullable().optional(),
});

export type CrearAgenciaRapidaInput = z.infer<typeof CrearAgenciaRapidaSchema>;

export const ActualizarCreditoClienteSchema = z.object({
  clienteId: UuidSchema,
  condicionHabitual: z.enum(["CONTADO", "CREDITO"]),
  diasCreditoAutorizados: z.coerce.number().int().min(0).max(365),
  lineaCreditoUsd: z.coerce.number().min(0).max(10000000),
  esMoroso: z.boolean(),
  bloqueadoVenta: z.boolean(),
  motivo: z.string().trim().min(5).max(250),
});

export type ActualizarCreditoClienteInput = z.infer<
  typeof ActualizarCreditoClienteSchema
>;

export const RegistrarBitacoraSchema = z.object({
  clienteId: UuidSchema,
  contactoNombre: z.string().trim().min(2).max(150),
  tipoInteraccion: z.enum([
    "LLAMADA",
    "VISITA",
    "WHATSAPP",
    "COTIZACION",
    "COBRANZA",
    "RECLAMO",
  ]),
  resumenGestion: z.string().trim().min(5).max(2000),
  proximaAccionFecha: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .nullable()
    .optional(),
});

export type RegistrarBitacoraInput = z.infer<typeof RegistrarBitacoraSchema>;
