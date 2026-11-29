import { obtenerClienteSupabaseAdmin } from "@/server/db/supabase-admin";
import {
  AlmacenDTOSchema,
  TcDTOSchema,
  type AlmacenDTO,
  type TcDTO,
} from "@/server/security/redact";
import {
  ConfiguracionOperativaDTOSchema,
  type ConfiguracionOperativaDTO,
} from "@/lib/validaciones/configuracion-operativa";
import {
  CACHE_TAGS,
  crearConsultaCacheada,
  invalidarTagsCache,
} from "@/server/cache/vercel-cache";

export interface DatosOperativosCompartidosCache {
  empresa: {
    id: string;
    codigo: string;
    ruc: string;
    razon_social: string;
    nombre_comercial: string | null;
  };
  todosAlmacenes: AlmacenDTO[];
  cumpleanosHoy: Array<{
    id: string;
    nombres_completos: string;
    codigo_empleado: string | null;
  }>;
  tcPorAlmacen: Record<string, TcDTO | null>;
  cajaPorAlmacen: Record<
    string,
    {
      id: string;
      monto_apertura_pen: number;
      estado: string;
      abierta_en: string;
    } | null
  >;
  portalPendientesPorAlmacen: Record<string, number>;
  configuracionOperativa: ConfiguracionOperativaDTO;
}

async function consultarDatosOperativosCompartidos(
  hoyLima: string
): Promise<DatosOperativosCompartidosCache | null> {
  const admin = obtenerClienteSupabaseAdmin();
  const mesDiaHoy = hoyLima.slice(5); // MM-DD

  const [
    empresasRes,
    almacenesRes,
    personalRes,
    tcRes,
    cajaRes,
    portalRes,
    configRes,
  ] = await Promise.all([
    admin
      .from("empresas")
      .select("id, codigo, ruc, razon_social, nombre_comercial")
      .eq("activo", true)
      .order("codigo", { ascending: true })
      .limit(1)
      .single(),
    admin
      .from("locales_almacenes")
      .select(
        "id, empresa_id, codigo_tienda, codigo_subalmacen, nombre, direccion, ubigeo"
      )
      .eq("activo", true)
      .order("codigo_tienda", { ascending: true }),
    admin
      .from("perfiles_usuario")
      .select("id, nombres_completos, codigo_empleado, fecha_nacimiento")
      .neq("rol", "CLIENTE")
      .eq("activo", true),
    admin
      .from("tipos_cambio_diario")
      .select(
        "id, empresa_id, fecha, tc_sunat_compra, tc_sunat_venta, tc_tienda_venta, motivo_cambio, vigente, almacen_id"
      )
      .eq("vigente", true)
      .order("fecha", { ascending: false })
      .order("almacen_id", { ascending: false, nullsFirst: false }),
    admin
      .from("aperturas_caja")
      .select("id, almacen_id, monto_apertura_pen, estado, abierta_en")
      .eq("fecha", hoyLima)
      .eq("estado", "ABIERTA")
      .order("abierta_en", { ascending: false }),
    admin
      .from("pedidos")
      .select("almacen_id")
      .eq("origen_canal", "PORTAL_CLIENTE")
      .in("estado", ["PENDIENTE_APROBACION", "PROFORMA"]),
    admin
      .from("configuracion_operativa_empresa")
      .select(
        "empresa_id, habilitar_borradores_ventas, habilitar_exportacion_fob, aprobaciones_requeridas_pedido, usuarios_aprobacion_directa, caja_monto_minimo_pen, caja_monto_maximo_pen, actualizado_en"
      ),
  ]);

  if (empresasRes.error || !empresasRes.data) {
    return null;
  }

  const empresa = empresasRes.data;
  const todosAlmacenes = !almacenesRes.error
    ? (almacenesRes.data ?? []).map((a) => AlmacenDTOSchema.parse(a))
    : [];

  const cumpleanosHoy = !personalRes.error
    ? (personalRes.data ?? [])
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

  const tcRows = (!tcRes.error ? tcRes.data ?? [] : []).filter(
    (t) => t.empresa_id === empresa.id
  );
  const tcGlobal = tcRows.find((t) => !t.almacen_id) ?? null;
  const tcPorAlmacen: Record<string, TcDTO | null> = {
    DEFAULT: tcGlobal ? TcDTOSchema.parse(tcGlobal) : null,
  };
  for (const alm of todosAlmacenes) {
    const especifico = tcRows.find((t) => t.almacen_id === alm.id) ?? tcGlobal;
    tcPorAlmacen[alm.id] = especifico ? TcDTOSchema.parse(especifico) : null;
  }

  const cajaPorAlmacen: DatosOperativosCompartidosCache["cajaPorAlmacen"] = {};
  for (const row of !cajaRes.error ? cajaRes.data ?? [] : []) {
    const almId = row.almacen_id as string;
    if (!cajaPorAlmacen[almId]) {
      cajaPorAlmacen[almId] = {
        id: row.id as string,
        monto_apertura_pen: Number(row.monto_apertura_pen),
        estado: row.estado as string,
        abierta_en: row.abierta_en as string,
      };
    }
  }

  const portalPendientesPorAlmacen: Record<string, number> = {};
  for (const row of !portalRes.error ? portalRes.data ?? [] : []) {
    const almId = row.almacen_id as string;
    portalPendientesPorAlmacen[almId] =
      (portalPendientesPorAlmacen[almId] ?? 0) + 1;
  }

  const configRow = (!configRes.error ? configRes.data ?? [] : []).find(
    (c) => c.empresa_id === empresa.id
  );
  const configuracionOperativa = ConfiguracionOperativaDTOSchema.parse(
    configRow ?? { empresa_id: empresa.id }
  );

  return {
    empresa,
    todosAlmacenes,
    cumpleanosHoy,
    tcPorAlmacen,
    cajaPorAlmacen,
    portalPendientesPorAlmacen,
    configuracionOperativa,
  };
}

export const obtenerDatosOperativosCompartidosCached = crearConsultaCacheada(
  consultarDatosOperativosCompartidos,
  ["datos-operativos-compartidos"],
  {
    tags: [
      CACHE_TAGS.CONTEXTO_OPERATIVO,
      CACHE_TAGS.EMPRESAS,
      CACHE_TAGS.ALMACENES,
      CACHE_TAGS.TC,
      CACHE_TAGS.CAJA,
      CACHE_TAGS.PORTAL_PENDIENTES,
      CACHE_TAGS.CONFIG_OPERATIVA,
    ],
    revalidateSeconds: 30,
  }
);

export async function invalidarContextoOperativoPorUsuario(
  usuarioId: string
): Promise<void> {
  await invalidarTagsCache([
    CACHE_TAGS.CONTEXTO_OPERATIVO,
    CACHE_TAGS.perfil(usuarioId),
  ]);
}

export async function invalidarContextoOperativoPorAlmacen(
  almacenId: string
): Promise<void> {
  await invalidarTagsCache([
    CACHE_TAGS.CONTEXTO_OPERATIVO,
    CACHE_TAGS.TC,
    CACHE_TAGS.CAJA,
    CACHE_TAGS.almacen(almacenId),
  ]);
}

export async function invalidarConteoPortalPendientes(): Promise<void> {
  await invalidarTagsCache([
    CACHE_TAGS.PORTAL_PENDIENTES,
    CACHE_TAGS.CONTEXTO_OPERATIVO,
  ]);
}
