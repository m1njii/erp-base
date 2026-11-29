"use server";

import { z } from "zod";
import { obtenerClienteSupabaseAdmin } from "@/server/db/supabase-admin";
import { requerirSesion } from "@/server/security/sesion-actual";
import { UuidSchema } from "@/lib/validaciones/comunes";
import {
  exito,
  fallo,
  mapearErrorPostgres,
  type Resultado,
} from "@/lib/resultado";

const FiltroAuditoriaSchema = z.object({
  usuarioId: UuidSchema.optional(),
  tipoAccion: z
    .enum(["TODOS", "CREAR", "EDITAR", "ANULAR", "LIBERAR"])
    .default("TODOS"),
  modulo: z.string().trim().max(40).optional(),
  fechaDesde: z.string().trim().max(25).optional(),
  fechaHasta: z.string().trim().max(25).optional(),
  q: z.string().trim().max(120).optional(),
  limit: z.coerce.number().int().min(10).max(200).default(100),
});

export type FiltroAuditoriaInput = z.input<typeof FiltroAuditoriaSchema>;

export interface AuditoriaEventoDTO {
  id: string;
  ocurrido_en: string;
  usuario_id: string | null;
  usuario_nombre: string | null;
  rol_ejecutor: string | null;
  almacen_contexto_id: string | null;
  almacen_nombre: string | null;
  modulo: string;
  accion: string;
  entidad_tabla: string;
  entidad_id: string;
  motivo: string | null;
  estado_anterior: Record<string, unknown> | null;
  estado_nuevo: Record<string, unknown> | null;
}

function normalizarFiltroFechaLima(
  raw: string | undefined,
  esFin: boolean
): string | null {
  if (!raw) return null;
  const val = raw.trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(val)) {
    return esFin ? `${val}T23:59:59-05:00` : `${val}T00:00:00-05:00`;
  }
  if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(val)) {
    return esFin ? `${val}:59-05:00` : `${val}:00-05:00`;
  }
  return null;
}

export async function listarAuditoriaEventosAction(
  filtros?: FiltroAuditoriaInput
): Promise<
  Resultado<{
    eventos: AuditoriaEventoDTO[];
    usuarios: Array<{ id: string; nombres_completos: string; rol: string }>;
    modulos: string[];
  }>
> {
  const validacion = FiltroAuditoriaSchema.safeParse(filtros ?? {});
  if (!validacion.success) {
    return fallo({
      codigo: "VALIDACION_FALLIDA",
      mensajeUsuario: "Filtros de auditoria invalidos.",
      reintentable: false,
    });
  }

  const sesionRes = await requerirSesion(["ADMIN"]);
  if (!sesionRes.ok) return sesionRes;

  const f = validacion.data;
  const admin = obtenerClienteSupabaseAdmin();

  let query = admin
    .from("auditoria_eventos")
    .select(
      "id, ocurrido_en, usuario_id, rol_ejecutor, almacen_contexto_id, modulo, accion, entidad_tabla, entidad_id, motivo, estado_anterior, estado_nuevo"
    )
    .order("ocurrido_en", { ascending: false })
    .limit(f.limit);

  if (f.usuarioId) {
    query = query.eq("usuario_id", f.usuarioId);
  }
  if (f.modulo) {
    query = query.eq("modulo", f.modulo);
  }
  if (f.tipoAccion === "CREAR") {
    query = query.or(
      "accion.ilike.%CREA%,accion.ilike.%APERTURA%,accion.ilike.%SUBIR%,accion.ilike.%REGISTRAR%"
    );
  } else if (f.tipoAccion === "EDITAR") {
    query = query.or(
      "accion.ilike.%EDIT%,accion.ilike.%ACTUALIZ%,accion.ilike.%CAMBIO%,accion.ilike.%CERRAR%,accion.ilike.%APROBAR%"
    );
  } else if (f.tipoAccion === "ANULAR") {
    query = query.or(
      "accion.ilike.%ANUL%,accion.ilike.%RECHAZ%,accion.ilike.%DESACTIV%"
    );
  } else if (f.tipoAccion === "LIBERAR") {
    query = query.ilike("accion", "%LIBER%");
  }

  const desdeIso = normalizarFiltroFechaLima(f.fechaDesde, false);
  const hastaIso = normalizarFiltroFechaLima(f.fechaHasta, true);
  if (desdeIso) query = query.gte("ocurrido_en", desdeIso);
  if (hastaIso) query = query.lte("ocurrido_en", hastaIso);

  if (f.q) {
    const term = f.q.replace(/[%(),]/g, " ").trim();
    if (term.length > 0) {
      query = query.or(
        `motivo.ilike.%${term}%,accion.ilike.%${term}%,entidad_tabla.ilike.%${term}%,modulo.ilike.%${term}%`
      );
    }
  }

  const [evRes, usrRes, almRes, modRes] = await Promise.all([
    query,
    admin
      .from("perfiles_usuario")
      .select("id, nombres_completos, rol")
      .order("nombres_completos", { ascending: true }),
    admin.from("locales_almacenes").select("id, codigo_tienda, nombre"),
    admin
      .from("auditoria_eventos")
      .select("modulo")
      .order("ocurrido_en", { ascending: false })
      .limit(200),
  ]);

  if (evRes.error) return fallo(mapearErrorPostgres(evRes.error));

  const mapUsers = new Map(
    (usrRes.data ?? []).map((u) => [
      u.id as string,
      u.nombres_completos as string,
    ])
  );
  const mapAlms = new Map(
    (almRes.data ?? []).map((a) => [
      a.id as string,
      `${a.codigo_tienda} - ${a.nombre}`,
    ])
  );

  const modSet = new Set<string>([
    "PEDIDOS",
    "FACTURACION",
    "ALMACEN",
    "DESPACHOS",
    "CREDITOS",
    "CAJA_TC",
    "IMPORTACIONES",
    "CONFIGURACION",
    "USUARIOS",
    "SEGURIDAD",
  ]);
  for (const m of modRes.data ?? []) {
    if (m.modulo) modSet.add(String(m.modulo));
  }

  const eventos: AuditoriaEventoDTO[] = (evRes.data ?? []).map((r) => ({
    id: r.id as string,
    ocurrido_en: r.ocurrido_en as string,
    usuario_id: (r.usuario_id as string | null) ?? null,
    usuario_nombre: r.usuario_id
      ? mapUsers.get(r.usuario_id as string) ?? null
      : null,
    rol_ejecutor: (r.rol_ejecutor as string | null) ?? null,
    almacen_contexto_id: (r.almacen_contexto_id as string | null) ?? null,
    almacen_nombre: r.almacen_contexto_id
      ? mapAlms.get(r.almacen_contexto_id as string) ?? null
      : null,
    modulo: r.modulo as string,
    accion: r.accion as string,
    entidad_tabla: r.entidad_tabla as string,
    entidad_id: r.entidad_id as string,
    motivo: (r.motivo as string | null) ?? null,
    estado_anterior: (r.estado_anterior as Record<string, unknown> | null) ?? null,
    estado_nuevo: (r.estado_nuevo as Record<string, unknown> | null) ?? null,
  }));

  return exito({
    eventos,
    usuarios: (usrRes.data ?? []).map((u) => ({
      id: u.id as string,
      nombres_completos: u.nombres_completos as string,
      rol: u.rol as string,
    })),
    modulos: Array.from(modSet).sort(),
  });
}
