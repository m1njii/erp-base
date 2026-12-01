"use server";

import { z } from "zod";
import { crearClienteSupabaseServer } from "@/server/db/supabase-server";
import { obtenerClienteSupabaseAdmin } from "@/server/db/supabase-admin";
import { requerirSesion } from "@/server/security/sesion-actual";
import { asegurarSinClavesSensibles } from "@/server/security/redact";
import {
  invalidarMaestrosPedidoCache,
  obtenerMaestrosPedidoEstaticosCached,
} from "@/server/cache/maestros-pedido-cache";
import { UuidSchema } from "@/lib/validaciones/comunes";
import {
  ActualizarCreditoClienteSchema,
  ActualizarEstadoLetraSchema,
  CrearAgenciaRapidaSchema,
  CrearClienteRapidoSchema,
  GuardarReceptorRapidoSchema,
  RegistrarBitacoraSchema,
  RegistrarPagoCobranzaSchema,
  type ActualizarCreditoClienteInput,
  type ActualizarEstadoLetraInput,
  type CrearAgenciaRapidaInput,
  type CrearClienteRapidoInput,
  type GuardarReceptorRapidoInput,
  type RegistrarBitacoraInput,
  type RegistrarPagoCobranzaInput,
} from "@/lib/validaciones/clientes";
import {
  exito,
  fallo,
  mapearErrorPostgres,
  type Resultado,
} from "@/lib/resultado";

export interface ClienteMaestroDTO {
  id: string;
  tipo_documento: string;
  numero_documento: string;
  razon_social: string;
  nombre_comercial: string | null;
  direccion_fiscal: string;
  ubigeo: string | null;
  email_facturacion: string | null;
  celular: string | null;
  lista_precio_id: string;
  lista_precio_codigo: string | null;
  lista_precio_nombre: string | null;
  vendedor_asignado_id: string | null;
  condicion_habitual: "CONTADO" | "CREDITO";
  dias_credito_autorizados: number;
  linea_credito_usd: number;
  deuda_actual_usd: number;
  credito_disponible_usd: number;
  es_moroso: boolean;
  bloqueado_venta: boolean;
  ultima_actualizacion_credito?: {
    ocurrido_en: string;
    accion: string;
    motivo: string | null;
    usuario_nombre: string | null;
  } | null;
  direcciones: Array<{
    id: string;
    etiqueta: string;
    direccion_entrega: string;
    ubigeo: string;
    es_principal: boolean;
  }>;
  contactos: Array<{
    id: string;
    nombres_completos: string;
    dni: string;
    cargo: string | null;
    celular: string | null;
    es_receptor_autorizado: boolean;
  }>;
}

export async function buscarClientesAction(
  q: string = ""
): Promise<Resultado<ClienteMaestroDTO[]>> {
  const sesionRes = await requerirSesion([
    "ADMIN",
    "VENDEDOR",
    "ALMACENERO",
    "CAJA_CREDITOS",
  ]);
  if (!sesionRes.ok) return sesionRes;

  const sesion = sesionRes.datos;
  const supabase = await crearClienteSupabaseServer();
  const termino = q.replace(/[%(),]/g, " ").trim();

  let query = supabase
    .from("clientes")
    .select(
      "id, tipo_documento, numero_documento, razon_social, nombre_comercial, direccion_fiscal, ubigeo, email_facturacion, celular, lista_precio_id, vendedor_asignado_id, condicion_habitual, dias_credito_autorizados, linea_credito_usd, deuda_actual_usd, es_moroso, bloqueado_venta"
    )
    .eq("activo", true)
    .order("razon_social", { ascending: true })
    .limit(40);

  if (termino.length > 0) {
    query = query.or(
      `numero_documento.ilike.%${termino}%,razon_social.ilike.%${termino}%,nombre_comercial.ilike.%${termino}%`
    );
  }

  const { data: clientesRaw, error } = await query;
  if (error) return fallo(mapearErrorPostgres(error));

  const lista = clientesRaw ?? [];
  if (lista.length === 0) return exito([]);

  const clienteIds = lista.map((c) => c.id as string);
  const listaIds = Array.from(
    new Set(lista.map((c) => c.lista_precio_id as string))
  );

  const [dirsRes, contRes, listasRes] = await Promise.all([
    supabase
      .from("direcciones_cliente")
      .select("id, cliente_id, etiqueta, direccion_entrega, ubigeo, es_principal")
      .in("cliente_id", clienteIds)
      .eq("activo", true),
    supabase
      .from("contactos_cliente")
      .select(
        "id, cliente_id, nombres_completos, dni, cargo, celular, es_receptor_autorizado"
      )
      .in("cliente_id", clienteIds)
      .eq("activo", true),
    sesion.rol === "ALMACENERO" || listaIds.length === 0
      ? Promise.resolve({ data: [], error: null })
      : supabase
          .from("listas_precios")
          .select("id, codigo, nombre")
          .in("id", listaIds),
  ]);

  const mapListas = new Map(
    (listasRes.data ?? []).map((l) => [
      l.id as string,
      { codigo: l.codigo as string, nombre: l.nombre as string },
    ])
  );

  const mapDirs = new Map<string, ClienteMaestroDTO["direcciones"]>();
  for (const d of dirsRes.data ?? []) {
    const cid = d.cliente_id as string;
    const arr = mapDirs.get(cid) ?? [];
    arr.push({
      id: d.id as string,
      etiqueta: d.etiqueta as string,
      direccion_entrega: d.direccion_entrega as string,
      ubigeo: d.ubigeo as string,
      es_principal: Boolean(d.es_principal),
    });
    mapDirs.set(cid, arr);
  }

  const mapConts = new Map<string, ClienteMaestroDTO["contactos"]>();
  for (const c of contRes.data ?? []) {
    const cid = c.cliente_id as string;
    const arr = mapConts.get(cid) ?? [];
    arr.push({
      id: c.id as string,
      nombres_completos: c.nombres_completos as string,
      dni: c.dni as string,
      cargo: (c.cargo as string | null) ?? null,
      celular: (c.celular as string | null) ?? null,
      es_receptor_autorizado: Boolean(c.es_receptor_autorizado),
    });
    mapConts.set(cid, arr);
  }

  // Consultar ultima actualizacion crediticia por cliente (solo ADMIN/CAJA_CREDITOS/VENDEDOR)
  const mapUltCred = new Map<
    string,
    NonNullable<ClienteMaestroDTO["ultima_actualizacion_credito"]>
  >();
  if (sesion.rol !== "ALMACENERO" && clienteIds.length > 0) {
    const admin = obtenerClienteSupabaseAdmin();
    const { data: audRows } = await admin
      .from("auditoria_eventos")
      .select("entidad_id, ocurrido_en, accion, motivo, usuario_id")
      .eq("modulo", "CREDITOS")
      .eq("entidad_tabla", "clientes")
      .in("entidad_id", clienteIds)
      .order("ocurrido_en", { ascending: false })
      .limit(250);

    const uids = Array.from(
      new Set(
        (audRows ?? [])
          .map((r) => r.usuario_id as string | null)
          .filter((u): u is string => Boolean(u))
      )
    );
    const { data: users } =
      uids.length > 0
        ? await admin
            .from("perfiles_usuario")
            .select("id, nombres_completos")
            .in("id", uids)
        : { data: [] };
    const mapUser = new Map(
      (users ?? []).map((u) => [u.id as string, u.nombres_completos as string])
    );

    for (const r of audRows ?? []) {
      const cid = r.entidad_id as string;
      if (!mapUltCred.has(cid)) {
        mapUltCred.set(cid, {
          ocurrido_en: r.ocurrido_en as string,
          accion: r.accion as string,
          motivo: (r.motivo as string | null) ?? null,
          usuario_nombre: r.usuario_id
            ? mapUser.get(r.usuario_id as string) ?? null
            : null,
        });
      }
    }
  }

  const resultado: ClienteMaestroDTO[] = lista.map((c) => {
    const linea = Number(c.linea_credito_usd ?? 0);
    const deuda = Number(c.deuda_actual_usd ?? 0);
    const lp = mapListas.get(c.lista_precio_id as string);
    return {
      id: c.id as string,
      tipo_documento: c.tipo_documento as string,
      numero_documento: c.numero_documento as string,
      razon_social: c.razon_social as string,
      nombre_comercial: (c.nombre_comercial as string | null) ?? null,
      direccion_fiscal: c.direccion_fiscal as string,
      ubigeo: (c.ubigeo as string | null) ?? null,
      email_facturacion: (c.email_facturacion as string | null) ?? null,
      celular: (c.celular as string | null) ?? null,
      lista_precio_id: c.lista_precio_id as string,
      lista_precio_codigo: lp?.codigo ?? null,
      lista_precio_nombre: lp?.nombre ?? null,
      vendedor_asignado_id: (c.vendedor_asignado_id as string | null) ?? null,
      condicion_habitual:
        (c.condicion_habitual as "CONTADO" | "CREDITO") ?? "CONTADO",
      dias_credito_autorizados: Number(c.dias_credito_autorizados ?? 0),
      linea_credito_usd: linea,
      deuda_actual_usd: deuda,
      credito_disponible_usd: Math.max(0, Number((linea - deuda).toFixed(2))),
      es_moroso: Boolean(c.es_moroso),
      bloqueado_venta: Boolean(c.bloqueado_venta),
      ultima_actualizacion_credito: mapUltCred.get(c.id as string) ?? null,
      direcciones: mapDirs.get(c.id as string) ?? [],
      contactos: mapConts.get(c.id as string) ?? [],
    };
  });

  return exito(asegurarSinClavesSensibles(sesion.rol, resultado));
}

export async function crearClienteRapidoAction(
  input: CrearClienteRapidoInput
): Promise<Resultado<ClienteMaestroDTO>> {
  const validacion = CrearClienteRapidoSchema.safeParse(input);
  if (!validacion.success) {
    return fallo({
      codigo: "VALIDACION_FALLIDA",
      mensajeUsuario:
        validacion.error.issues[0]?.message ?? "Datos de cliente invalidos.",
      reintentable: false,
    });
  }

  const sesionRes = await requerirSesion(["ADMIN", "VENDEDOR"]);
  if (!sesionRes.ok) return sesionRes;

  const sesion = sesionRes.datos;
  const d = validacion.data;
  const supabase = await crearClienteSupabaseServer();

  let listaPrecioId = d.listaPrecioId;
  if (!listaPrecioId) {
    const { data: listaDefault } = await supabase
      .from("listas_precios")
      .select("id")
      .eq("activo", true)
      .order("orden_visual", { ascending: true })
      .limit(1)
      .single();
    if (!listaDefault?.id) {
      return fallo({
        codigo: "ERROR_INTERNO",
        mensajeUsuario: "No existe una lista de precios activa por defecto.",
        reintentable: false,
      });
    }
    listaPrecioId = listaDefault.id as string;
  }

  const { data: creado, error: errCli } = await supabase
    .from("clientes")
    .insert({
      tipo_documento: d.tipoDocumento,
      numero_documento: d.numeroDocumento,
      razon_social: d.razonSocial.toUpperCase(),
      nombre_comercial: d.nombreComercial
        ? d.nombreComercial.toUpperCase()
        : null,
      direccion_fiscal: d.direccionFiscal.toUpperCase(),
      ubigeo: d.ubigeo ?? null,
      email_facturacion: d.emailFacturacion ?? null,
      celular: d.celular ?? null,
      lista_precio_id: listaPrecioId,
      vendedor_asignado_id: sesion.usuarioId,
      condicion_habitual: "CONTADO",
    })
    .select("*")
    .single();

  if (errCli || !creado) {
    return fallo(mapearErrorPostgres(errCli));
  }

  const ubigeoDir = d.ubigeo ?? "150101";
  const { data: dirData } = await supabase
    .from("direcciones_cliente")
    .insert({
      cliente_id: creado.id as string,
      etiqueta: "Principal",
      direccion_entrega: d.direccionFiscal.toUpperCase(),
      ubigeo: ubigeoDir,
      es_principal: true,
    })
    .select("id, etiqueta, direccion_entrega, ubigeo, es_principal")
    .maybeSingle();

  const dto: ClienteMaestroDTO = {
    id: creado.id as string,
    tipo_documento: creado.tipo_documento as string,
    numero_documento: creado.numero_documento as string,
    razon_social: creado.razon_social as string,
    nombre_comercial: (creado.nombre_comercial as string | null) ?? null,
    direccion_fiscal: creado.direccion_fiscal as string,
    ubigeo: (creado.ubigeo as string | null) ?? null,
    email_facturacion: (creado.email_facturacion as string | null) ?? null,
    celular: (creado.celular as string | null) ?? null,
    lista_precio_id: creado.lista_precio_id as string,
    lista_precio_codigo: null,
    lista_precio_nombre: null,
    vendedor_asignado_id: (creado.vendedor_asignado_id as string | null) ?? null,
    condicion_habitual: "CONTADO",
    dias_credito_autorizados: 0,
    linea_credito_usd: 0,
    deuda_actual_usd: 0,
    credito_disponible_usd: 0,
    es_moroso: false,
    bloqueado_venta: false,
    direcciones: dirData
      ? [
          {
            id: dirData.id as string,
            etiqueta: dirData.etiqueta as string,
            direccion_entrega: dirData.direccion_entrega as string,
            ubigeo: dirData.ubigeo as string,
            es_principal: Boolean(dirData.es_principal),
          },
        ]
      : [],
    contactos: [],
  };

  return exito(asegurarSinClavesSensibles(sesion.rol, dto));
}

export async function guardarReceptorRapidoAction(
  input: GuardarReceptorRapidoInput
): Promise<
  Resultado<{
    id: string;
    cliente_id: string;
    nombres_completos: string;
    dni: string;
    cargo: string | null;
    celular: string | null;
  }>
> {
  const validacion = GuardarReceptorRapidoSchema.safeParse(input);
  if (!validacion.success) {
    return fallo({
      codigo: "VALIDACION_FALLIDA",
      mensajeUsuario:
        validacion.error.issues[0]?.message ?? "Datos de receptor invalidos.",
      reintentable: false,
    });
  }

  const sesionRes = await requerirSesion(["ADMIN", "VENDEDOR"]);
  if (!sesionRes.ok) return sesionRes;

  const d = validacion.data;
  const supabase = await crearClienteSupabaseServer();

  const { data, error } = await supabase
    .from("contactos_cliente")
    .upsert(
      {
        cliente_id: d.clienteId,
        nombres_completos: d.nombresCompletos.toUpperCase(),
        dni: d.dni.toUpperCase(),
        cargo: d.cargo ? d.cargo.toUpperCase() : "RECEPTOR AUTORIZADO",
        celular: d.celular ?? null,
        es_receptor_autorizado: true,
        activo: true,
      },
      { onConflict: "cliente_id,dni" }
    )
    .select("id, cliente_id, nombres_completos, dni, cargo, celular")
    .single();

  if (error || !data) {
    return fallo(mapearErrorPostgres(error));
  }

  await invalidarMaestrosPedidoCache();

  return exito({
    id: data.id as string,
    cliente_id: data.cliente_id as string,
    nombres_completos: data.nombres_completos as string,
    dni: data.dni as string,
    cargo: (data.cargo as string | null) ?? null,
    celular: (data.celular as string | null) ?? null,
  });
}

export async function crearAgenciaRapidaAction(
  input: CrearAgenciaRapidaInput
): Promise<
  Resultado<{
    id: string;
    ruc: string;
    razon_social: string;
    direccion_agencia: string;
    ubigeo: string | null;
    telefono: string | null;
    registro_mtc: string | null;
  }>
> {
  const validacion = CrearAgenciaRapidaSchema.safeParse(input);
  if (!validacion.success) {
    return fallo({
      codigo: "VALIDACION_FALLIDA",
      mensajeUsuario:
        validacion.error.issues[0]?.message ??
        "Datos de agencia de transporte invalidos.",
      reintentable: false,
    });
  }

  const sesionRes = await requerirSesion(["ADMIN", "VENDEDOR"]);
  if (!sesionRes.ok) return sesionRes;

  const d = validacion.data;
  const supabase = await crearClienteSupabaseServer();

  const { data, error } = await supabase
    .from("agencias_transporte")
    .insert({
      ruc: d.ruc,
      razon_social: d.razonSocial.toUpperCase(),
      direccion_agencia: d.direccionAgencia.toUpperCase(),
      ubigeo: d.ubigeo ?? null,
      telefono: d.telefono ?? null,
      registro_mtc: d.registroMtc ?? null,
      activo: true,
    })
    .select(
      "id, ruc, razon_social, direccion_agencia, ubigeo, telefono, registro_mtc"
    )
    .single();

  if (error || !data) {
    return fallo(mapearErrorPostgres(error));
  }

  await invalidarMaestrosPedidoCache();

  return exito({
    id: data.id as string,
    ruc: data.ruc as string,
    razon_social: data.razon_social as string,
    direccion_agencia: data.direccion_agencia as string,
    ubigeo: (data.ubigeo as string | null) ?? null,
    telefono: (data.telefono as string | null) ?? null,
    registro_mtc: (data.registro_mtc as string | null) ?? null,
  });
}

export async function listarMaestrosPedidoAction(
  almacenId?: string | null
): Promise<
  Resultado<{
    almacenId: string | null;
    listasPrecios: Array<{
      id: string;
      codigo: string;
      nombre: string;
      orden_visual: number;
    }>;
    agenciasTransporte: Array<{
      id: string;
      ruc: string;
      razon_social: string;
      direccion_agencia: string;
      ubigeo: string | null;
    }>;
    choferesVehiculos: Array<{
      id: string;
      dni_conductor: string;
      nombres_conductor: string;
      licencia_conducir: string;
      placa_tracto: string;
      marca_vehiculo: string | null;
    }>;
    vendedores: Array<{
      id: string;
      codigo_empleado: string | null;
      username: string;
      nombres_completos: string;
      rol: string;
    }>;
    seriesActivas: Array<{
      id: string;
      tipo_documento: string;
      serie: string;
      ultimo_correlativo: number;
      es_electronica: boolean;
    }>;
    zonasAlmacen: Array<{
      id: string;
      codigo_zona: string;
      pasillo: string | null;
      nivel: string | null;
      es_zona_defecto: boolean;
    }>;
  }>
> {
  const sesionRes = await requerirSesion([
    "ADMIN",
    "VENDEDOR",
    "ALMACENERO",
    "CAJA_CREDITOS",
  ]);
  if (!sesionRes.ok) return sesionRes;

  const sesion = sesionRes.datos;
  const almResuelto = almacenId ?? sesion.almacenActivoId ?? null;
  if (almResuelto && !UuidSchema.safeParse(almResuelto).success) {
    return fallo({
      codigo: "VALIDACION_FALLIDA",
      mensajeUsuario: "Identificador de almacen invalido.",
      reintentable: false,
    });
  }

  const supabase = await crearClienteSupabaseServer();

  const [
    estaticosRes,
    seriesRes,
    zonasRes,
  ] = await Promise.all([
    obtenerMaestrosPedidoEstaticosCached(sesion.rol),
    almResuelto
      ? supabase
          .from("series_documentos")
          .select(
            "id, tipo_documento, serie, ultimo_correlativo, es_electronica"
          )
          .eq("almacen_id", almResuelto)
          .eq("activo", true)
          .order("tipo_documento", { ascending: true })
      : Promise.resolve({ data: [], error: null }),
    almResuelto && sesion.rol !== "CAJA_CREDITOS"
      ? supabase
          .from("zonas_almacen")
          .select("id, codigo_zona, pasillo, nivel, es_zona_defecto")
          .eq("almacen_id", almResuelto)
          .eq("activo", true)
          .order("es_zona_defecto", { ascending: false })
          .order("codigo_zona", { ascending: true })
      : Promise.resolve({ data: [], error: null }),
  ]);

  const payload = asegurarSinClavesSensibles(sesion.rol, {
    almacenId: almResuelto,
    listasPrecios: estaticosRes.listasPrecios,
    agenciasTransporte: estaticosRes.agenciasTransporte,
    choferesVehiculos: estaticosRes.choferesVehiculos,
    vendedores: estaticosRes.vendedores,
    seriesActivas: (seriesRes.data ?? []).map((s) => ({
      id: s.id as string,
      tipo_documento: s.tipo_documento as string,
      serie: s.serie as string,
      ultimo_correlativo: Number(s.ultimo_correlativo ?? 0),
      es_electronica: Boolean(s.es_electronica),
    })),
    zonasAlmacen: (zonasRes.data ?? []).map((z) => ({
      id: z.id as string,
      codigo_zona: z.codigo_zona as string,
      pasillo: (z.pasillo as string | null) ?? null,
      nivel: (z.nivel as string | null) ?? null,
      es_zona_defecto: Boolean(z.es_zona_defecto),
    })),
  });

  return exito(payload);
}

export async function actualizarCreditoClienteAction(
  input: ActualizarCreditoClienteInput
): Promise<
  Resultado<{
    clienteId: string;
    condicionHabitual: string;
    diasCreditoAutorizados: number;
    lineaCreditoUsd: number;
    esMoroso: boolean;
    bloqueadoVenta: boolean;
  }>
> {
  const validacion = ActualizarCreditoClienteSchema.safeParse(input);
  if (!validacion.success) {
    return fallo({
      codigo: "VALIDACION_FALLIDA",
      mensajeUsuario:
        validacion.error.issues[0]?.message ??
        "Datos de linea de credito invalidos.",
      reintentable: false,
    });
  }

  const sesionRes = await requerirSesion(["ADMIN", "CAJA_CREDITOS"]);
  if (!sesionRes.ok) return sesionRes;

  const sesion = sesionRes.datos;
  const d = validacion.data;
  const supabase = await crearClienteSupabaseServer();

  const { data: anterior, error: errPrev } = await supabase
    .from("clientes")
    .select(
      "condicion_habitual, dias_credito_autorizados, linea_credito_usd, es_moroso, bloqueado_venta"
    )
    .eq("id", d.clienteId)
    .single();

  if (errPrev || !anterior) {
    return fallo(mapearErrorPostgres(errPrev));
  }

  const { data: actualizado, error: errUpd } = await supabase
    .from("clientes")
    .update({
      condicion_habitual: d.condicionHabitual,
      dias_credito_autorizados: d.diasCreditoAutorizados,
      linea_credito_usd: d.lineaCreditoUsd,
      es_moroso: d.esMoroso,
      bloqueado_venta: d.bloqueadoVenta,
    })
    .eq("id", d.clienteId)
    .select(
      "id, condicion_habitual, dias_credito_autorizados, linea_credito_usd, es_moroso, bloqueado_venta"
    )
    .single();

  if (errUpd || !actualizado) {
    return fallo(mapearErrorPostgres(errUpd));
  }

  // Registro inmutable de auditoría vía cliente sistema tras validar rol
  const admin = obtenerClienteSupabaseAdmin();
  await admin.from("auditoria_eventos").insert({
    usuario_id: sesion.usuarioId,
    rol_ejecutor: sesion.rol,
    almacen_contexto_id: sesion.almacenActivoId,
    modulo: "CREDITOS",
    accion: "ACTUALIZAR_CREDITO_CLIENTE",
    entidad_tabla: "clientes",
    entidad_id: d.clienteId,
    motivo: d.motivo,
    estado_anterior: anterior,
    estado_nuevo: {
      condicion_habitual: actualizado.condicion_habitual,
      dias_credito_autorizados: actualizado.dias_credito_autorizados,
      linea_credito_usd: actualizado.linea_credito_usd,
      es_moroso: actualizado.es_moroso,
      bloqueado_venta: actualizado.bloqueado_venta,
    },
  });

  return exito({
    clienteId: actualizado.id as string,
    condicionHabitual: actualizado.condicion_habitual as string,
    diasCreditoAutorizados: Number(actualizado.dias_credito_autorizados ?? 0),
    lineaCreditoUsd: Number(actualizado.linea_credito_usd ?? 0),
    esMoroso: Boolean(actualizado.es_moroso),
    bloqueadoVenta: Boolean(actualizado.bloqueado_venta),
  });
}

const FiltroBitacoraSchema = z.object({
  clienteId: UuidSchema.optional(),
  tipoInteraccion: z
    .enum(["LLAMADA", "VISITA", "WHATSAPP", "COTIZACION", "COBRANZA", "RECLAMO"])
    .optional(),
  limit: z.coerce.number().int().min(1).max(200).default(80),
});

export interface BitacoraRegistroDTO {
  id: string;
  cliente_id: string;
  cliente_razon_social: string | null;
  cliente_documento: string | null;
  vendedor_id: string;
  vendedor_nombre: string | null;
  contacto_nombre: string;
  tipo_interaccion: string;
  resumen_gestion: string;
  proxima_accion_fecha: string | null;
  revisado_jefatura: boolean;
  creado_en: string;
}

export async function listarBitacoraAction(
  filtros?: z.input<typeof FiltroBitacoraSchema>
): Promise<Resultado<BitacoraRegistroDTO[]>> {
  const validacion = FiltroBitacoraSchema.safeParse(filtros ?? {});
  if (!validacion.success) {
    return fallo({
      codigo: "VALIDACION_FALLIDA",
      mensajeUsuario: "Filtros de bitacora invalidos.",
      reintentable: false,
    });
  }

  const sesionRes = await requerirSesion([
    "ADMIN",
    "VENDEDOR",
    "CAJA_CREDITOS",
  ]);
  if (!sesionRes.ok) return sesionRes;

  const sesion = sesionRes.datos;
  const f = validacion.data;
  const supabase = await crearClienteSupabaseServer();

  let query = supabase
    .from("bitacora_clientes")
    .select(
      "id, cliente_id, vendedor_id, contacto_nombre, tipo_interaccion, resumen_gestion, proxima_accion_fecha, revisado_jefatura, creado_en"
    )
    .order("creado_en", { ascending: false })
    .limit(f.limit);

  if (f.clienteId) query = query.eq("cliente_id", f.clienteId);
  if (f.tipoInteraccion) query = query.eq("tipo_interaccion", f.tipoInteraccion);

  const { data: rows, error } = await query;
  if (error) return fallo(mapearErrorPostgres(error));

  const lista = rows ?? [];
  const cliIds = Array.from(new Set(lista.map((r) => r.cliente_id as string)));
  const vendIds = Array.from(new Set(lista.map((r) => r.vendedor_id as string)));

  const [cliRes, vendRes] = await Promise.all([
    cliIds.length > 0
      ? supabase
          .from("clientes")
          .select("id, numero_documento, razon_social")
          .in("id", cliIds)
      : Promise.resolve({ data: [], error: null }),
    vendIds.length > 0
      ? supabase
          .from("perfiles_usuario")
          .select("id, nombres_completos")
          .in("id", vendIds)
      : Promise.resolve({ data: [], error: null }),
  ]);

  const mapCli = new Map(
    (cliRes.data ?? []).map((c) => [
      c.id as string,
      {
        numero_documento: c.numero_documento as string,
        razon_social: c.razon_social as string,
      },
    ])
  );
  const mapVend = new Map(
    (vendRes.data ?? []).map((v) => [
      v.id as string,
      v.nombres_completos as string,
    ])
  );

  const registros: BitacoraRegistroDTO[] = lista.map((r) => {
    const cli = mapCli.get(r.cliente_id as string);
    return {
      id: r.id as string,
      cliente_id: r.cliente_id as string,
      cliente_razon_social: cli?.razon_social ?? null,
      cliente_documento: cli?.numero_documento ?? null,
      vendedor_id: r.vendedor_id as string,
      vendedor_nombre: mapVend.get(r.vendedor_id as string) ?? null,
      contacto_nombre: r.contacto_nombre as string,
      tipo_interaccion: r.tipo_interaccion as string,
      resumen_gestion: r.resumen_gestion as string,
      proxima_accion_fecha: (r.proxima_accion_fecha as string | null) ?? null,
      revisado_jefatura: Boolean(r.revisado_jefatura),
      creado_en: r.creado_en as string,
    };
  });

  return exito(asegurarSinClavesSensibles(sesion.rol, registros));
}

export async function registrarBitacoraAction(
  input: RegistrarBitacoraInput
): Promise<Resultado<{ id: string; creadoEn: string }>> {
  const validacion = RegistrarBitacoraSchema.safeParse(input);
  if (!validacion.success) {
    return fallo({
      codigo: "VALIDACION_FALLIDA",
      mensajeUsuario:
        validacion.error.issues[0]?.message ?? "Datos de bitacora invalidos.",
      reintentable: false,
    });
  }

  const sesionRes = await requerirSesion([
    "ADMIN",
    "VENDEDOR",
    "CAJA_CREDITOS",
  ]);
  if (!sesionRes.ok) return sesionRes;

  const sesion = sesionRes.datos;
  const d = validacion.data;
  const supabase = await crearClienteSupabaseServer();

  const { data, error } = await supabase
    .from("bitacora_clientes")
    .insert({
      cliente_id: d.clienteId,
      vendedor_id: sesion.usuarioId,
      contacto_nombre: d.contactoNombre.toUpperCase(),
      tipo_interaccion: d.tipoInteraccion,
      resumen_gestion: d.resumenGestion,
      proxima_accion_fecha: d.proximaAccionFecha ?? null,
    })
    .select("id, creado_en")
    .single();

  if (error || !data) {
    return fallo(mapearErrorPostgres(error));
  }

  await invalidarMaestrosPedidoCache();

  return exito({
    id: data.id as string,
    creadoEn: data.creado_en as string,
  });
}

export interface HistorialCreditoCambioDTO {
  id: string;
  ocurrido_en: string;
  accion: string;
  motivo: string | null;
  usuario_nombre: string | null;
  rol_ejecutor: string | null;
  estado_anterior: Record<string, unknown> | null;
  estado_nuevo: Record<string, unknown> | null;
}

export async function listarHistorialCreditoClienteAction(
  clienteId: string
): Promise<Resultado<HistorialCreditoCambioDTO[]>> {
  const validId = UuidSchema.safeParse(clienteId);
  if (!validId.success) {
    return fallo({
      codigo: "VALIDACION_FALLIDA",
      mensajeUsuario: "Identificador de cliente invalido.",
      reintentable: false,
    });
  }

  const sesionRes = await requerirSesion(["ADMIN", "CAJA_CREDITOS", "VENDEDOR"]);
  if (!sesionRes.ok) return sesionRes;

  const admin = obtenerClienteSupabaseAdmin();
  const { data: rows, error } = await admin
    .from("auditoria_eventos")
    .select(
      "id, ocurrido_en, accion, motivo, usuario_id, rol_ejecutor, estado_anterior, estado_nuevo"
    )
    .eq("modulo", "CREDITOS")
    .eq("entidad_tabla", "clientes")
    .eq("entidad_id", validId.data)
    .order("ocurrido_en", { ascending: false })
    .limit(10);

  if (error) return fallo(mapearErrorPostgres(error));

  const uids = Array.from(
    new Set(
      (rows ?? [])
        .map((r) => r.usuario_id as string | null)
        .filter((u): u is string => Boolean(u))
    )
  );
  const { data: users } =
    uids.length > 0
      ? await admin
          .from("perfiles_usuario")
          .select("id, nombres_completos")
          .in("id", uids)
      : { data: [] };
  const mapUsers = new Map(
    (users ?? []).map((u) => [u.id as string, u.nombres_completos as string])
  );

  const historial: HistorialCreditoCambioDTO[] = (rows ?? []).map((r) => ({
    id: r.id as string,
    ocurrido_en: r.ocurrido_en as string,
    accion: r.accion as string,
    motivo: (r.motivo as string | null) ?? null,
    usuario_nombre: r.usuario_id
      ? mapUsers.get(r.usuario_id as string) ?? null
      : null,
    rol_ejecutor: (r.rol_ejecutor as string | null) ?? null,
    estado_anterior: (r.estado_anterior as Record<string, unknown> | null) ?? null,
    estado_nuevo: (r.estado_nuevo as Record<string, unknown> | null) ?? null,
  }));

  return exito(asegurarSinClavesSensibles(sesionRes.datos.rol, historial));
}

export interface ComprobantePendienteCobranzaDTO {
  id: string;
  almacen_id: string;
  cliente_id: string;
  cliente_razon_social: string;
  cliente_documento: string;
  tipo: string;
  numero_formateado: string;
  fecha_emision: string;
  fecha_vencimiento: string;
  moneda: "USD" | "PEN";
  tc_tienda: number;
  total_usd: number;
  total_pen: number;
  saldo_pendiente_usd: number;
}

export interface PagoCobranzaDTO {
  id: string;
  cliente_id: string;
  cliente_razon_social: string;
  comprobante_id: string;
  comprobante_numero: string;
  fecha_pago: string;
  metodo_pago: string;
  moneda: "USD" | "PEN";
  monto_original: number;
  tc_aplicado: number;
  monto_usd_equivalente: number;
  numero_operacion: string | null;
  numero_letra: string | null;
  fecha_vencimiento_letra: string | null;
  estado_letra: string | null;
  observacion: string | null;
  registrado_por_nombre: string | null;
}

export async function listarCobranzasPendientesAction(
  clienteId?: string
): Promise<
  Resultado<{
    comprobantesPendientes: ComprobantePendienteCobranzaDTO[];
    pagosRecientes: PagoCobranzaDTO[];
  }>
> {
  if (clienteId && !UuidSchema.safeParse(clienteId).success) {
    return fallo({
      codigo: "VALIDACION_FALLIDA",
      mensajeUsuario: "Cliente invalido.",
      reintentable: false,
    });
  }

  const sesionRes = await requerirSesion(["ADMIN", "CAJA_CREDITOS", "VENDEDOR"]);
  if (!sesionRes.ok) return sesionRes;

  const sesion = sesionRes.datos;
  const supabase = await crearClienteSupabaseServer();

  let qComps = supabase
    .from("comprobantes")
    .select(
      "id, almacen_id, cliente_id, tipo, numero_formateado, fecha_emision, fecha_vencimiento, moneda, tc_tienda, total_usd, total_pen, saldo_pendiente_usd, estado_tributario"
    )
    .gt("saldo_pendiente_usd", 0)
    .not("estado_tributario", "in", "(ANULADO,RECHAZADO)")
    .order("fecha_vencimiento", { ascending: true })
    .limit(120);

  let qPagos = supabase
    .from("pagos_cobranzas")
    .select(
      "id, cliente_id, comprobante_id, fecha_pago, metodo_pago, moneda, monto_original, tc_aplicado, monto_usd_equivalente, numero_operacion, numero_letra, fecha_vencimiento_letra, estado_letra, observacion, registrado_por"
    )
    .eq("anulado", false)
    .order("fecha_pago", { ascending: false })
    .limit(80);

  if (clienteId) {
    qComps = qComps.eq("cliente_id", clienteId);
    qPagos = qPagos.eq("cliente_id", clienteId);
  }

  const [compsRes, pagosRes] = await Promise.all([qComps, qPagos]);
  if (compsRes.error) return fallo(mapearErrorPostgres(compsRes.error));
  if (pagosRes.error) return fallo(mapearErrorPostgres(pagosRes.error));

  const cliIds = Array.from(
    new Set([
      ...(compsRes.data ?? []).map((c) => c.cliente_id as string),
      ...(pagosRes.data ?? []).map((p) => p.cliente_id as string),
    ])
  );
  const compIdsPagos = Array.from(
    new Set((pagosRes.data ?? []).map((p) => p.comprobante_id as string))
  );
  const regIds = Array.from(
    new Set((pagosRes.data ?? []).map((p) => p.registrado_por as string))
  );

  const [clisRes, compsInfoRes, usersRes] = await Promise.all([
    cliIds.length > 0
      ? supabase
          .from("clientes")
          .select("id, razon_social, numero_documento")
          .in("id", cliIds)
      : Promise.resolve({ data: [], error: null }),
    compIdsPagos.length > 0
      ? supabase
          .from("comprobantes")
          .select("id, numero_formateado")
          .in("id", compIdsPagos)
      : Promise.resolve({ data: [], error: null }),
    regIds.length > 0
      ? supabase
          .from("perfiles_usuario")
          .select("id, nombres_completos")
          .in("id", regIds)
      : Promise.resolve({ data: [], error: null }),
  ]);

  const mapCli = new Map(
    (clisRes.data ?? []).map((c) => [
      c.id as string,
      {
        razon_social: c.razon_social as string,
        numero_documento: c.numero_documento as string,
      },
    ])
  );
  const mapCompNum = new Map(
    (compsInfoRes.data ?? []).map((c) => [
      c.id as string,
      c.numero_formateado as string,
    ])
  );
  const mapUsers = new Map(
    (usersRes.data ?? []).map((u) => [
      u.id as string,
      u.nombres_completos as string,
    ])
  );

  const payload = asegurarSinClavesSensibles(sesion.rol, {
    comprobantesPendientes: (compsRes.data ?? []).map((c) => {
      const cli = mapCli.get(c.cliente_id as string);
      return {
        id: c.id as string,
        almacen_id: c.almacen_id as string,
        cliente_id: c.cliente_id as string,
        cliente_razon_social: cli?.razon_social ?? "-",
        cliente_documento: cli?.numero_documento ?? "-",
        tipo: c.tipo as string,
        numero_formateado: c.numero_formateado as string,
        fecha_emision: c.fecha_emision as string,
        fecha_vencimiento: c.fecha_vencimiento as string,
        moneda: (c.moneda as "USD" | "PEN") ?? "USD",
        tc_tienda: Number(c.tc_tienda ?? 3.52),
        total_usd: Number(c.total_usd ?? 0),
        total_pen: Number(c.total_pen ?? 0),
        saldo_pendiente_usd: Number(c.saldo_pendiente_usd ?? 0),
      };
    }),
    pagosRecientes: (pagosRes.data ?? []).map((p) => {
      const cli = mapCli.get(p.cliente_id as string);
      return {
        id: p.id as string,
        cliente_id: p.cliente_id as string,
        cliente_razon_social: cli?.razon_social ?? "-",
        comprobante_id: p.comprobante_id as string,
        comprobante_numero: mapCompNum.get(p.comprobante_id as string) ?? "-",
        fecha_pago: p.fecha_pago as string,
        metodo_pago: p.metodo_pago as string,
        moneda: (p.moneda as "USD" | "PEN") ?? "USD",
        monto_original: Number(p.monto_original ?? 0),
        tc_aplicado: Number(p.tc_aplicado ?? 1),
        monto_usd_equivalente: Number(p.monto_usd_equivalente ?? 0),
        numero_operacion: (p.numero_operacion as string | null) ?? null,
        numero_letra: (p.numero_letra as string | null) ?? null,
        fecha_vencimiento_letra:
          (p.fecha_vencimiento_letra as string | null) ?? null,
        estado_letra: (p.estado_letra as string | null) ?? null,
        observacion: (p.observacion as string | null) ?? null,
        registrado_por_nombre:
          mapUsers.get(p.registrado_por as string) ?? null,
      };
    }),
  });

  return exito(payload);
}

export async function registrarPagoCobranzaAction(
  input: RegistrarPagoCobranzaInput
): Promise<Resultado<Record<string, unknown>>> {
  const validacion = RegistrarPagoCobranzaSchema.safeParse(input);
  if (!validacion.success) {
    return fallo({
      codigo: "VALIDACION_FALLIDA",
      mensajeUsuario:
        validacion.error.issues[0]?.message ?? "Datos de pago invalidos.",
      reintentable: false,
    });
  }

  const sesionRes = await requerirSesion(["ADMIN", "CAJA_CREDITOS"]);
  if (!sesionRes.ok) return sesionRes;

  const d = validacion.data;
  const supabase = await crearClienteSupabaseServer();
  const { data, error } = await supabase.rpc("rpc_registrar_pago_cobranza", {
    p_comprobante_id: d.comprobanteId,
    p_metodo_pago: d.metodoPago,
    p_moneda: d.moneda,
    p_monto: d.monto,
    p_numero_operacion: d.numeroOperacion ?? null,
    p_numero_letra: d.numeroLetra ?? null,
    p_fecha_vencimiento_letra: d.fechaVencimientoLetra ?? null,
    p_estado_letra: d.estadoLetra ?? null,
    p_observacion: d.observacion ?? null,
  });

  if (error) return fallo(mapearErrorPostgres(error));

  await invalidarMaestrosPedidoCache();
  return exito((data ?? {}) as Record<string, unknown>);
}

export async function actualizarEstadoLetraAction(
  input: ActualizarEstadoLetraInput
): Promise<Resultado<{ pago_id: string; estado_letra: string }>> {
  const validacion = ActualizarEstadoLetraSchema.safeParse(input);
  if (!validacion.success) {
    return fallo({
      codigo: "VALIDACION_FALLIDA",
      mensajeUsuario:
        validacion.error.issues[0]?.message ??
        "Datos de actualizacion de letra invalidos.",
      reintentable: false,
    });
  }

  const sesionRes = await requerirSesion(["ADMIN", "CAJA_CREDITOS"]);
  if (!sesionRes.ok) return sesionRes;

  const d = validacion.data;
  const supabase = await crearClienteSupabaseServer();
  const { data, error } = await supabase.rpc("rpc_actualizar_estado_letra", {
    p_pago_id: d.pagoId,
    p_estado_letra: d.estadoLetra,
    p_observacion: d.observacion ?? null,
  });

  if (error) return fallo(mapearErrorPostgres(error));

  const row = (data ?? {}) as Record<string, unknown>;
  return exito({
    pago_id: String(row.pago_id ?? d.pagoId),
    estado_letra: String(row.estado_letra ?? d.estadoLetra),
  });
}

export async function revertirPagoCobranzaAction(input: {
  pagoId: string;
  motivo: string;
}): Promise<
  Resultado<{
    pagoId: string;
    saldoPendienteUsd: number;
    deudaActualUsd: number;
  }>
> {
  const validId = UuidSchema.safeParse(input.pagoId);
  const motivo = input.motivo.trim();
  if (!validId.success || motivo.length < 3) {
    return fallo({
      codigo: "VALIDACION_FALLIDA",
      mensajeUsuario: "Indica un pago valido y un motivo de al menos 3 caracteres.",
      reintentable: false,
    });
  }

  const sesionRes = await requerirSesion(["ADMIN", "CAJA_CREDITOS"]);
  if (!sesionRes.ok) return sesionRes;

  const supabase = await crearClienteSupabaseServer();
  const { data, error } = await supabase.rpc("rpc_revertir_pago_cobranza", {
    p_pago_id: validId.data,
    p_motivo: motivo,
  });

  if (error) return fallo(mapearErrorPostgres(error));

  await invalidarMaestrosPedidoCache();
  const row = (data ?? {}) as Record<string, unknown>;
  return exito({
    pagoId: String(row.pago_id ?? validId.data),
    saldoPendienteUsd: Number(row.saldo_pendiente_usd ?? 0),
    deudaActualUsd: Number(row.deuda_actual_usd ?? 0),
  });
}
