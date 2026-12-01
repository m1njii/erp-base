import { z } from "zod";
import { UuidSchema } from "./comunes";

export const RolUsuarioSchema = z.enum([
  "ADMIN",
  "VENDEDOR",
  "ALMACENERO",
  "CAJA_CREDITOS",
  "CLIENTE",
]);

export type RolUsuarioInput = z.infer<typeof RolUsuarioSchema>;

const UsuarioBaseSchema = z.object({
  codigoEmpleado: z
    .string()
    .trim()
    .max(20, "Codigo de empleado maximo 20 caracteres")
    .nullable()
    .optional(),
  username: z
    .string()
    .trim()
    .min(3, "Username minimo 3 caracteres")
    .max(50, "Username maximo 50 caracteres")
    .regex(
      /^[A-Za-z0-9._-]+$/,
      "Username solo permite letras, numeros, punto, guion y guion bajo"
    ),
  emailLogin: z
    .string()
    .trim()
    .email("Correo electronico invalido")
    .max(150, "Correo demasiado largo"),
  nombresCompletos: z
    .string()
    .trim()
    .min(3, "Nombres completos minimo 3 caracteres")
    .max(150, "Nombres completos demasiado largos"),
  rol: RolUsuarioSchema,
  empresaDefectoId: UuidSchema.nullable().optional(),
  almacenDefectoId: UuidSchema.nullable().optional(),
  almacenesAutorizados: z.array(UuidSchema).default([]),
  clienteId: UuidSchema.nullable().optional(),
  fechaNacimiento: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, "Formato de fecha invalido (YYYY-MM-DD)")
    .nullable()
    .optional()
    .or(z.literal("")),
  pinAutorizacion: z
    .string()
    .regex(/^[0-9]{4,8}$/, "El PIN debe tener entre 4 y 8 digitos numericos")
    .optional()
    .or(z.literal("")),
  activo: z.boolean().default(true),
});

function validarAislamientoPorRol(
  data: z.infer<typeof UsuarioBaseSchema>,
  ctx: z.RefinementCtx
) {
  if (data.rol === "CLIENTE") {
    if (!data.clienteId) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["clienteId"],
        message: "Un usuario con rol CLIENTE debe vincularse a un cliente.",
      });
    }
  } else {
    if (!data.almacenDefectoId) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["almacenDefectoId"],
        message: "Seleccione la sede o almacen principal del usuario.",
      });
    }
  }
}

export const CrearUsuarioSchema = UsuarioBaseSchema.extend({
  password: z
    .string()
    .min(8, "La contrasena inicial debe tener al menos 8 caracteres")
    .max(128, "Contrasena demasiado larga"),
}).superRefine(validarAislamientoPorRol);

export type CrearUsuarioInput = z.infer<typeof CrearUsuarioSchema>;

export const ActualizarUsuarioSchema = UsuarioBaseSchema.extend({
  id: UuidSchema,
  password: z
    .string()
    .min(8, "La nueva contrasena debe tener al menos 8 caracteres")
    .max(128, "Contrasena demasiado larga")
    .optional()
    .or(z.literal("")),
}).superRefine(validarAislamientoPorRol);

export type ActualizarUsuarioInput = z.infer<typeof ActualizarUsuarioSchema>;

export const EliminarUsuarioSchema = z.object({
  id: UuidSchema,
});

export type EliminarUsuarioInput = z.infer<typeof EliminarUsuarioSchema>;
