"use server";

import { crearClienteSupabaseServer } from "@/server/db/supabase-server";
import { obtenerClienteSupabaseAdmin } from "@/server/db/supabase-admin";
import { requerirSesion } from "@/server/security/sesion-actual";
import { CACHE_TAGS, invalidarTagsCache } from "@/server/cache/vercel-cache";
import {
  GuardarAgenciaSchema,
  GuardarChoferSchema,
  GuardarListaPrecioSchema,
  GuardarLocalSchema,
  GuardarSerieSchema,
  type GuardarAgenciaInput,
  type GuardarChoferInput,
  type GuardarListaPrecioInput,
  type GuardarLocalInput,
  type GuardarSerieInput,
} from "@/lib/validaciones/configuracion-maestros";
import {
  exito,
  fallo,
  mapearErrorPostgres,
  type Resultado,
} from "@/lib/resultado";

export async function guardarLocalAction(
  input: GuardarLocalInput
): Promise<Resultado<{ id: string; codigo_tienda: string; nombre: string }>> {
  const validacion = GuardarLocalSchema.safeParse(input);
  if (!validacion.success) {
    return fallo({
      codigo: "VALIDACION_FALLIDA",
      mensajeUsuario:
        validacion.error.issues[0]?.message ?? "Datos de local invalidos.",
      reintentable: false,
    });
  }

  const sesionRes = await requerirSesion(["ADMIN"]);
  if (!sesionRes.ok) return sesionRes;

  const d = validacion.data;
  const supabase = await crearClienteSupabaseServer();
  const { data, error } = await supabase.rpc("rpc_guardar_local_almacen", {
    p_almacen_id: d.id ?? null,
    p_empresa_id: d.empresaId,
    p_codigo_tienda: d.codigoTienda,
    p_codigo_subalmacen: d.codigoSubalmacen?.trim() || null,
    p_nombre: d.nombre,
    p_direccion: d.direccion,
    p_ubigeo: d.ubigeo,
    p_visible_portal_cliente: d.visiblePortalCliente,
    p_activo: d.activo,
  });

  if (error) return fallo(mapearErrorPostgres(error));

  await invalidarTagsCache([
    CACHE_TAGS.ALMACENES,
    CACHE_TAGS.CONTEXTO_OPERATIVO,
    CACHE_TAGS.MAESTROS_PEDIDO,
  ]);

  const row = (data ?? {}) as Record<string, unknown>;
  return exito({
    id: String(row.id),
    codigo_tienda: String(row.codigo_tienda),
    nombre: String(row.nombre),
  });
}

export async function guardarSerieAction(
  input: GuardarSerieInput
): Promise<Resultado<{ id: string; serie: string }>> {
  const validacion = GuardarSerieSchema.safeParse(input);
  if (!validacion.success) {
    return fallo({
      codigo: "VALIDACION_FALLIDA",
      mensajeUsuario:
        validacion.error.issues[0]?.message ?? "Datos de serie invalidos.",
      reintentable: false,
    });
  }

  const sesionRes = await requerirSesion(["ADMIN"]);
  if (!sesionRes.ok) return sesionRes;

  const sesion = sesionRes.datos;
  const d = validacion.data;
  const admin = obtenerClienteSupabaseAdmin();

  let rowId = d.id ?? null;
  let estadoAnterior: Record<string, unknown> | null = null;

  if (rowId) {
    const { data: prev } = await admin
      .from("series_documentos")
      .select("tipo_documento, serie, ultimo_correlativo, es_electronica, activo")
      .eq("id", rowId)
      .maybeSingle();
    if (!prev) {
      return fallo({
        codigo: "VALIDACION_FALLIDA",
        mensajeUsuario: "Serie no encontrada.",
        reintentable: false,
      });
    }
    estadoAnterior = prev as Record<string, unknown>;

    const { error } = await admin
      .from("series_documentos")
      .update({
        almacen_id: d.almacenId,
        tipo_documento: d.tipoDocumento,
        serie: d.serie,
        ultimo_correlativo: d.ultimoCorrelativo,
        es_electronica: d.esElectronica,
        activo: d.activo,
      })
      .eq("id", rowId);

    if (error) return fallo(mapearErrorPostgres(error));
  } else {
    const { data, error } = await admin
      .from("series_documentos")
      .insert({
        empresa_id: d.empresaId,
        almacen_id: d.almacenId,
        tipo_documento: d.tipoDocumento,
        serie: d.serie,
        ultimo_correlativo: d.ultimoCorrelativo,
        es_electronica: d.esElectronica,
        activo: d.activo,
      })
      .select("id")
      .single();

    if (error || !data) return fallo(mapearErrorPostgres(error));
    rowId = data.id as string;
  }

  await admin.from("auditoria_eventos").insert({
    usuario_id: sesion.usuarioId,
    rol_ejecutor: sesion.rol,
    almacen_contexto_id: d.almacenId,
    modulo: "CONFIGURACION",
    accion: d.id ? "EDITAR_SERIE" : "CREAR_SERIE",
    entidad_tabla: "series_documentos",
    entidad_id: rowId,
    motivo: `${d.id ? "Edicion" : "Creacion"} de serie ${d.serie} (${d.tipoDocumento})`,
    estado_anterior: estadoAnterior,
    estado_nuevo: {
      tipo_documento: d.tipoDocumento,
      serie: d.serie,
      ultimo_correlativo: d.ultimoCorrelativo,
      es_electronica: d.esElectronica,
      activo: d.activo,
    },
  });

  await invalidarTagsCache([
    CACHE_TAGS.MAESTROS_PEDIDO,
    CACHE_TAGS.CONTEXTO_OPERATIVO,
  ]);

  return exito({ id: rowId, serie: d.serie });
}

export async function guardarListaPrecioAction(
  input: GuardarListaPrecioInput
): Promise<Resultado<{ id: string; codigo: string }>> {
  const validacion = GuardarListaPrecioSchema.safeParse(input);
  if (!validacion.success) {
    return fallo({
      codigo: "VALIDACION_FALLIDA",
      mensajeUsuario:
        validacion.error.issues[0]?.message ??
        "Datos de lista de precios invalidos.",
      reintentable: false,
    });
  }

  const sesionRes = await requerirSesion(["ADMIN"]);
  if (!sesionRes.ok) return sesionRes;

  const sesion = sesionRes.datos;
  const d = validacion.data;
  const admin = obtenerClienteSupabaseAdmin();

  let rowId = d.id ?? null;
  let estadoAnterior: Record<string, unknown> | null = null;

  if (rowId) {
    const { data: prev } = await admin
      .from("listas_precios")
      .select(
        "codigo, nombre, moneda_base, incluye_igv, porcentaje_descuento_referencia, orden_visual, activo"
      )
      .eq("id", rowId)
      .maybeSingle();
    if (!prev) {
      return fallo({
        codigo: "VALIDACION_FALLIDA",
        mensajeUsuario: "Lista de precios no encontrada.",
        reintentable: false,
      });
    }
    estadoAnterior = prev as Record<string, unknown>;

    const { error } = await admin
      .from("listas_precios")
      .update({
        codigo: d.codigo,
        nombre: d.nombre,
        moneda_base: d.monedaBase,
        incluye_igv: d.incluyeIgv,
        porcentaje_descuento_referencia: d.porcentajeDescuentoReferencia,
        orden_visual: d.ordenVisual,
        activo: d.activo,
      })
      .eq("id", rowId);

    if (error) return fallo(mapearErrorPostgres(error));
  } else {
    const { data, error } = await admin
      .from("listas_precios")
      .insert({
        codigo: d.codigo,
        nombre: d.nombre,
        moneda_base: d.monedaBase,
        incluye_igv: d.incluyeIgv,
        porcentaje_descuento_referencia: d.porcentajeDescuentoReferencia,
        orden_visual: d.ordenVisual,
        activo: d.activo,
      })
      .select("id")
      .single();

    if (error || !data) return fallo(mapearErrorPostgres(error));
    rowId = data.id as string;
  }

  await admin.from("auditoria_eventos").insert({
    usuario_id: sesion.usuarioId,
    rol_ejecutor: sesion.rol,
    almacen_contexto_id: sesion.almacenActivoId,
    modulo: "CONFIGURACION",
    accion: d.id ? "EDITAR_LISTA_PRECIO" : "CREAR_LISTA_PRECIO",
    entidad_tabla: "listas_precios",
    entidad_id: rowId,
    motivo: `${d.id ? "Edicion" : "Creacion"} de lista ${d.codigo}: ${d.nombre}`,
    estado_anterior: estadoAnterior,
    estado_nuevo: {
      codigo: d.codigo,
      nombre: d.nombre,
      moneda_base: d.monedaBase,
      incluye_igv: d.incluyeIgv,
      porcentaje_descuento_referencia: d.porcentajeDescuentoReferencia,
      activo: d.activo,
    },
  });

  await invalidarTagsCache([CACHE_TAGS.MAESTROS_PEDIDO]);

  return exito({ id: rowId, codigo: d.codigo });
}

export async function guardarAgenciaAction(
  input: GuardarAgenciaInput
): Promise<Resultado<{ id: string; ruc: string }>> {
  const validacion = GuardarAgenciaSchema.safeParse(input);
  if (!validacion.success) {
    return fallo({
      codigo: "VALIDACION_FALLIDA",
      mensajeUsuario:
        validacion.error.issues[0]?.message ?? "Datos de agencia invalidos.",
      reintentable: false,
    });
  }

  const sesionRes = await requerirSesion(["ADMIN"]);
  if (!sesionRes.ok) return sesionRes;

  const sesion = sesionRes.datos;
  const d = validacion.data;
  const admin = obtenerClienteSupabaseAdmin();

  let rowId = d.id ?? null;
  let estadoAnterior: Record<string, unknown> | null = null;

  if (rowId) {
    const { data: prev } = await admin
      .from("agencias_transporte")
      .select("ruc, razon_social, direccion_agencia, telefono, registro_mtc, activo")
      .eq("id", rowId)
      .maybeSingle();
    if (!prev) {
      return fallo({
        codigo: "VALIDACION_FALLIDA",
        mensajeUsuario: "Agencia de transporte no encontrada.",
        reintentable: false,
      });
    }
    estadoAnterior = prev as Record<string, unknown>;

    const { error } = await admin
      .from("agencias_transporte")
      .update({
        ruc: d.ruc,
        razon_social: d.razonSocial,
        direccion_agencia: d.direccionAgencia,
        ubigeo: d.ubigeo ?? null,
        telefono: d.telefono?.trim() || null,
        registro_mtc: d.registroMtc?.trim() || null,
        activo: d.activo,
      })
      .eq("id", rowId);

    if (error) return fallo(mapearErrorPostgres(error));
  } else {
    const { data, error } = await admin
      .from("agencias_transporte")
      .insert({
        ruc: d.ruc,
        razon_social: d.razonSocial,
        direccion_agencia: d.direccionAgencia,
        ubigeo: d.ubigeo ?? null,
        telefono: d.telefono?.trim() || null,
        registro_mtc: d.registroMtc?.trim() || null,
        activo: d.activo,
      })
      .select("id")
      .single();

    if (error || !data) return fallo(mapearErrorPostgres(error));
    rowId = data.id as string;
  }

  await admin.from("auditoria_eventos").insert({
    usuario_id: sesion.usuarioId,
    rol_ejecutor: sesion.rol,
    almacen_contexto_id: sesion.almacenActivoId,
    modulo: "CONFIGURACION",
    accion: d.id ? "EDITAR_AGENCIA" : "CREAR_AGENCIA",
    entidad_tabla: "agencias_transporte",
    entidad_id: rowId,
    motivo: `${d.id ? "Edicion" : "Creacion"} agencia ${d.ruc} - ${d.razonSocial}`,
    estado_anterior: estadoAnterior,
    estado_nuevo: {
      ruc: d.ruc,
      razon_social: d.razonSocial,
      registro_mtc: d.registroMtc ?? null,
      activo: d.activo,
    },
  });

  await invalidarTagsCache([CACHE_TAGS.MAESTROS_PEDIDO]);

  return exito({ id: rowId, ruc: d.ruc });
}

export async function guardarChoferAction(
  input: GuardarChoferInput
): Promise<Resultado<{ id: string; placa_tracto: string }>> {
  const validacion = GuardarChoferSchema.safeParse(input);
  if (!validacion.success) {
    return fallo({
      codigo: "VALIDACION_FALLIDA",
      mensajeUsuario:
        validacion.error.issues[0]?.message ?? "Datos de chofer invalidos.",
      reintentable: false,
    });
  }

  const sesionRes = await requerirSesion(["ADMIN"]);
  if (!sesionRes.ok) return sesionRes;

  const sesion = sesionRes.datos;
  const d = validacion.data;
  const admin = obtenerClienteSupabaseAdmin();

  let rowId = d.id ?? null;
  let estadoAnterior: Record<string, unknown> | null = null;

  if (rowId) {
    const { data: prev } = await admin
      .from("choferes_vehiculos")
      .select(
        "dni_conductor, nombres_conductor, licencia_conducir, placa_tracto, placa_carreta, marca_vehiculo, carga_util_kg, certificado_habilitacion, activo"
      )
      .eq("id", rowId)
      .maybeSingle();
    if (!prev) {
      return fallo({
        codigo: "VALIDACION_FALLIDA",
        mensajeUsuario: "Conductor o unidad no encontrada.",
        reintentable: false,
      });
    }
    estadoAnterior = prev as Record<string, unknown>;

    const { error } = await admin
      .from("choferes_vehiculos")
      .update({
        dni_conductor: d.dniConductor,
        nombres_conductor: d.nombresConductor,
        licencia_conducir: d.licenciaConducir,
        placa_tracto: d.placaTracto,
        placa_carreta: d.placaCarreta?.trim() || null,
        marca_vehiculo: d.marcaVehiculo?.trim() || null,
        carga_util_kg: d.cargaUtilKg ?? null,
        certificado_habilitacion: d.certificadoHabilitacion?.trim() || null,
        activo: d.activo,
      })
      .eq("id", rowId);

    if (error) return fallo(mapearErrorPostgres(error));
  } else {
    const { data, error } = await admin
      .from("choferes_vehiculos")
      .insert({
        dni_conductor: d.dniConductor,
        nombres_conductor: d.nombresConductor,
        licencia_conducir: d.licenciaConducir,
        placa_tracto: d.placaTracto,
        placa_carreta: d.placaCarreta?.trim() || null,
        marca_vehiculo: d.marcaVehiculo?.trim() || null,
        carga_util_kg: d.cargaUtilKg ?? null,
        certificado_habilitacion: d.certificadoHabilitacion?.trim() || null,
        activo: d.activo,
      })
      .select("id")
      .single();

    if (error || !data) return fallo(mapearErrorPostgres(error));
    rowId = data.id as string;
  }

  await admin.from("auditoria_eventos").insert({
    usuario_id: sesion.usuarioId,
    rol_ejecutor: sesion.rol,
    almacen_contexto_id: sesion.almacenActivoId,
    modulo: "CONFIGURACION",
    accion: d.id ? "EDITAR_CHOFER" : "CREAR_CHOFER",
    entidad_tabla: "choferes_vehiculos",
    entidad_id: rowId,
    motivo: `${d.id ? "Edicion" : "Creacion"} chofer ${d.nombresConductor} (${d.placaTracto})`,
    estado_anterior: estadoAnterior,
    estado_nuevo: {
      dni_conductor: d.dniConductor,
      nombres_conductor: d.nombresConductor,
      placa_tracto: d.placaTracto,
      activo: d.activo,
    },
  });

  await invalidarTagsCache([CACHE_TAGS.MAESTROS_PEDIDO]);

  return exito({ id: rowId, placa_tracto: d.placaTracto });
}
