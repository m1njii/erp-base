import type {
  AtributoIconoId,
  EstadoLabFichas,
  MarcaEmpresaConfig,
  ProductoFichaLab,
} from "./types";

export interface CatalogoIconoDef {
  id: AtributoIconoId;
  etiqueta: string;
  codigoCorto: string;
}

export const CATALOGO_ICONOS: CatalogoIconoDef[] = [
  { id: "uso-industrial", etiqueta: "Uso Industrial", codigoCorto: "IND" },
  { id: "alta-potencia", etiqueta: "Alta Potencia", codigoCorto: "PWR" },
  { id: "bajo-ruido", etiqueta: "Bajo Ruido", codigoCorto: "DB-" },
  { id: "proteccion-ip54", etiqueta: "Proteccion IP54", codigoCorto: "IP54" },
  { id: "seguridad-electrica", etiqueta: "Doble Aislamiento", codigoCorto: "2X" },
  { id: "garantia-extendida", etiqueta: "Garantia 2 Anos", codigoCorto: "2A" },
  { id: "alta-durabilidad", etiqueta: "Motor Brushless", codigoCorto: "BL" },
  { id: "ahorro-energia", etiqueta: "Eficiencia Pro", codigoCorto: "ECO" },
];

export const COLORES_ACENTO_PRESETS = [
  { nombre: "Ferremax Esmeralda", hex: "#0f766e" },
  { nombre: "Acero Pizarra", hex: "#0f172a" },
  { nombre: "Cobre Industrial", hex: "#b45309" },
  { nombre: "Carmesi Tecnico", hex: "#b91c1c" },
  { nombre: "Azul Maquinaria", hex: "#1d4ed8" },
];

function svgToDataUrl(svg: string): string {
  return `data:image/svg+xml;utf8,${encodeURIComponent(svg.trim())}`;
}

export const FOTO_DEMO_AMOLADORA = svgToDataUrl(`
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 640 520" fill="none">
  <rect width="640" height="520" fill="#ffffff"/>
  <ellipse cx="320" cy="450" rx="190" ry="22" fill="#e2e8f0"/>
  <rect x="255" y="190" width="275" height="92" rx="22" fill="#0f766e"/>
  <rect x="465" y="198" width="85" height="76" rx="14" fill="#0f172a"/>
  <rect x="285" y="206" width="120" height="16" rx="8" fill="#115e59"/>
  <rect x="285" y="232" width="120" height="16" rx="8" fill="#115e59"/>
  <rect x="285" y="258" width="90" height="10" rx="5" fill="#115e59"/>
  <path d="M150 185h115v102H150c-18 0-32-14-32-32v-38c0-18 14-32 32-32z" fill="#334155"/>
  <circle cx="176" cy="236" r="24" fill="#0f172a"/>
  <circle cx="176" cy="236" r="10" fill="#94a3b8"/>
  <path d="M98 190c-22 24-22 108 0 134l44-16V206l-44-16z" fill="#1e293b"/>
  <circle cx="176" cy="316" r="96" fill="#475569"/>
  <circle cx="176" cy="316" r="82" fill="#cbd5e1"/>
  <circle cx="176" cy="316" r="68" fill="#e2e8f0"/>
  <circle cx="176" cy="316" r="22" fill="#0f172a"/>
  <path d="M176 208a108 108 0 0 1 102 72l-24 10a82 82 0 0 0-78-56v-26z" fill="#b45309"/>
  <rect x="220" y="142" width="22" height="54" rx="8" fill="#0f172a"/>
  <rect x="195" y="128" width="72" height="22" rx="10" fill="#1e293b"/>
</svg>
`);

export const FOTO_DEMO_TALADRO = svgToDataUrl(`
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 640 520" fill="none">
  <rect width="640" height="520" fill="#ffffff"/>
  <ellipse cx="320" cy="452" rx="165" ry="20" fill="#e2e8f0"/>
  <rect x="200" y="140" width="215" height="92" rx="20" fill="#0f766e"/>
  <rect x="145" y="156" width="60" height="60" rx="8" fill="#0f172a"/>
  <rect x="108" y="166" width="40" height="40" rx="6" fill="#475569"/>
  <rect x="224" y="158" width="110" height="14" rx="7" fill="#115e59"/>
  <rect x="224" y="182" width="110" height="14" rx="7" fill="#115e59"/>
  <rect x="285" y="226" width="68" height="142" rx="14" transform="rotate(10 285 226)" fill="#1e293b"/>
  <rect x="242" y="232" width="38" height="28" rx="6" fill="#b45309"/>
  <rect x="234" y="362" width="160" height="58" rx="12" fill="#0f172a"/>
  <rect x="252" y="378" width="44" height="12" rx="4" fill="#0d9488"/>
</svg>
`);

export const FOTO_DEMO_COMPRESOR = svgToDataUrl(`
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 640 520" fill="none">
  <rect width="640" height="520" fill="#ffffff"/>
  <ellipse cx="320" cy="452" rx="200" ry="20" fill="#e2e8f0"/>
  <rect x="140" y="255" width="350" height="126" rx="63" fill="#0f766e"/>
  <rect x="165" y="275" width="300" height="24" rx="12" fill="#115e59"/>
  <rect x="210" y="168" width="120" height="90" rx="14" fill="#0f172a"/>
  <rect x="342" y="152" width="90" height="106" rx="12" fill="#334155"/>
  <circle cx="387" cy="205" r="32" fill="#94a3b8"/>
  <circle cx="242" cy="144" r="24" fill="#e2e8f0" stroke="#0f172a" stroke-width="6"/>
  <path d="M242 144l12-10" stroke="#b91c1c" stroke-width="4" stroke-linecap="round"/>
  <circle cx="195" cy="404" r="34" fill="#1e293b"/>
  <circle cx="195" cy="404" r="14" fill="#cbd5e1"/>
  <rect x="415" y="375" width="26" height="58" rx="8" fill="#1e293b"/>
</svg>
`);

export const EMPRESA_DEFAULT: MarcaEmpresaConfig = {
  nombreEmpresa: "FERREMAX",
  subtituloEmpresa: "EQUIPOS Y HERRAMIENTAS",
  logoEmpresaDataUrl: null,
  colorAcento: "#0f766e",
};

export const PRODUCTOS_DEMO: ProductoFichaLab[] = [
  {
    id: "prod-09100023",
    sku: "09100023",
    nombreProducto: "AMOLADORA ANGULAR INDUSTRIAL 9\" 2400W",
    fabricante: "MAKFORCE",
    logoFabricanteDataUrl: null,
    modelo: "MODELO AG2400-PRO",
    especificacionPrincipal: "2400W • 230mm (9\") • 6500 RPM",
    bullets: [
      "Disenada para corte y desbaste continuo en acero estructural, concreto y tuberia pesada.",
      "Sistema antivibracion en empunadura lateral de 3 posiciones y arranque suave progresivo.",
    ],
    iconos: ["uso-industrial", "alta-potencia", "seguridad-electrica"],
    especificaciones: [
      { id: "e1", etiqueta: "POTENCIA NOMINAL", valor: "2,400 W" },
      { id: "e2", etiqueta: "DIAMETRO DE DISCO", valor: "230 mm (9\")" },
      { id: "e3", etiqueta: "VELOCIDAD EN VACIO", valor: "6,500 RPM" },
      { id: "e4", etiqueta: "ROSCA DEL HUSILLO", valor: "M14" },
      { id: "e5", etiqueta: "VOLTAJE / FREC.", valor: "220V / 60Hz" },
      { id: "e6", etiqueta: "PESO NETO", valor: "5.4 kg" },
      { id: "e7", etiqueta: "CABLE INDUSTRIAL", valor: "3.0 m" },
      { id: "e8", etiqueta: "INDICE PROTECCION", valor: "IP54" },
    ],
    fotoProductoDataUrl: FOTO_DEMO_AMOLADORA,
    fotoNombreArchivo: "09100023.svg",
    fotoPesoBytes: 1840,
    fotoAjuste: "contain",
    stockSimulado: {
      almacenPrincipal: 94,
      almacenSecundario: 10,
      precioMayorUsd: 118.0,
      precioListaPen: 438.5,
    },
    actualizadoEn: new Date().toISOString(),
  },
  {
    id: "prod-09200145",
    sku: "09200145",
    nombreProducto: "TALADRO PERCUTOR BRUSHLESS 20V MAX",
    fabricante: "TITANWELD",
    logoFabricanteDataUrl: null,
    modelo: "MODELO TP20-BL",
    especificacionPrincipal: "20V • 65 Nm • MANDRIL 13mm METAL",
    bullets: [
      "Motor sin escobillas de alto torque para perforacion en metal, madera y mamposteria.",
      "Incluye doble velocidad mecanica, luz LED de trabajo y embrague de 20 posiciones.",
    ],
    iconos: ["alta-durabilidad", "uso-industrial", "garantia-extendida"],
    especificaciones: [
      { id: "t1", etiqueta: "TENSION NOMINAL", valor: "20 V DC" },
      { id: "t2", etiqueta: "TORQUE MAXIMO", valor: "65 Nm" },
      { id: "t3", etiqueta: "MANDRIL AUTOAJUSTABLE", valor: "13 mm (1/2\")" },
      { id: "t4", etiqueta: "IMPACTO MAXIMO", valor: "28,800 GPM" },
      { id: "t5", etiqueta: "VELOCIDAD", valor: "0-550 / 0-1850 RPM" },
      { id: "t6", etiqueta: "PESO CON BATERIA", valor: "1.85 kg" },
    ],
    fotoProductoDataUrl: FOTO_DEMO_TALADRO,
    fotoNombreArchivo: "09200145.svg",
    fotoPesoBytes: 1420,
    fotoAjuste: "contain",
    stockSimulado: {
      almacenPrincipal: 42,
      almacenSecundario: 18,
      precioMayorUsd: 89.5,
      precioListaPen: 332.0,
    },
    actualizadoEn: new Date().toISOString(),
  },
  {
    id: "prod-09300088",
    sku: "09300088",
    nombreProducto: "COMPRESOR DE AIRE INDUSTRIAL 50L 2.5HP",
    fabricante: "AIRTECH",
    logoFabricanteDataUrl: null,
    modelo: "MODELO AC50-25",
    especificacionPrincipal: "50 LITROS • 2.5 HP • 115 PSI",
    bullets: [
      "Cabezal lubricado en aceite con doble manometro y valvula de seguridad certificada.",
      "Ideal para talleres automotrices, pintura industrial y herramientas neumaticas.",
    ],
    iconos: ["uso-industrial", "bajo-ruido", "proteccion-ip54"],
    especificaciones: [
      { id: "c1", etiqueta: "CAPACIDAD TANQUE", valor: "50 Litros" },
      { id: "c2", etiqueta: "POTENCIA MOTOR", valor: "2.5 HP" },
      { id: "c3", etiqueta: "PRESION MAXIMA", valor: "115 PSI (8 Bar)" },
      { id: "c4", etiqueta: "CAUDAL DE AIRE", valor: "206 L/min" },
      { id: "c5", etiqueta: "ALIMENTACION", valor: "220V / 60Hz" },
      { id: "c6", etiqueta: "PESO TOTAL", valor: "32.0 kg" },
    ],
    fotoProductoDataUrl: FOTO_DEMO_COMPRESOR,
    fotoNombreArchivo: "09300088.svg",
    fotoPesoBytes: 1620,
    fotoAjuste: "contain",
    stockSimulado: {
      almacenPrincipal: 15,
      almacenSecundario: 6,
      precioMayorUsd: 164.0,
      precioListaPen: 608.0,
    },
    actualizadoEn: new Date().toISOString(),
  },
];

export function crearEstadoInicialLab(): EstadoLabFichas {
  return {
    empresa: EMPRESA_DEFAULT,
    productos: PRODUCTOS_DEMO,
    productoActivoId: PRODUCTOS_DEMO[0].id,
  };
}
