export type AtributoIconoId =
  | "uso-industrial"
  | "alta-potencia"
  | "bajo-ruido"
  | "proteccion-ip54"
  | "seguridad-electrica"
  | "garantia-extendida"
  | "alta-durabilidad"
  | "ahorro-energia";

export interface EspecificacionItem {
  id: string;
  etiqueta: string;
  valor: string;
}

export interface MarcaEmpresaConfig {
  nombreEmpresa: string;
  subtituloEmpresa: string;
  logoEmpresaDataUrl: string | null;
  colorAcento: string;
}

export interface ProductoFichaLab {
  id: string;
  sku: string;
  nombreProducto: string;
  fabricante: string;
  logoFabricanteDataUrl: string | null;
  modelo: string;
  especificacionPrincipal: string;
  bullets: string[];
  iconos: AtributoIconoId[];
  especificaciones: EspecificacionItem[];
  fotoProductoDataUrl: string | null;
  fotoNombreArchivo: string | null;
  fotoPesoBytes: number | null;
  fotoAjuste: "contain" | "cover";
  stockSimulado: {
    almacenPrincipal: number;
    almacenSecundario: number;
    precioMayorUsd: number;
    precioListaPen: number;
  };
  actualizadoEn: string;
}

export type VarianteFicha = "con-logo" | "sin-logo";
export type FormatoExportacion = "jpg" | "png" | "pdf";
export type SalidaCatalogoTipo = "catalogo-foto" | "fichas-foto" | "fichas-sinlogo";

export interface EstadoLabFichas {
  empresa: MarcaEmpresaConfig;
  productos: ProductoFichaLab[];
  productoActivoId: string;
}
