import { z } from "zod";

export const UuidSchema = z.string().uuid("Identificador UUID invalido");

export const RucSchema = z
  .string()
  .trim()
  .regex(/^[0-9]{11}$/, "El RUC debe tener exactamente 11 digitos numericos");

export const DniSchema = z
  .string()
  .trim()
  .regex(/^[0-9]{8}$/, "El DNI debe tener 8 digitos numericos");

export const UbigeoSchema = z
  .string()
  .trim()
  .regex(/^[0-9]{6}$/, "El Ubigeo debe tener 6 digitos");

export const CodigoProductoSchema = z
  .string()
  .trim()
  .regex(/^[0-9]{8}$/, "El codigo interno debe tener 8 digitos");

export const MonedaSchema = z.enum(["USD", "PEN"]);

export const RolSistemaSchema = z.enum([
  "ADMIN",
  "VENDEDOR",
  "ALMACENERO",
  "CAJA_CREDITOS",
  "CLIENTE",
]);
