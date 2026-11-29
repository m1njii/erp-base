import { z } from "zod";
import { UuidSchema } from "./comunes";

export const IniciarSesionSchema = z.object({
  identificador: z
    .string()
    .trim()
    .min(2, "Ingrese su usuario o correo electronico")
    .max(150, "Identificador demasiado largo"),
  password: z
    .string()
    .min(4, "Ingrese su contrasena")
    .max(128, "Contrasena demasiado larga"),
});

export type IniciarSesionInput = z.infer<typeof IniciarSesionSchema>;

export const CambiarTiendaSchema = z.object({
  almacenId: UuidSchema,
});

export type CambiarTiendaInput = z.infer<typeof CambiarTiendaSchema>;

export const CambiarMiPasswordSchema = z
  .object({
    passwordActual: z
      .string()
      .min(4, "Ingrese su contrasena actual")
      .max(128),
    nuevaPassword: z
      .string()
      .min(8, "La nueva contrasena debe tener al menos 8 caracteres")
      .max(128),
    confirmarPassword: z
      .string()
      .min(8, "Confirme la nueva contrasena")
      .max(128),
  })
  .refine((d) => d.nuevaPassword === d.confirmarPassword, {
    message: "La confirmacion no coincide con la nueva contrasena.",
    path: ["confirmarPassword"],
  });

export type CambiarMiPasswordInput = z.infer<typeof CambiarMiPasswordSchema>;
