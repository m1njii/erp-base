"use server";

import { cache } from "react";
import { crearClienteSupabaseServer } from "@/server/db/supabase-server";
import { requerirSesion } from "@/server/security/sesion-actual";
import {
  AperturaCajaDTOSchema,
  ContextoOperativoDTOSchema,
  TcHistoricoDTOSchema,
  type AperturaCajaDTO,
  type ContextoOperativoDTO,
  type TcHistoricoDTO,
} from "@/server/security/redact";
import {
  AperturaCajaTcSchema,
  CerrarCajaSchema,
  FiltroTcHistoricoSchema,
  type AperturaCajaTcInput,
  type CerrarCajaInput,
  type FiltroTcHistoricoInput,
} from "@/lib/validaciones/caja-tc";
import { UuidSchema } from "@/lib/validaciones/comunes";
import {
  exito,
  fallo,
  mapearErrorPostgres,
  type Resultado,
} from "@/lib/resultado";
import {
  invalidarContextoOperativoPorAlmacen,
  invalidarContextoOperativoPorUsuario,
  obtenerDatosOperativosCompartidosCached,
} from "@/server/cache/contexto-operativo-cache";

function obtenerFechaHoyLima(): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Lima",
  }).format(new Date());
}

const obtenerContextoOperativoMemo = cache(
  async (): Promise<Resultado<ContextoOperativoDTO>> => {
    const sesionRes = await requerirSesion([
      "ADMIN",
      "VENDEDOR",
      "ALMACENERO",
      "CAJA_CREDITOS",
    ]);
    if (!sesionRes.ok) return sesionRes;

    const sesion = sesionRes.datos;
    const hoyLima = obtenerFechaHoyLima();
    const compartidos = await obtenerDatosOperativosCompartidosCached(hoyLima);

    if (!compartidos) {
      return fallo({
        codigo: "ERROR_INTERNO",
        mensajeUsuario: "No se pudo cargar la configuracion de empresa activa.",
        reintentable: true,
      });
    }

    const almacenesAutorizados =
      sesion.rol === "ADMIN"
        ? compartidos.todosAlmacenes
        : compartidos.todosAlmacenes.filter((a) =>
            sesion.perfil.almacenes_autorizados.includes(a.id)
          );

    const almacenActivo =
      almacenesAutorizados.find((a) => a.id === sesion.almacenActivoId) ??
      almacenesAutorizados[0] ??
      null;

    const tcVigente = almacenActivo
      ? compartidos.tcPorAlmacen[almacenActivo.id] ??
        compartidos.tcPorAlmacen.DEFAULT ??
        null
      : compartidos.tcPorAlmacen.DEFAULT ?? null;

    const aperturaCajaHoy = almacenActivo
      ? compartidos.cajaPorAlmacen[almacenActivo.id] ?? null
      : null;

    const pedidosPortalPendientesCount = almacenesAutorizados.reduce(
      (acc, alm) => acc + (compartidos.portalPendientesPorAlmacen[alm.id] ?? 0),
      0
    );

    const dto = ContextoOperativoDTOSchema.parse({
      perfil: sesion.perfil,
      empresa: compartidos.empresa,
      almacenActivo,
      almacenesAutorizados,
      tcVigente,
      aperturaCajaHoy,
      cumpleanosHoy: compartidos.cumpleanosHoy,
      pedidosPortalPendientesCount,
      configuracionOperativa: compartidos.configuracionOperativa,
    });

    return exito(dto);
  }
);

export async function obtenerContextoOperativo(): Promise<
  Resultado<ContextoOperativoDTO>
> {
  return obtenerContextoOperativoMemo();
}

export async function guardarAperturaCajaTcAction(
  input: AperturaCajaTcInput
): Promise<Resultado<AperturaCajaDTO>> {
  const validacion = AperturaCajaTcSchema.safeParse(input);
  if (!validacion.success) {
    return fallo({
      codigo: "VALIDACION_FALLIDA",
      mensajeUsuario:
        validacion.error.issues[0]?.message ??
        "Datos de apertura de caja y tipo de cambio invalidos.",
      reintentable: false,
    });
  }

  const sesionRes = await requerirSesion(["ADMIN", "CAJA_CREDITOS"]);
  if (!sesionRes.ok) return sesionRes;

  const d = validacion.data;
  if (
    sesionRes.datos.rol !== "ADMIN" &&
    !sesionRes.datos.perfil.almacenes_autorizados.includes(d.almacenId)
  ) {
    return fallo({
      codigo: "NO_AUTORIZADO",
      mensajeUsuario: "No tienes acceso autorizado a la sede seleccionada.",
      reintentable: false,
    });
  }

  const supabase = await crearClienteSupabaseServer();

  const { data, error } = await supabase.rpc("rpc_aperturar_caja_y_tc", {
    p_empresa_id: d.empresaId,
    p_almacen_id: d.almacenId,
    p_fecha: d.fecha,
    p_monto_apertura_pen: d.montoAperturaPen,
    p_tc_sunat_compra: d.tcSunatCompra,
    p_tc_sunat_venta: d.tcSunatVenta,
    p_tc_tienda_venta: d.tcTiendaVenta,
    p_motivo: d.motivo,
    p_pin_supervisor: d.pinSupervisor ?? null,
  });

  if (error) {
    return fallo(mapearErrorPostgres(error));
  }

  await Promise.all([
    invalidarContextoOperativoPorAlmacen(d.almacenId),
    invalidarContextoOperativoPorUsuario(sesionRes.datos.usuarioId),
  ]);

  return exito(
    AperturaCajaDTOSchema.parse({
      ...(data as Record<string, unknown>),
      estado: "ABIERTA",
    })
  );
}

export async function listarHistoricoTc(
  input?: Partial<FiltroTcHistoricoInput>
): Promise<
  Resultado<{
    registros: TcHistoricoDTO[];
    total: number;
    page: number;
    pageSize: number;
  }>
> {
  const validacion = FiltroTcHistoricoSchema.safeParse(input ?? {});
  if (!validacion.success) {
    return fallo({
      codigo: "VALIDACION_FALLIDA",
      mensajeUsuario: "Parametros de consulta historica invalidos.",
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

  const { empresaId, page, pageSize, fechaDesde, fechaHasta, busqueda } =
    validacion.data;
  const supabase = await crearClienteSupabaseServer();

  const desdeIdx = (page - 1) * pageSize;
  const hastaIdx = desdeIdx + pageSize - 1;

  let query = supabase
    .from("tipos_cambio_diario")
    .select(
      "id, fecha, tc_sunat_compra, tc_sunat_venta, tc_tienda_venta, motivo_cambio, vigente, almacen_id, creado_en, locales_almacenes(nombre), perfiles_usuario!autorizado_por(nombres_completos)",
      { count: "exact" }
    )
    .order("fecha", { ascending: false })
    .order("creado_en", { ascending: false })
    .range(desdeIdx, hastaIdx);

  if (empresaId) {
    query = query.eq("empresa_id", empresaId);
  }
  if (fechaDesde) {
    query = query.gte("fecha", fechaDesde);
  }
  if (fechaHasta) {
    query = query.lte("fecha", fechaHasta);
  }
  if (busqueda && /^\d{4}-\d{2}-\d{2}$/.test(busqueda)) {
    query = query.eq("fecha", busqueda);
  }

  const { data, error, count } = await query;

  if (error) {
    return fallo(mapearErrorPostgres(error));
  }

  const registros = (data ?? []).map((row) => {
    const almacenRel = row.locales_almacenes as
      | { nombre?: string }
      | { nombre?: string }[]
      | null;
    const autorizadorRel = row.perfiles_usuario as
      | { nombres_completos?: string }
      | { nombres_completos?: string }[]
      | null;

    const almacenNombre = Array.isArray(almacenRel)
      ? almacenRel[0]?.nombre ?? null
      : almacenRel?.nombre ?? null;
    const autorizadorNombre = Array.isArray(autorizadorRel)
      ? autorizadorRel[0]?.nombres_completos ?? null
      : autorizadorRel?.nombres_completos ?? null;

    return TcHistoricoDTOSchema.parse({
      id: row.id,
      fecha: row.fecha,
      tc_sunat_compra: row.tc_sunat_compra,
      tc_sunat_venta: row.tc_sunat_venta,
      tc_tienda_venta: row.tc_tienda_venta,
      motivo_cambio: row.motivo_cambio,
      vigente: row.vigente,
      almacen_id: row.almacen_id,
      almacen_nombre: almacenNombre ?? "GLOBAL EMPRESA",
      autorizado_por_nombre: autorizadorNombre,
      creado_en: row.creado_en,
    });
  });

  return exito({
    registros,
    total: count ?? registros.length,
    page,
    pageSize,
  });
}

export interface ResumenCierreCajaDTO {
  almacenId: string;
  fecha: string;
  aperturaId: string | null;
  cajaEstado: "SIN_APERTURA" | "ABIERTA" | "CERRADA";
  cerradaEn: string | null;
  aperturaPen: number;
  aperturaUsd: number;
  contadoEfectivoPen: number;
  contadoEfectivoUsd: number;
  transferenciaYapePlinPen: number;
  transferenciaYapePlinUsd: number;
  tarjetaPen: number;
  tarjetaUsd: number;
  creditoPen: number;
  creditoUsd: number;
  letrasCobradasPen: number;
  letrasCobradasUsd: number;
  adelantosPedidosUsd: number;
  esperadoEfectivoPen: number;
  esperadoEfectivoUsd: number;
  efectivoFisicoPenGuardado: number | null;
  efectivoFisicoUsdGuardado: number | null;
  diferenciaPenGuardada: number | null;
  diferenciaUsdGuardada: number | null;
  cantidadComprobantes: number;
  cantidadPagos: number;
  observaciones: string | null;
  aperturasAbiertasAnteriores: Array<{ id: string; fecha: string }>;
}

export async function obtenerResumenCierreCajaAction(
  almacenId: string,
  fecha?: string
): Promise<Resultado<ResumenCierreCajaDTO>> {
  const validAlm = UuidSchema.safeParse(almacenId);
  if (!validAlm.success) {
    return fallo({
      codigo: "VALIDACION_FALLIDA",
      mensajeUsuario: "Almacen invalido para arqueo de caja.",
      reintentable: false,
    });
  }

  const sesionRes = await requerirSesion(["ADMIN", "CAJA_CREDITOS"]);
  if (!sesionRes.ok) return sesionRes;

  if (
    sesionRes.datos.rol !== "ADMIN" &&
    !sesionRes.datos.perfil.almacenes_autorizados.includes(validAlm.data)
  ) {
    return fallo({
      codigo: "NO_AUTORIZADO",
      mensajeUsuario: "No tienes acceso autorizado a la sede seleccionada.",
      reintentable: false,
    });
  }

  const fechaObj =
    fecha && /^\d{4}-\d{2}-\d{2}$/.test(fecha) ? fecha : obtenerFechaHoyLima();
  const supabase = await crearClienteSupabaseServer();

  const [aperturaRes, compsRes, pagosRes, pedidosAdelantoRes, abiertasAntRes] = await Promise.all([
    supabase
      .from("aperturas_caja")
      .select(
        "id, estado, cerrada_en, monto_apertura_pen, monto_apertura_usd, efectivo_fisico_pen, efectivo_fisico_usd, esperado_efectivo_pen, esperado_efectivo_usd, diferencia_pen, diferencia_usd, observaciones"
      )
      .eq("almacen_id", validAlm.data)
      .eq("fecha", fechaObj)
      .order("abierta_en", { ascending: false })
      .limit(1)
      .maybeSingle(),
    supabase
      .from("comprobantes")
      .select("moneda, condicion_venta, metodo_pago, total_pen, total_usd, fecha_emision, estado_tributario, tipo")
      .eq("almacen_id", validAlm.data)
      .in("tipo", ["FACTURA", "BOLETA"])
      .not("estado_tributario", "in", "(ANULADO,RECHAZADO)"),
    supabase
      .from("pagos_cobranzas")
      .select("metodo_pago, moneda, monto_original, fecha_pago")
      .eq("almacen_id", validAlm.data)
      .eq("anulado", false),
    supabase
      .from("pedidos")
      .select("adelanto_usd, fecha_emision, estado")
      .eq("almacen_id", validAlm.data)
      .gt("adelanto_usd", 0)
      .not("estado", "in", "(FACTURADO,ANULADO,RECHAZADO)"),
    supabase
      .from("aperturas_caja")
      .select("id, fecha")
      .eq("almacen_id", validAlm.data)
      .eq("estado", "ABIERTA")
      .lt("fecha", obtenerFechaHoyLima())
      .order("fecha", { ascending: false })
      .limit(5),
  ]);

  if (aperturaRes.error) return fallo(mapearErrorPostgres(aperturaRes.error));
  if (compsRes.error) return fallo(mapearErrorPostgres(compsRes.error));
  if (pagosRes.error) return fallo(mapearErrorPostgres(pagosRes.error));
  if (pedidosAdelantoRes.error) return fallo(mapearErrorPostgres(pedidosAdelantoRes.error));

  const fmtLima = (iso: string) =>
    new Intl.DateTimeFormat("en-CA", { timeZone: "America/Lima" }).format(
      new Date(iso)
    );

  const compsDia = (compsRes.data ?? []).filter(
    (c) => fmtLima(String(c.fecha_emision)) === fechaObj
  );
  const pagosDia = (pagosRes.data ?? []).filter(
    (p) => fmtLima(String(p.fecha_pago)) === fechaObj
  );

  let contadoEfectivoPen = 0;
  let contadoEfectivoUsd = 0;
  let transferenciaYapePlinPen = 0;
  let transferenciaYapePlinUsd = 0;
  let tarjetaPen = 0;
  let tarjetaUsd = 0;
  let creditoPen = 0;
  let creditoUsd = 0;
  let letrasCobradasPen = 0;
  let letrasCobradasUsd = 0;

  for (const c of compsDia) {
    const mon = String(c.moneda);
    const val = mon === "PEN" ? Number(c.total_pen ?? 0) : Number(c.total_usd ?? 0);
    if (c.condicion_venta === "CREDITO") {
      if (mon === "PEN") creditoPen += val;
      else creditoUsd += val;
    } else {
      const mp = String(c.metodo_pago ?? "EFECTIVO").toUpperCase();
      if (mp === "TARJETA") {
        if (mon === "PEN") tarjetaPen += val;
        else tarjetaUsd += val;
      } else if (
        mp === "TRANSFERENCIA" ||
        mp === "YAPE_PLIN" ||
        mp === "TRANSFERENCIA_YAPE_PLIN"
      ) {
        if (mon === "PEN") transferenciaYapePlinPen += val;
        else transferenciaYapePlinUsd += val;
      } else {
        if (mon === "PEN") contadoEfectivoPen += val;
        else contadoEfectivoUsd += val;
      }
    }
  }

  for (const p of pagosDia) {
    const mon = String(p.moneda);
    const val = Number(p.monto_original ?? 0);
    const mp = String(p.metodo_pago).toUpperCase();
    if (mp === "EFECTIVO") {
      if (mon === "PEN") contadoEfectivoPen += val;
      else contadoEfectivoUsd += val;
    } else if (mp === "TRANSFERENCIA" || mp === "YAPE_PLIN") {
      if (mon === "PEN") transferenciaYapePlinPen += val;
      else transferenciaYapePlinUsd += val;
    } else if (mp === "TARJETA") {
      if (mon === "PEN") tarjetaPen += val;
      else tarjetaUsd += val;
    } else if (mp === "LETRA") {
      if (mon === "PEN") letrasCobradasPen += val;
      else letrasCobradasUsd += val;
    }
  }

  const adelantosPedidosUsd = Number(
    (pedidosAdelantoRes.data ?? [])
      .filter((p) => fmtLima(String(p.fecha_emision)) === fechaObj)
      .reduce((acc, p) => acc + Number(p.adelanto_usd ?? 0), 0)
      .toFixed(2)
  );

  const ap = aperturaRes.data;
  const aperturaPen = Number(ap?.monto_apertura_pen ?? 0);
  const aperturaUsd = Number(ap?.monto_apertura_usd ?? 0);
  const esperadoEfectivoPen = Number(
    (aperturaPen + contadoEfectivoPen).toFixed(2)
  );
  const esperadoEfectivoUsd = Number(
    (aperturaUsd + contadoEfectivoUsd + adelantosPedidosUsd).toFixed(2)
  );

  return exito({
    almacenId: validAlm.data,
    fecha: fechaObj,
    aperturaId: (ap?.id as string | undefined) ?? null,
    cajaEstado:
      ap?.estado === "CERRADA"
        ? "CERRADA"
        : ap?.estado === "ABIERTA"
          ? "ABIERTA"
          : "SIN_APERTURA",
    cerradaEn: (ap?.cerrada_en as string | null) ?? null,
    aperturaPen,
    aperturaUsd,
    contadoEfectivoPen: Number(contadoEfectivoPen.toFixed(2)),
    contadoEfectivoUsd: Number(contadoEfectivoUsd.toFixed(2)),
    transferenciaYapePlinPen: Number(transferenciaYapePlinPen.toFixed(2)),
    transferenciaYapePlinUsd: Number(transferenciaYapePlinUsd.toFixed(2)),
    tarjetaPen: Number(tarjetaPen.toFixed(2)),
    tarjetaUsd: Number(tarjetaUsd.toFixed(2)),
    creditoPen: Number(creditoPen.toFixed(2)),
    creditoUsd: Number(creditoUsd.toFixed(2)),
    letrasCobradasPen: Number(letrasCobradasPen.toFixed(2)),
    letrasCobradasUsd: Number(letrasCobradasUsd.toFixed(2)),
    adelantosPedidosUsd,
    esperadoEfectivoPen,
    esperadoEfectivoUsd,
    efectivoFisicoPenGuardado:
      ap?.efectivo_fisico_pen !== null && ap?.efectivo_fisico_pen !== undefined
        ? Number(ap.efectivo_fisico_pen)
        : null,
    efectivoFisicoUsdGuardado:
      ap?.efectivo_fisico_usd !== null && ap?.efectivo_fisico_usd !== undefined
        ? Number(ap.efectivo_fisico_usd)
        : null,
    diferenciaPenGuardada:
      ap?.diferencia_pen !== null && ap?.diferencia_pen !== undefined
        ? Number(ap.diferencia_pen)
        : null,
    diferenciaUsdGuardada:
      ap?.diferencia_usd !== null && ap?.diferencia_usd !== undefined
        ? Number(ap.diferencia_usd)
        : null,
    cantidadComprobantes: compsDia.length,
    cantidadPagos: pagosDia.length,
    observaciones: (ap?.observaciones as string | null) ?? null,
    aperturasAbiertasAnteriores: (abiertasAntRes.data ?? []).map((a) => ({
      id: String(a.id),
      fecha: String(a.fecha),
    })),
  });
}

export async function cerrarCajaAction(
  input: CerrarCajaInput
): Promise<Resultado<Record<string, unknown>>> {
  const validacion = CerrarCajaSchema.safeParse(input);
  if (!validacion.success) {
    return fallo({
      codigo: "VALIDACION_FALLIDA",
      mensajeUsuario:
        validacion.error.issues[0]?.message ?? "Datos de cierre de caja invalidos.",
      reintentable: false,
    });
  }

  const sesionRes = await requerirSesion(["ADMIN", "CAJA_CREDITOS"]);
  if (!sesionRes.ok) return sesionRes;

  const d = validacion.data;
  if (
    sesionRes.datos.rol !== "ADMIN" &&
    !sesionRes.datos.perfil.almacenes_autorizados.includes(d.almacenId)
  ) {
    return fallo({
      codigo: "NO_AUTORIZADO",
      mensajeUsuario: "No tienes acceso autorizado a la sede seleccionada.",
      reintentable: false,
    });
  }

  const supabase = await crearClienteSupabaseServer();
  const { data, error } = await supabase.rpc("rpc_cerrar_caja", {
    p_almacen_id: d.almacenId,
    p_fecha: d.fecha,
    p_efectivo_fisico_pen: d.efectivoFisicoPen,
    p_efectivo_fisico_usd: d.efectivoFisicoUsd,
    p_observaciones: d.observaciones ?? null,
  });

  if (error) return fallo(mapearErrorPostgres(error));

  await Promise.all([
    invalidarContextoOperativoPorAlmacen(d.almacenId),
    invalidarContextoOperativoPorUsuario(sesionRes.datos.usuarioId),
  ]);

  return exito((data ?? {}) as Record<string, unknown>);
}
