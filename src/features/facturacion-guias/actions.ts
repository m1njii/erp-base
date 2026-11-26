"use server";

import { z } from "zod";
import { crearClienteSupabaseServer } from "@/server/db/supabase-server";
import { requerirSesion } from "@/server/security/sesion-actual";
import {
  asegurarSinClavesSensibles,
  ComprobanteDTOSchema,
  GuiaRemisionDTOSchema,
  type ComprobanteDTO,
  type GuiaRemisionDTO,
} from "@/server/security/redact";
import { UuidSchema } from "@/lib/validaciones/comunes";
import {
  AnularComprobanteSchema,
  FacturarPedidoSchema,
  type AnularComprobanteInput,
  type FacturarPedidoInput,
} from "@/lib/validaciones/pedidos";
import {
  exito,
  fallo,
  mapearErrorPostgres,
  type Resultado,
} from "@/lib/resultado";

export async function facturarPedidoAction(
  input: FacturarPedidoInput
): Promise<
  Resultado<{
    comprobante: ComprobanteDTO;
    guia: GuiaRemisionDTO | null;
    idempotente: boolean;
  }>
> {
  const validacion = FacturarPedidoSchema.safeParse(input);
  if (!validacion.success) {
    return fallo({
      codigo: "VALIDACION_FALLIDA",
      mensajeUsuario:
        validacion.error.issues[0]?.message ??
        "Parametros de facturacion invalidos.",
      reintentable: false,
    });
  }

  const sesionRes = await requerirSesion(["ADMIN", "CAJA_CREDITOS"]);
  if (!sesionRes.ok) return sesionRes;

  const sesion = sesionRes.datos;
  const d = validacion.data;
  const supabase = await crearClienteSupabaseServer();

  const pDatosTransporte = d.transporte
    ? {
        modalidad_transporte: d.transporte.modalidadTransporte,
        fecha_inicio_traslado: d.transporte.fechaInicioTraslado ?? null,
        numero_bultos: d.transporte.numeroBultos,
        chofer_vehiculo_id: d.transporte.choferVehiculoId ?? null,
      }
    : null;

  const { data: rpcData, error: errRpc } = await supabase.rpc(
    "rpc_facturar_pedido",
    {
      p_pedido_id: d.pedidoId,
      p_tipo_comprobante: d.tipoComprobante,
      p_serie_comprobante_id: d.serieId,
      p_emitir_guia: d.emitirGuia,
      p_serie_guia_id: d.serieGuiaId ?? null,
      p_datos_transporte: pDatosTransporte,
      p_idempotency_key: d.idempotencyKey ?? null,
    }
  );

  if (errRpc) {
    return fallo(mapearErrorPostgres(errRpc));
  }

  const resObj = rpcData as {
    comprobante_id?: string;
    guia_id?: string | null;
    idempotente?: boolean;
  } | null;

  if (!resObj?.comprobante_id) {
    return fallo({
      codigo: "ERROR_INTERNO",
      mensajeUsuario: "No se pudo obtener el comprobante emitido.",
      reintentable: false,
    });
  }

  const [compRes, guiaRes] = await Promise.all([
    supabase
      .from("comprobantes")
      .select("*")
      .eq("id", resObj.comprobante_id)
      .single(),
    resObj.guia_id
      ? supabase
          .from("guias_remision")
          .select("*")
          .eq("id", resObj.guia_id)
          .maybeSingle()
      : Promise.resolve({ data: null, error: null }),
  ]);

  if (compRes.error || !compRes.data) {
    return fallo(mapearErrorPostgres(compRes.error));
  }

  const payload = asegurarSinClavesSensibles(sesion.rol, {
    comprobante: ComprobanteDTOSchema.parse(compRes.data),
    guia: guiaRes.data ? GuiaRemisionDTOSchema.parse(guiaRes.data) : null,
    idempotente: Boolean(resObj.idempotente),
  });

  return exito(payload);
}

export async function anularComprobanteAction(
  input: AnularComprobanteInput
): Promise<
  Resultado<{
    comprobanteAnulado: ComprobanteDTO;
    notaCredito: ComprobanteDTO | null;
    modo: string;
  }>
> {
  const validacion = AnularComprobanteSchema.safeParse(input);
  if (!validacion.success) {
    return fallo({
      codigo: "VALIDACION_FALLIDA",
      mensajeUsuario:
        validacion.error.issues[0]?.message ??
        "Datos de anulacion o nota de credito invalidos.",
      reintentable: false,
    });
  }

  const sesionRes = await requerirSesion(["ADMIN", "CAJA_CREDITOS"]);
  if (!sesionRes.ok) return sesionRes;

  const sesion = sesionRes.datos;
  const d = validacion.data;
  const supabase = await crearClienteSupabaseServer();

  const { data: rpcData, error: errRpc } = await supabase.rpc(
    "rpc_anular_comprobante_o_emitir_nc",
    {
      p_comprobante_id: d.comprobanteId,
      p_modo: d.modo,
      p_serie_nc_id: d.serieNcId ?? null,
      p_motivo: d.motivo,
    }
  );

  if (errRpc) {
    return fallo(mapearErrorPostgres(errRpc));
  }

  const resObj = rpcData as {
    comprobante_anulado_id?: string;
    nota_credito_id?: string | null;
    modo?: string;
  } | null;

  const compId = resObj?.comprobante_anulado_id ?? d.comprobanteId;

  const [compRes, ncRes] = await Promise.all([
    supabase.from("comprobantes").select("*").eq("id", compId).single(),
    resObj?.nota_credito_id
      ? supabase
          .from("comprobantes")
          .select("*")
          .eq("id", resObj.nota_credito_id)
          .maybeSingle()
      : Promise.resolve({ data: null, error: null }),
  ]);

  if (compRes.error || !compRes.data) {
    return fallo(mapearErrorPostgres(compRes.error));
  }

  const payload = asegurarSinClavesSensibles(sesion.rol, {
    comprobanteAnulado: ComprobanteDTOSchema.parse(compRes.data),
    notaCredito: ncRes.data ? ComprobanteDTOSchema.parse(ncRes.data) : null,
    modo: resObj?.modo ?? d.modo,
  });

  return exito(payload);
}

const FiltroComprobantesGuiasSchema = z.object({
  almacenId: UuidSchema.nullable().optional(),
  tipo: z
    .enum(["FACTURA", "BOLETA", "NOTA_CREDITO", "NOTA_DEBITO"])
    .optional(),
  estadoTributario: z
    .enum(["PENDIENTE", "ACEPTADO", "OBSERVADO", "RECHAZADO", "ANULADO"])
    .optional(),
  estadoDespacho: z
    .enum(["PENDIENTE", "EN_RUTA", "ENTREGADO", "ANULADO"])
    .optional(),
  q: z.string().trim().max(100).optional(),
  fechaDesde: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .optional(),
  fechaHasta: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .optional(),
  soloPendientesCobro: z.boolean().default(false),
  limit: z.coerce.number().int().min(1).max(150).default(50),
});

export type FiltroComprobantesGuiasInput = z.infer<
  typeof FiltroComprobantesGuiasSchema
>;

export interface ComprobanteListadoDTO {
  comprobante: ComprobanteDTO;
  cliente: {
    id: string;
    tipo_documento: string;
    numero_documento: string;
    razon_social: string;
  } | null;
  almacen: {
    id: string;
    codigo_tienda: string;
    nombre: string;
  } | null;
}

export interface GuiaListadoDTO {
  guia: GuiaRemisionDTO;
  almacenOrigen: {
    id: string;
    codigo_tienda: string;
    nombre: string;
  } | null;
  agenciaNombre: string | null;
  choferNombre: string | null;
  placaTracto: string | null;
}

export async function listarComprobantesYGuiasAction(
  filtros?: Partial<FiltroComprobantesGuiasInput>
): Promise<
  Resultado<{
    comprobantes: ComprobanteListadoDTO[];
    guias: GuiaListadoDTO[];
  }>
> {
  const validacion = FiltroComprobantesGuiasSchema.safeParse(filtros ?? {});
  if (!validacion.success) {
    return fallo({
      codigo: "VALIDACION_FALLIDA",
      mensajeUsuario: "Filtros de comprobantes y guias invalidos.",
      reintentable: false,
    });
  }

  const sesionRes = await requerirSesion([
    "ADMIN",
    "VENDEDOR",
    "ALMACENERO",
    "CAJA_CREDITOS",
  ]);
  if (!sesionRes.ok) return sesionRes;

  const sesion = sesionRes.datos;
  const f = validacion.data;
  const supabase = await crearClienteSupabaseServer();
  const almacenId =
    f.almacenId !== undefined ? f.almacenId : sesion.almacenActivoId;

  let qComp = supabase
    .from("comprobantes")
    .select("*")
    .order("fecha_emision", { ascending: false })
    .limit(f.limit);

  let qGuia = supabase
    .from("guias_remision")
    .select("*")
    .order("fecha_emision", { ascending: false })
    .limit(f.limit);

  if (almacenId) {
    qComp = qComp.eq("almacen_id", almacenId);
    qGuia = qGuia.eq("almacen_origen_id", almacenId);
  }
  if (f.tipo) qComp = qComp.eq("tipo", f.tipo);
  if (f.estadoTributario) {
    qComp = qComp.eq("estado_tributario", f.estadoTributario);
    qGuia = qGuia.eq("estado_tributario", f.estadoTributario);
  }
  if (f.estadoDespacho) qGuia = qGuia.eq("estado_despacho", f.estadoDespacho);
  if (f.soloPendientesCobro) qComp = qComp.gt("saldo_pendiente_usd", 0);
  if (f.fechaDesde) {
    qComp = qComp.gte("fecha_emision", `${f.fechaDesde}T00:00:00-05:00`);
    qGuia = qGuia.gte("fecha_emision", `${f.fechaDesde}T00:00:00-05:00`);
  }
  if (f.fechaHasta) {
    qComp = qComp.lte("fecha_emision", `${f.fechaHasta}T23:59:59-05:00`);
    qGuia = qGuia.lte("fecha_emision", `${f.fechaHasta}T23:59:59-05:00`);
  }
  if (f.q && f.q.trim().length > 0) {
    const qClean = f.q.replace(/[%(),]/g, " ").trim();
    qComp = qComp.or(
      `numero_formateado.ilike.%${qClean}%,serie.ilike.%${qClean}%`
    );
    qGuia = qGuia.or(
      `serie.ilike.%${qClean}%,punto_llegada_direccion.ilike.%${qClean}%,receptor_nombre.ilike.%${qClean}%`
    );
  }

  const [compRes, guiaRes] = await Promise.all([qComp, qGuia]);
  if (compRes.error) return fallo(mapearErrorPostgres(compRes.error));
  if (guiaRes.error) return fallo(mapearErrorPostgres(guiaRes.error));

  const compList = (compRes.data ?? []).map((c) =>
    ComprobanteDTOSchema.parse(c)
  );
  const guiaList = (guiaRes.data ?? []).map((g) =>
    GuiaRemisionDTOSchema.parse(g)
  );

  const clienteIds = Array.from(new Set(compList.map((c) => c.cliente_id)));
  const almacenIds = Array.from(
    new Set([
      ...compList.map((c) => c.almacen_id),
      ...guiaList.map((g) => g.almacen_origen_id),
    ])
  );
  const agenciaIds = Array.from(
    new Set(
      guiaList
        .map((g) => g.agencia_transporte_id)
        .filter((id): id is string => Boolean(id))
    )
  );
  const choferIds = Array.from(
    new Set(
      guiaList
        .map((g) => g.chofer_vehiculo_id)
        .filter((id): id is string => Boolean(id))
    )
  );

  const [cliRes, almRes, agRes, chofRes] = await Promise.all([
    clienteIds.length > 0
      ? supabase
          .from("clientes")
          .select("id, tipo_documento, numero_documento, razon_social")
          .in("id", clienteIds)
      : Promise.resolve({ data: [], error: null }),
    almacenIds.length > 0
      ? supabase
          .from("locales_almacenes")
          .select("id, codigo_tienda, nombre")
          .in("id", almacenIds)
      : Promise.resolve({ data: [], error: null }),
    agenciaIds.length > 0
      ? supabase
          .from("agencias_transporte")
          .select("id, razon_social")
          .in("id", agenciaIds)
      : Promise.resolve({ data: [], error: null }),
    choferIds.length > 0
      ? supabase
          .from("choferes_vehiculos")
          .select("id, nombres_conductor, placa_tracto")
          .in("id", choferIds)
      : Promise.resolve({ data: [], error: null }),
  ]);

  const mapClientes = new Map(
    (cliRes.data ?? []).map((c) => [
      c.id as string,
      {
        id: c.id as string,
        tipo_documento: c.tipo_documento as string,
        numero_documento: c.numero_documento as string,
        razon_social: c.razon_social as string,
      },
    ])
  );
  const mapAlmacenes = new Map(
    (almRes.data ?? []).map((a) => [
      a.id as string,
      {
        id: a.id as string,
        codigo_tienda: a.codigo_tienda as string,
        nombre: a.nombre as string,
      },
    ])
  );
  const mapAgencias = new Map(
    (agRes.data ?? []).map((a) => [a.id as string, a.razon_social as string])
  );
  const mapChoferes = new Map(
    (chofRes.data ?? []).map((ch) => [
      ch.id as string,
      {
        nombres_conductor: ch.nombres_conductor as string,
        placa_tracto: ch.placa_tracto as string,
      },
    ])
  );

  const payload = asegurarSinClavesSensibles(sesion.rol, {
    comprobantes: compList.map((comprobante) => ({
      comprobante,
      cliente: mapClientes.get(comprobante.cliente_id) ?? null,
      almacen: mapAlmacenes.get(comprobante.almacen_id) ?? null,
    })),
    guias: guiaList.map((guia) => {
      const ch = guia.chofer_vehiculo_id
        ? mapChoferes.get(guia.chofer_vehiculo_id)
        : undefined;
      return {
        guia,
        almacenOrigen: mapAlmacenes.get(guia.almacen_origen_id) ?? null,
        agenciaNombre: guia.agencia_transporte_id
          ? mapAgencias.get(guia.agencia_transporte_id) ?? null
          : null,
        choferNombre: ch?.nombres_conductor ?? null,
        placaTracto: ch?.placa_tracto ?? null,
      };
    }),
  });

  return exito(payload);
}
