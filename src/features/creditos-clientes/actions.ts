"use server";

import { z } from "zod";
import { crearClienteSupabaseServer } from "@/server/db/supabase-server";
import { obtenerClienteSupabaseAdmin } from "@/server/db/supabase-admin";
import { requerirSesion } from "@/server/security/sesion-actual";
import { asegurarSinClavesSensibles } from "@/server/security/redact";
import {
  guardarMaestrosPedidoCache,
  invalidarMaestrosPedidoCache,
  obtenerMaestrosPedidoCache,
} from "@/server/cache/maestros-pedido-cache";
import { UuidSchema } from "@/lib/validaciones/comunes";
import {
  ActualizarCreditoClienteSchema,
  CrearAgenciaRapidaSchema,
  CrearClienteRapidoSchema,
  GuardarReceptorRapidoSchema,
  RegistrarBitacoraSchema,
  type ActualizarCreditoClienteInput,
  type CrearAgenciaRapidaInput,
  type CrearClienteRapidoInput,
  type GuardarReceptorRapidoInput,
  type RegistrarBitacoraInput,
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

  invalidarMaestrosPedidoCache();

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

  invalidarMaestrosPedidoCache();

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
  const estaticosCache = obtenerMaestrosPedidoCache(sesion.rol);

  const [
    estaticosRes,
    seriesRes,
    zonasRes,
  ] = await Promise.all([
    estaticosCache
      ? Promise.resolve(estaticosCache)
      : Promise.all([
          sesion.rol === "ALMACENERO"
            ? Promise.resolve({ data: [], error: null })
            : supabase
                .from("listas_precios")
                .select("id, codigo, nombre, orden_visual")
                .eq("activo", true)
                .order("orden_visual", { ascending: true }),
          supabase
            .from("agencias_transporte")
            .select("id, ruc, razon_social, direccion_agencia, ubigeo")
            .eq("activo", true)
            .order("razon_social", { ascending: true }),
          supabase
            .from("choferes_vehiculos")
            .select(
              "id, dni_conductor, nombres_conductor, licencia_conducir, placa_tracto, marca_vehiculo"
            )
            .eq("activo", true)
            .order("nombres_conductor", { ascending: true }),
          supabase
            .from("perfiles_usuario")
            .select("id, codigo_empleado, username, nombres_completos, rol")
            .in("rol", ["ADMIN", "VENDEDOR"])
            .eq("activo", true)
            .order("nombres_completos", { ascending: true }),
        ]).then(([listasRes, agenciasRes, choferesRes, vendedoresRes]) => {
          const pack = {
            listasPrecios: (listasRes.data ?? []).map((l) => ({
              id: l.id as string,
              codigo: l.codigo as string,
              nombre: l.nombre as string,
              orden_visual: Number(l.orden_visual ?? 1),
            })),
            agenciasTransporte: (agenciasRes.data ?? []).map((a) => ({
              id: a.id as string,
              ruc: a.ruc as string,
              razon_social: a.razon_social as string,
              direccion_agencia: a.direccion_agencia as string,
              ubigeo: (a.ubigeo as string | null) ?? null,
            })),
            choferesVehiculos: (choferesRes.data ?? []).map((c) => ({
              id: c.id as string,
              dni_conductor: c.dni_conductor as string,
              nombres_conductor: c.nombres_conductor as string,
              licencia_conducir: c.licencia_conducir as string,
              placa_tracto: c.placa_tracto as string,
              marca_vehiculo: (c.marca_vehiculo as string | null) ?? null,
            })),
            vendedores: (vendedoresRes.data ?? []).map((v) => ({
              id: v.id as string,
              codigo_empleado: (v.codigo_empleado as string | null) ?? null,
              username: v.username as string,
              nombres_completos: v.nombres_completos as string,
              rol: v.rol as string,
            })),
          };
          guardarMaestrosPedidoCache(sesion.rol, pack);
          return pack;
        }),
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

  invalidarMaestrosPedidoCache();

  return exito({
    id: data.id as string,
    creadoEn: data.creado_en as string,
  });
}
