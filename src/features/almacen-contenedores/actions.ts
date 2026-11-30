"use server";

import { crearClienteSupabaseServer } from "@/server/db/supabase-server";
import { requerirSesion } from "@/server/security/sesion-actual";
import { exito, fallo, mapearErrorPostgres, type Resultado } from "@/lib/resultado";
import { UuidSchema } from "@/lib/validaciones/comunes";

export interface ControlContenedorDTO {
  id: string;
  empresa_id: string;
  almacen_id: string;
  almacen_nombre: string | null;
  codigo_contenedor: string;
  url_foto_candado: string | null;
  url_foto_voucher: string | null;
  url_foto_apertura: string | null;
  url_foto_descarga_completa: string | null;
  hora_inicio: string | null;
  hora_fin: string | null;
  estado: "RECEPCION" | "EN_DESCARGA" | "COMPLETADO";
  observaciones: string | null;
  registrado_por: string;
  registrado_por_nombre: string;
  creado_en: string;
  actualizado_en: string;
}

export async function listarControlContenedoresAction(
  almacenId?: string | null
): Promise<Resultado<ControlContenedorDTO[]>> {
  const sesionRes = await requerirSesion([
    "ADMIN",
    "ALMACENERO",
    "VENDEDOR",
    "CAJA_CREDITOS",
  ]);
  if (!sesionRes.ok) return sesionRes;

  let almacenFiltro: string | null = null;
  if (almacenId && almacenId.trim().length > 0) {
    const parsed = UuidSchema.safeParse(almacenId);
    if (!parsed.success) {
      return fallo({
        codigo: "VALIDACION_FALLIDA",
        mensajeUsuario: "Identificador de almacen invalido.",
        reintentable: false,
      });
    }
    almacenFiltro = parsed.data;
  }

  const supabase = await crearClienteSupabaseServer();
  let query = supabase
    .from("control_contenedores")
    .select(
      "id, empresa_id, almacen_id, codigo_contenedor, url_foto_candado, url_foto_voucher, url_foto_apertura, url_foto_descarga_completa, hora_inicio, hora_fin, estado, observaciones, registrado_por, registrado_por_nombre, creado_en, actualizado_en, locales_almacenes(nombre, codigo_tienda)"
    )
    .order("creado_en", { ascending: false })
    .limit(100);

  if (almacenFiltro) {
    query = query.eq("almacen_id", almacenFiltro);
  }

  const { data, error } = await query;
  if (error) {
    return fallo(mapearErrorPostgres(error));
  }

  const lista: ControlContenedorDTO[] = (data ?? []).map((row) => {
    const alm = row.locales_almacenes as
      | { nombre?: string; codigo_tienda?: string }
      | null;
    const almNombre = alm
      ? `${alm.codigo_tienda ?? ""}:${alm.nombre ?? ""}`.replace(/^:/, "")
      : null;

    return {
      id: row.id as string,
      empresa_id: row.empresa_id as string,
      almacen_id: row.almacen_id as string,
      almacen_nombre: almNombre,
      codigo_contenedor: row.codigo_contenedor as string,
      url_foto_candado: (row.url_foto_candado as string | null) ?? null,
      url_foto_voucher: (row.url_foto_voucher as string | null) ?? null,
      url_foto_apertura: (row.url_foto_apertura as string | null) ?? null,
      url_foto_descarga_completa:
        (row.url_foto_descarga_completa as string | null) ?? null,
      hora_inicio: (row.hora_inicio as string | null) ?? null,
      hora_fin: (row.hora_fin as string | null) ?? null,
      estado: (row.estado as ControlContenedorDTO["estado"]) ?? "RECEPCION",
      observaciones: (row.observaciones as string | null) ?? null,
      registrado_por: row.registrado_por as string,
      registrado_por_nombre:
        (row.registrado_por_nombre as string | null) ?? "Usuario ERP",
      creado_en: row.creado_en as string,
      actualizado_en: row.actualizado_en as string,
    };
  });

  return exito(lista);
}
