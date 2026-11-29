import { obtenerClienteSupabaseAdmin } from "@/server/db/supabase-admin";
import {
  CACHE_TAGS,
  crearConsultaCacheada,
  invalidarTagsCache,
} from "@/server/cache/vercel-cache";

export interface MaestrosPedidoEstaticosCache {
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
}

async function consultarMaestrosPedidoEstaticos(
  rol: string
): Promise<MaestrosPedidoEstaticosCache> {
  const admin = obtenerClienteSupabaseAdmin();

  const [listasRes, agenciasRes, choferesRes, vendedoresRes] = await Promise.all([
    rol === "ALMACENERO"
      ? Promise.resolve({ data: [], error: null })
      : admin
          .from("listas_precios")
          .select("id, codigo, nombre, orden_visual")
          .eq("activo", true)
          .order("orden_visual", { ascending: true }),
    admin
      .from("agencias_transporte")
      .select("id, ruc, razon_social, direccion_agencia, ubigeo")
      .eq("activo", true)
      .order("razon_social", { ascending: true }),
    admin
      .from("choferes_vehiculos")
      .select(
        "id, dni_conductor, nombres_conductor, licencia_conducir, placa_tracto, marca_vehiculo"
      )
      .eq("activo", true)
      .order("nombres_conductor", { ascending: true }),
    admin
      .from("perfiles_usuario")
      .select("id, codigo_empleado, username, nombres_completos, rol")
      .in("rol", ["ADMIN", "VENDEDOR"])
      .eq("activo", true)
      .order("nombres_completos", { ascending: true }),
  ]);

  return {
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
}

export const obtenerMaestrosPedidoEstaticosCached = crearConsultaCacheada(
  consultarMaestrosPedidoEstaticos,
  ["maestros-pedido-estaticos"],
  {
    tags: [CACHE_TAGS.MAESTROS_PEDIDO, CACHE_TAGS.PERFILES],
    revalidateSeconds: 120,
  }
);

export async function invalidarMaestrosPedidoCache(): Promise<void> {
  await invalidarTagsCache([CACHE_TAGS.MAESTROS_PEDIDO]);
}
