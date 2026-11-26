"use server";

import { crearClienteSupabaseServer } from "@/server/db/supabase-server";
import { requerirSesion } from "@/server/security/sesion-actual";
import {
  AlmacenDTOSchema,
  AperturaCajaDTOSchema,
  ContextoOperativoDTOSchema,
  TcDTOSchema,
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
  guardarContextoOperativoCache,
  invalidarContextoOperativoPorAlmacen,
  invalidarContextoOperativoPorUsuario,
  obtenerContextoOperativoCache,
} from "@/server/cache/contexto-operativo-cache";

function obtenerFechaHoyLima(): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Lima",
  }).format(new Date());
}

export async function obtenerContextoOperativo(): Promise<
  Resultado<ContextoOperativoDTO>
> {
  const sesionRes = await requerirSesion([
    "ADMIN",
    "VENDEDOR",
    "ALMACENERO",
    "CAJA_CREDITOS",
  ]);
  if (!sesionRes.ok) return sesionRes;

  const sesion = sesionRes.datos;
  const cached = obtenerContextoOperativoCache(
    sesion.usuarioId,
    sesion.almacenActivoId
  );
  if (cached) {
    return exito(cached);
  }

  const supabase = await crearClienteSupabaseServer();
  const hoyLima = obtenerFechaHoyLima();
  const mesDiaHoy = hoyLima.slice(5); // MM-DD

  const [empresasRes, almacenesRes, personalRes] = await Promise.allSettled([
    supabase
      .from("empresas")
      .select("id, codigo, ruc, razon_social, nombre_comercial")
      .eq("activo", true)
      .order("codigo", { ascending: true })
      .limit(1)
      .single(),
    supabase
      .from("locales_almacenes")
      .select(
        "id, empresa_id, codigo_tienda, codigo_subalmacen, nombre, direccion, ubigeo"
      )
      .eq("activo", true)
      .order("codigo_tienda", { ascending: true }),
    supabase
      .from("perfiles_usuario")
      .select("id, nombres_completos, codigo_empleado, fecha_nacimiento")
      .neq("rol", "CLIENTE")
      .eq("activo", true),
  ]);

  if (empresasRes.status === "rejected" || empresasRes.value.error || !empresasRes.value.data) {
    return fallo({
      codigo: "ERROR_INTERNO",
      mensajeUsuario: "No se pudo cargar la configuracion de empresa activa.",
      reintentable: true,
    });
  }

  const empresa = empresasRes.value.data;

  const todosAlmacenes =
    almacenesRes.status === "fulfilled" && !almacenesRes.value.error
      ? (almacenesRes.value.data ?? []).map((a) => AlmacenDTOSchema.parse(a))
      : [];

  const almacenesAutorizados =
    sesion.rol === "ADMIN"
      ? todosAlmacenes
      : todosAlmacenes.filter((a) =>
          sesion.perfil.almacenes_autorizados.includes(a.id)
        );

  const almacenActivo =
    almacenesAutorizados.find((a) => a.id === sesion.almacenActivoId) ??
    almacenesAutorizados[0] ??
    null;

  const [tcRes, cajaRes] = await Promise.allSettled([
    supabase
      .from("tipos_cambio_diario")
      .select(
        "id, fecha, tc_sunat_compra, tc_sunat_venta, tc_tienda_venta, motivo_cambio, vigente, almacen_id"
      )
      .eq("empresa_id", empresa.id)
      .eq("vigente", true)
      .or(
        almacenActivo
          ? `almacen_id.eq.${almacenActivo.id},almacen_id.is.null`
          : "almacen_id.is.null"
      )
      .order("fecha", { ascending: false })
      .order("almacen_id", { ascending: false, nullsFirst: false })
      .limit(1)
      .maybeSingle(),
    almacenActivo
      ? supabase
          .from("aperturas_caja")
          .select("id, monto_apertura_pen, estado, abierta_en")
          .eq("almacen_id", almacenActivo.id)
          .eq("fecha", hoyLima)
          .eq("estado", "ABIERTA")
          .order("abierta_en", { ascending: false })
          .limit(1)
          .maybeSingle()
      : Promise.resolve({ data: null, error: null }),
  ]);

  const tcVigente =
    tcRes.status === "fulfilled" && tcRes.value.data
      ? TcDTOSchema.parse(tcRes.value.data)
      : null;

  const aperturaCajaHoy =
    cajaRes.status === "fulfilled" && cajaRes.value.data
      ? {
          id: cajaRes.value.data.id as string,
          monto_apertura_pen: Number(cajaRes.value.data.monto_apertura_pen),
          estado: cajaRes.value.data.estado as string,
          abierta_en: cajaRes.value.data.abierta_en as string,
        }
      : null;

  const cumpleanosHoy =
    personalRes.status === "fulfilled" && !personalRes.value.error
      ? (personalRes.value.data ?? [])
          .filter(
            (p) =>
              typeof p.fecha_nacimiento === "string" &&
              p.fecha_nacimiento.slice(5) === mesDiaHoy
          )
          .map((p) => ({
            id: p.id as string,
            nombres_completos: p.nombres_completos as string,
            codigo_empleado: (p.codigo_empleado as string | null) ?? null,
          }))
      : [];

  const dto = ContextoOperativoDTOSchema.parse({
    perfil: sesion.perfil,
    empresa,
    almacenActivo,
    almacenesAutorizados,
    tcVigente,
    aperturaCajaHoy,
    cumpleanosHoy,
  });

  guardarContextoOperativoCache(
    sesion.usuarioId,
    sesion.almacenActivoId,
    dto
  );

  return exito(dto);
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

  invalidarContextoOperativoPorAlmacen(d.almacenId);
  invalidarContextoOperativoPorUsuario(sesionRes.datos.usuarioId);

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
