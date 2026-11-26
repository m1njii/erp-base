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
