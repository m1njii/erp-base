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

export interface ArchivoSubidoWebp {
  dataUrl: string;
  nombreArchivo: string;
  formatoOriginal: string;
  pesoOriginalBytes: number;
  pesoWebpBytes: number;
  anchoPx: number;
  altoPx: number;
  actualizadoEn: string;
}

export interface AjusteEncuadreFoto {
  zoom: number;
  offsetX: number;
  offsetY: number;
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
  fotoPesoOriginalBytes?: number | null;
  fotoFormatoOriginal?: string | null;
  fotoDimensiones?: { w: number; h: number } | null;
  fotoAjuste: "contain" | "cover";
  fotoAjusteDetalle?: AjusteEncuadreFoto;
  fichaConLogoSubida?: ArchivoSubidoWebp | null;
  fichaSinLogoSubida?: ArchivoSubidoWebp | null;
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
