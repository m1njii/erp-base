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
  FiltroTcHistoricoSchema,
  type AperturaCajaTcInput,
  type FiltroTcHistoricoInput,
} from "@/lib/validaciones/caja-tc";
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
