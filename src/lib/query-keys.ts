export const queryKeys = {
  sesion: ["sesion"] as const,
  contextoOperativo: ["contexto-operativo"] as const,
  tcHistorico: (filtros?: Record<string, unknown>) =>
    ["tc-historico", filtros ?? {}] as const,
  bandejaVentas: (filtros?: Record<string, unknown>) =>
    ["bandeja-ventas", filtros ?? {}] as const,
  correlativos: (almacenId?: string) =>
    ["correlativos", almacenId ?? "all"] as const,
  pedido: (id: string) => ["pedido", id] as const,
  stockGlobal: (productoId?: string) =>
    ["stock-global", productoId ?? "all"] as const,
  stockZonas: (almacenId?: string, productoId?: string) =>
    ["stock-zonas", almacenId ?? "all", productoId ?? "all"] as const,
  kardex: (filtros?: Record<string, unknown>) =>
    ["kardex", filtros ?? {}] as const,
  catalogoProductos: (filtros?: Record<string, unknown>) =>
    ["catalogo-productos", filtros ?? {}] as const,
  cuentaCorriente: (clienteId?: string) =>
    ["cuenta-corriente", clienteId ?? "all"] as const,
  portalMisPedidos: ["portal-mis-pedidos"] as const,
  portalCatalogo: (filtros?: Record<string, unknown>) =>
    ["portal-catalogo", filtros ?? {}] as const,
  configuracionOperativa: (empresaId?: string) =>
    ["configuracion-operativa", empresaId ?? "default"] as const,
} as const;
