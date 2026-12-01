import { z } from "zod";
import { UuidSchema } from "@/lib/validaciones/comunes";

export const ConfiguracionOperativaDTOSchema = z
  .object({
    empresa_id: UuidSchema,
    habilitar_borradores_ventas: z.boolean().default(false),
    habilitar_exportacion_fob: z.boolean().default(false),
    habilitar_api_catalogo_externo: z.boolean().default(false),
    requerir_aprobacion_fichas_multimedia: z.boolean().default(false),
    api_catalogo_token_prefijo: z.string().nullable().default(null),
    aprobaciones_requeridas_pedido: z.coerce.number().int().min(1).max(10).default(1),
    usuarios_aprobacion_directa: z.array(UuidSchema).default([]),
    caja_monto_minimo_pen: z.coerce.number().min(0).default(0),
    caja_monto_maximo_pen: z.coerce.number().min(0).default(50000),
    actualizado_en: z.string().nullable().default(null),
  })
  .strip();

export type ConfiguracionOperativaDTO = z.infer<
  typeof ConfiguracionOperativaDTOSchema
>;

export const GuardarConfiguracionOperativaSchema = z
  .object({
    empresaId: UuidSchema,
    habilitarBorradoresVentas: z.boolean(),
    habilitarExportacionFob: z.boolean(),
    habilitarApiCatalogoExterno: z.boolean().default(false),
    requerirAprobacionFichasMultimedia: z.boolean().default(false),
    aprobacionesRequeridasPedido: z.coerce
      .number()
      .int("Debe ser un numero entero.")
      .min(1, "Minimo 1 aprobacion requerida.")
      .max(10, "Maximo 10 aprobaciones requeridas."),
    usuariosAprobacionDirecta: z.array(UuidSchema).default([]),
    cajaMontoMinimoPen: z.coerce
      .number()
      .min(0, "El monto minimo de caja no puede ser negativo."),
    cajaMontoMaximoPen: z.coerce
      .number()
      .min(0, "El monto maximo de caja no puede ser negativo."),
  })
  .refine((data) => data.cajaMontoMaximoPen >= data.cajaMontoMinimoPen, {
    message: "El monto maximo de caja debe ser mayor o igual al monto minimo.",
    path: ["cajaMontoMaximoPen"],
  });

export type GuardarConfiguracionOperativaInput = z.infer<
  typeof GuardarConfiguracionOperativaSchema
>;
