export type SemaforoPrecio =
  | "OPTIMO"
  | "MINIMO"
  | "REQUIERE_AUTORIZACION";

export interface EntradaLineaFiscal {
  cantidad: number;
  puUsdConIgv: number;
  tcTienda: number;
  pesoUnitarioKg: number;
  costoUnitarioUsd: number;
  precioListaUsd: number;
  precioMinimoUsd: number;
}

export interface ResultadoLineaFiscal {
  cantidad: number;
  puUsdConIgv: number;
  totalLineaUsd: number;
  puPenConIgv: number;
  totalLineaPen: number;
  pesoUnitarioKg: number;
  pesoLineaKg: number;
  costoUnitarioUsd: number;
  costoLineaUsd: number;
  semaforoPrecio: SemaforoPrecio;
}

export interface TotalesPedidoFiscal {
  pesoTotalKg: number;
  subtotalUsd: number;
  igvUsd: number;
  totalUsd: number;
  subtotalPen: number;
  igvPen: number;
  totalPen: number;
  costoTotalUsd: number;
  utilidadNetaUsd: number;
  porcentajeUtilidad: number;
}

const FACTOR_IGV = 1.18;

/**
 * Redondeo decimal determinista (half-up) evitando deriva binaria IEEE 754.
 */
export function redondear(valor: number, decimales: number): number {
  if (!Number.isFinite(valor)) return 0;
  const signo = valor < 0 ? -1 : 1;
  const abs = Math.abs(valor);
  const escalado = Number(`${abs}e+${decimales}`);
  const redondeado = Math.round(escalado);
  return signo * Number(`${redondeado}e-${decimales}`);
}

export function calcularSemaforoPrecio(
  puUsdConIgv: number,
  precioListaUsd: number,
  precioMinimoUsd: number
): SemaforoPrecio {
  if (puUsdConIgv >= precioListaUsd) return "OPTIMO";
  if (puUsdConIgv >= precioMinimoUsd) return "MINIMO";
  return "REQUIERE_AUTORIZACION";
}

export function calcularLineaPedido(
  entrada: EntradaLineaFiscal
): ResultadoLineaFiscal {
  const puUsd = redondear(entrada.puUsdConIgv, 4);
  const puPen = redondear(puUsd * entrada.tcTienda, 2);
  const totalLineaUsd = redondear(entrada.cantidad * puUsd, 2);
  const totalLineaPen = redondear(entrada.cantidad * puPen, 2);
  const pesoLineaKg = redondear(entrada.cantidad * entrada.pesoUnitarioKg, 3);
  const costoUnitarioUsd = redondear(entrada.costoUnitarioUsd, 4);
  const costoLineaUsd = redondear(entrada.cantidad * costoUnitarioUsd, 2);

  return {
    cantidad: entrada.cantidad,
    puUsdConIgv: puUsd,
    totalLineaUsd,
    puPenConIgv: puPen,
    totalLineaPen,
    pesoUnitarioKg: redondear(entrada.pesoUnitarioKg, 3),
    pesoLineaKg,
    costoUnitarioUsd,
    costoLineaUsd,
    semaforoPrecio: calcularSemaforoPrecio(
      puUsd,
      entrada.precioListaUsd,
      entrada.precioMinimoUsd
    ),
  };
}

/**
 * Desglose fiscal cerrado sobre la sumatoria total para garantizar
 * Subtotal + IGV === Total en USD y PEN sin descuadres de céntimos.
 * Utilidad neta calculada estrictamente sobre base imponible sin IGV.
 */
export function calcularTotalesPedido(
  lineas: readonly ResultadoLineaFiscal[],
  esExportacionFob = false
): TotalesPedidoFiscal {
  let totalUsd = 0;
  let totalPen = 0;
  let costoTotalUsd = 0;
  let pesoTotalKg = 0;

  for (const linea of lineas) {
    totalUsd = redondear(totalUsd + linea.totalLineaUsd, 2);
    totalPen = redondear(totalPen + linea.totalLineaPen, 2);
    costoTotalUsd = redondear(costoTotalUsd + linea.costoLineaUsd, 2);
    pesoTotalKg = redondear(pesoTotalKg + linea.pesoLineaKg, 3);
  }

  const subtotalUsd = esExportacionFob
    ? totalUsd
    : redondear(totalUsd / FACTOR_IGV, 2);
  const igvUsd = redondear(totalUsd - subtotalUsd, 2);

  const subtotalPen = esExportacionFob
    ? totalPen
    : redondear(totalPen / FACTOR_IGV, 2);
  const igvPen = redondear(totalPen - subtotalPen, 2);

  const utilidadNetaUsd = redondear(subtotalUsd - costoTotalUsd, 2);
  const porcentajeUtilidad =
    subtotalUsd > 0 ? redondear((utilidadNetaUsd / subtotalUsd) * 100, 2) : 0;

  return {
    pesoTotalKg,
    subtotalUsd,
    igvUsd,
    totalUsd,
    subtotalPen,
    igvPen,
    totalPen,
    costoTotalUsd,
    utilidadNetaUsd,
    porcentajeUtilidad,
  };
}

/**
 * Valor unitario sin IGV (6 decimales) para XML UBL 2.1 SUNAT/Nubefact.
 */
export function calcularValorUnitarioSinIgv(
  puConIgv: number,
  esExportacionFob = false
): number {
  if (esExportacionFob) return redondear(puConIgv, 6);
  return redondear(puConIgv / FACTOR_IGV, 6);
}
