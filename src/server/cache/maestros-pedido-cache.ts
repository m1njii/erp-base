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

const MAESTROS_TTL_MS = 30_000;

interface EntradaCache {
  data: MaestrosPedidoEstaticosCache;
  expiraEn: number;
}

const globalForCache = globalThis as typeof globalThis & {
  __erpMaestrosPedidoCache?: Map<string, EntradaCache>;
};

function getStore(): Map<string, EntradaCache> {
  if (!globalForCache.__erpMaestrosPedidoCache) {
    globalForCache.__erpMaestrosPedidoCache = new Map();
  }
  return globalForCache.__erpMaestrosPedidoCache;
}

export function obtenerMaestrosPedidoCache(
  rol: string
): MaestrosPedidoEstaticosCache | null {
  const entry = getStore().get(rol);
  if (!entry) return null;
  if (entry.expiraEn <= Date.now()) {
    getStore().delete(rol);
    return null;
  }
  return entry.data;
}

export function guardarMaestrosPedidoCache(
  rol: string,
  data: MaestrosPedidoEstaticosCache
): void {
  getStore().set(rol, {
    data,
    expiraEn: Date.now() + MAESTROS_TTL_MS,
  });
}

export function invalidarMaestrosPedidoCache(): void {
  getStore().clear();
}
