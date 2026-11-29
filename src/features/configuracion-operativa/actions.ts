"use server";

import { obtenerClienteSupabaseAdmin } from "@/server/db/supabase-admin";
import { requerirSesion } from "@/server/security/sesion-actual";
import {
  CACHE_TAGS,
  crearConsultaCacheada,
  invalidarTagsCache,
} from "@/server/cache/vercel-cache";
import {
  ConfiguracionOperativaDTOSchema,
  GuardarConfiguracionOperativaSchema,
  type ConfiguracionOperativaDTO,
  type GuardarConfiguracionOperativaInput,
} from "@/lib/validaciones/configuracion-operativa";
import { UuidSchema } from "@/lib/validaciones/comunes";
import {
  exito,
  fallo,
  mapearErrorPostgres,
  type Resultado,
} from "@/lib/resultado";

async function consultarConfiguracionOperativaEmpresa(
  empresaId: string
): Promise<ConfiguracionOperativaDTO> {
  const admin = obtenerClienteSupabaseAdmin();
  const { data, error } = await admin
    .from("configuracion_operativa_empresa")
    .select(
      "empresa_id, habilitar_borradores_ventas, habilitar_exportacion_fob, aprobaciones_requeridas_pedido, usuarios_aprobacion_directa, caja_monto_minimo_pen, caja_monto_maximo_pen, actualizado_en"
    )
    .eq("empresa_id", empresaId)
    .maybeSingle();

  if (error || !data) {
    return ConfiguracionOperativaDTOSchema.parse({
      empresa_id: empresaId,
    });
  }

  return ConfiguracionOperativaDTOSchema.parse(data);
}

const obtenerConfiguracionOperativaCached = (empresaId: string) =>
  crearConsultaCacheada(
    consultarConfiguracionOperativaEmpresa,
    ["configuracion-operativa-empresa", empresaId],
    {
      tags: [CACHE_TAGS.CONFIG_OPERATIVA, CACHE_TAGS.EMPRESAS],
      revalidateSeconds: 120,
    }
  )(empresaId);

export async function obtenerConfiguracionOperativaAction(
  empresaId?: string
): Promise<Resultado<ConfiguracionOperativaDTO>> {
  const sesionRes = await requerirSesion([
    "ADMIN",
    "VENDEDOR",
    "ALMACENERO",
    "CAJA_CREDITOS",
  ]);
  if (!sesionRes.ok) return sesionRes;

  let empresaResuelta = empresaId;
  if (empresaResuelta && !UuidSchema.safeParse(empresaResuelta).success) {
    return fallo({
      codigo: "VALIDACION_FALLIDA",
      mensajeUsuario: "Identificador de empresa invalido.",
      reintentable: false,
    });
  }

  if (!empresaResuelta) {
    empresaResuelta = sesionRes.datos.perfil.empresa_defecto_id ?? undefined;
  }

  if (!empresaResuelta) {
    const admin = obtenerClienteSupabaseAdmin();
    const { data: emp } = await admin
      .from("empresas")
      .select("id")
      .eq("activo", true)
      .order("codigo", { ascending: true })
      .limit(1)
      .maybeSingle();
    empresaResuelta = emp?.id as string | undefined;
  }

  if (!empresaResuelta) {
    return fallo({
      codigo: "ERROR_INTERNO",
      mensajeUsuario: "No existe una empresa activa configurada.",
      reintentable: true,
    });
  }

  const dto = await obtenerConfiguracionOperativaCached(empresaResuelta);
  return exito(dto);
}

export async function guardarConfiguracionOperativaAction(
  input: GuardarConfiguracionOperativaInput
): Promise<Resultado<ConfiguracionOperativaDTO>> {
  const validacion = GuardarConfiguracionOperativaSchema.safeParse(input);
  if (!validacion.success) {
    return fallo({
      codigo: "VALIDACION_FALLIDA",
      mensajeUsuario:
        validacion.error.issues[0]?.message ??
        "Parametros de configuracion operativa invalidos.",
      reintentable: false,
    });
  }

  const sesionRes = await requerirSesion(["ADMIN"]);
  if (!sesionRes.ok) return sesionRes;

  const sesion = sesionRes.datos;
  const d = validacion.data;
  const admin = obtenerClienteSupabaseAdmin();

  const usuariosUnicos = Array.from(new Set(d.usuariosAprobacionDirecta));

  const { data: previo } = await admin
    .from("configuracion_operativa_empresa")
    .select("*")
    .eq("empresa_id", d.empresaId)
    .maybeSingle();

  const { data: actualizado, error } = await admin
    .from("configuracion_operativa_empresa")
    .upsert(
      {
        empresa_id: d.empresaId,
        habilitar_borradores_ventas: d.habilitarBorradoresVentas,
        habilitar_exportacion_fob: d.habilitarExportacionFob,
        aprobaciones_requeridas_pedido: d.aprobacionesRequeridasPedido,
        usuarios_aprobacion_directa: usuariosUnicos,
        caja_monto_minimo_pen: d.cajaMontoMinimoPen,
        caja_monto_maximo_pen: d.cajaMontoMaximoPen,
        actualizado_por: sesion.usuarioId,
      },
      { onConflict: "empresa_id" }
    )
    .select(
      "empresa_id, habilitar_borradores_ventas, habilitar_exportacion_fob, aprobaciones_requeridas_pedido, usuarios_aprobacion_directa, caja_monto_minimo_pen, caja_monto_maximo_pen, actualizado_en"
    )
    .single();

  if (error || !actualizado) {
    return fallo(mapearErrorPostgres(error));
  }

  await admin.from("auditoria_eventos").insert({
    usuario_id: sesion.usuarioId,
    rol_ejecutor: sesion.rol,
    almacen_contexto_id: sesion.almacenActivoId,
    modulo: "CONFIGURACION",
    accion: "ACTUALIZAR_CONFIG_OPERATIVA",
    entidad_tabla: "configuracion_operativa_empresa",
    entidad_id: d.empresaId,
    motivo: "Actualizacion de parametros y feature flags operativos de empresa",
    estado_anterior: previo ?? null,
    estado_nuevo: actualizado,
  });

  await invalidarTagsCache([
    CACHE_TAGS.CONFIG_OPERATIVA,
    CACHE_TAGS.CONTEXTO_OPERATIVO,
  ]);

  return exito(ConfiguracionOperativaDTOSchema.parse(actualizado));
}
