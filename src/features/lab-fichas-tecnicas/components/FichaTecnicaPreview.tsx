"use client";

import { useState } from "react";
import { ChevronRight, Download, Eye, EyeOff, FileText } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/components/ui/cn";
import { exportarFicha } from "../exportador";
import { CATALOGO_ICONOS } from "../presets";
import type {
  FormatoExportacion,
  MarcaEmpresaConfig,
  ProductoFichaLab,
  VarianteFicha,
} from "../types";
import { AtributoIconoSvg } from "./AtributoIconoSvg";

export function FichaTecnicaPreview({
  producto,
  empresa,
  variante,
  onCambiarVariante,
  compacto = false,
}: {
  producto: ProductoFichaLab;
  empresa: MarcaEmpresaConfig;
  variante: VarianteFicha;
  onCambiarVariante?: (v: VarianteFicha) => void;
  compacto?: boolean;
}) {
  const [exportando, setExportando] = useState<FormatoExportacion | "webp" | null>(null);
  const [errorExport, setErrorExport] = useState<string | null>(null);

  const acento = empresa.colorAcento || "#0f766e";
  const ajusteDetalle = producto.fotoAjusteDetalle ?? {
    zoom: 1,
    offsetX: 0,
    offsetY: 0,
  };
  const specs = producto.especificaciones;
  const filas: Array<[typeof specs[number] | undefined, typeof specs[number] | undefined]> = [];
  for (let i = 0; i < specs.length; i += 2) {
    filas.push([specs[i], specs[i + 1]]);
  }

  const handleExportar = async (formato: FormatoExportacion | "webp") => {
    try {
      setExportando(formato);
      setErrorExport(null);
      await exportarFicha(producto, empresa, variante, formato);
    } catch (err) {
      setErrorExport(err instanceof Error ? err.message : "No se pudo exportar la ficha.");
    } finally {
      setExportando(null);
    }
  };

  return (
    <div className="space-y-3">
      {!compacto && (
        <div className="flex flex-col gap-2 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-2">
            <span className="text-xs font-semibold uppercase tracking-wide text-[var(--text-secondary)]">
              Variante:
            </span>
            <div className="inline-flex rounded-md border border-[var(--border-subtle)] bg-[var(--bg-muted)] p-1">
              <button
                type="button"
                onClick={() => onCambiarVariante?.("con-logo")}
                className={cn(
                  "flex min-h-10 items-center gap-1.5 rounded px-3 text-xs font-semibold transition-colors sm:min-h-8",
                  variante === "con-logo"
                    ? "bg-[var(--brand-primary)] text-white"
                    : "text-[var(--text-primary)] hover:bg-[var(--bg-subtle)]"
                )}
              >
                <Eye className="h-3.5 w-3.5" aria-hidden="true" />
                Con Logo (fichas-foto)
              </button>
              <button
                type="button"
                onClick={() => onCambiarVariante?.("sin-logo")}
                className={cn(
                  "flex min-h-10 items-center gap-1.5 rounded px-3 text-xs font-semibold transition-colors sm:min-h-8",
                  variante === "sin-logo"
                    ? "bg-[#0f172a] text-white"
                    : "text-[var(--text-primary)] hover:bg-[var(--bg-subtle)]"
                )}
              >
                <EyeOff className="h-3.5 w-3.5" aria-hidden="true" />
                Sin Logo (fichas-sinlogo)
              </button>
            </div>
          </div>

          <div className="flex flex-wrap gap-2">
            <Button
              variant="brand"
              size="sm"
              loading={exportando === "webp"}
              onClick={() => handleExportar("webp")}
            >
              <Download className="h-4 w-4" aria-hidden="true" />
              WebP
            </Button>
            <Button
              variant="outline"
              size="sm"
              loading={exportando === "jpg"}
              onClick={() => handleExportar("jpg")}
            >
              JPG
            </Button>
            <Button
              variant="outline"
              size="sm"
              loading={exportando === "png"}
              onClick={() => handleExportar("png")}
            >
              PNG
            </Button>
            <Button
              variant="primary"
              size="sm"
              loading={exportando === "pdf"}
              onClick={() => handleExportar("pdf")}
            >
              <FileText className="h-4 w-4" aria-hidden="true" />
              PDF
            </Button>
          </div>
        </div>
      )}

      {errorExport && (
        <p role="alert" className="text-sm font-medium text-[var(--status-danger-fg)]">
          {errorExport}
        </p>
      )}

      {/* Lienzo de la ficha tecnica */}
      <article
        aria-label={`Vista previa ficha ${variante === "con-logo" ? "con logo" : "sin logo"}`}
        className="overflow-hidden border border-[var(--border-subtle)] bg-white text-slate-900 shadow-sm"
      >
        {/* Banda superior */}
        <div className="h-2.5 w-full bg-slate-900" />
        <div
          className="h-3 w-full"
          style={{
            background: acento,
            clipPath: "polygon(0 0, 100% 0, 100% 100%, 0 55%)",
          }}
        />

        <div className="space-y-5 p-4 sm:p-6">
          {/* Cabecera: Fabricante (izq) + Empresa (der, opcional) */}
          <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-200 pb-4">
            <div className="min-w-0">
              {producto.logoFabricanteDataUrl ? (
                <img
                  src={producto.logoFabricanteDataUrl}
                  alt={producto.fabricante}
                  className="h-10 max-w-[160px] object-contain"
                />
              ) : (
                <div>
                  <p className="text-xl font-black tracking-tight text-slate-900 sm:text-2xl">
                    {producto.fabricante.toUpperCase()}
                  </p>
                  <p className="text-[10px] font-bold tracking-widest text-slate-500 uppercase">
                    FABRICANTE CERTIFICADO
                  </p>
                </div>
              )}
            </div>

            {variante === "con-logo" ? (
              <div className="shrink-0">
                {empresa.logoEmpresaDataUrl ? (
                  <img
                    src={empresa.logoEmpresaDataUrl}
                    alt={empresa.nombreEmpresa}
                    className="h-11 max-w-[180px] object-contain"
                  />
                ) : (
                  <div className="flex items-stretch overflow-hidden bg-slate-900 text-white">
                    <span className="w-2" style={{ backgroundColor: acento }} />
                    <div className="px-3 py-1.5">
                      <p className="text-sm font-black tracking-wide sm:text-base">
                        {empresa.nombreEmpresa.toUpperCase()}
                      </p>
                      <p className="text-[9px] font-semibold tracking-wider text-slate-300 uppercase">
                        {empresa.subtituloEmpresa.toUpperCase()}
                      </p>
                    </div>
                  </div>
                )}
              </div>
            ) : (
              <span className="border border-dashed border-slate-300 px-2 py-1 text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                Modo Sin Logo (Marca Neutra)
              </span>
            )}
          </div>

          {/* Zona central: Foto + Info tecnica */}
          <div className="grid grid-cols-1 gap-5 md:grid-cols-12">
            <div className="flex items-center justify-center overflow-hidden border border-slate-200 bg-white p-3 md:col-span-5">
              {producto.fotoProductoDataUrl ? (
                <img
                  src={producto.fotoProductoDataUrl}
                  alt={producto.nombreProducto}
                  style={{
                    transform: `translate(${ajusteDetalle.offsetX}%, ${ajusteDetalle.offsetY}%) scale(${ajusteDetalle.zoom})`,
                  }}
                  className={cn(
                    "max-h-[250px] w-full transition-transform",
                    producto.fotoAjuste === "cover" ? "h-[240px] object-cover" : "object-contain"
                  )}
                />
              ) : (
                <span className="text-xs text-slate-400">Sin foto cargada</span>
              )}
            </div>

            <div className="flex flex-col justify-between gap-4 md:col-span-7">
              <div className="space-y-2.5">
                <div className="flex items-center gap-2">
                  <span className="bg-slate-900 px-2 py-0.5 font-mono text-[11px] font-bold text-white">
                    SKU {producto.sku}
                  </span>
                  <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                    {producto.fabricante}
                  </span>
                </div>

                <h3 className="text-2xl font-black leading-none tracking-tight text-slate-950 uppercase sm:text-3xl">
                  {producto.modelo}
                </h3>

                {/* Banda industrial angular (esencia CorelDRAW, sin pildora blanda) */}
                <div
                  className="border-l-4 border-slate-950 px-3.5 py-2 text-xs font-black tracking-wider text-white uppercase sm:text-sm"
                  style={{
                    backgroundColor: acento,
                    clipPath: "polygon(0 0, 100% 0, 97% 100%, 0 100%)",
                  }}
                >
                  {producto.especificacionPrincipal}
                </div>

                {/* Bullets tecnicos con marcador angular industrial */}
                <ul className="space-y-2 pt-1.5 text-xs font-medium leading-snug text-slate-800 sm:text-sm">
                  {producto.bullets.map(
                    (b, idx) =>
                      b.trim() && (
                        <li key={idx} className="flex items-start gap-2">
                          <span
                            className="mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center text-white"
                            style={{ backgroundColor: acento }}
                          >
                            <ChevronRight className="h-3 w-3 stroke-[3]" aria-hidden="true" />
                          </span>
                          <span>{b}</span>
                        </li>
                      )
                  )}
                </ul>
              </div>

              {/* Iconos de atributos */}
              {producto.iconos.length > 0 && (
                <div className="flex flex-wrap gap-3 pt-1">
                  {producto.iconos.slice(0, 4).map((iconoId) => {
                    const def = CATALOGO_ICONOS.find((i) => i.id === iconoId);
                    if (!def) return null;
                    return (
                      <div key={iconoId} className="flex w-16 flex-col items-center text-center">
                        <div
                          className="flex h-11 w-11 items-center justify-center rounded-full border-2 bg-slate-50"
                          style={{ borderColor: acento, color: acento }}
                        >
                          <AtributoIconoSvg id={iconoId} className="h-5 w-5" />
                        </div>
                        <span className="mt-1 text-[10px] font-bold leading-tight text-slate-700">
                          {def.etiqueta}
                        </span>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>

          {/* Tabla de especificaciones tecnicas */}
          <div className="space-y-2">
            <p className="text-xs font-extrabold tracking-wider text-slate-900 uppercase">
              Especificaciones Tecnicas
            </p>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              {filas.map((par, rIdx) => (
                <div key={rIdx} className="contents">
                  {par[0] && (
                    <div className="grid grid-cols-12 overflow-hidden border border-slate-300 text-xs">
                      <div
                        className="col-span-7 flex items-center bg-slate-100 px-2.5 py-2 font-bold uppercase"
                        style={{ color: acento }}
                      >
                        {par[0].etiqueta}
                      </div>
                      <div className="col-span-5 flex items-center justify-center bg-white px-2 py-2 text-center font-bold text-slate-900">
                        {par[0].valor}
                      </div>
                    </div>
                  )}
                  {par[1] && (
                    <div className="grid grid-cols-12 overflow-hidden border border-slate-300 text-xs">
                      <div
                        className="col-span-7 flex items-center bg-slate-100 px-2.5 py-2 font-bold uppercase"
                        style={{ color: acento }}
                      >
                        {par[1].etiqueta}
                      </div>
                      <div className="col-span-5 flex items-center justify-center bg-white px-2 py-2 text-center font-bold text-slate-900">
                        {par[1].valor}
                      </div>
                    </div>
                  )}
                </div>
              ))}
            </div>
          </div>
        </div>

        {/* Pie geometrico */}
        <div
          className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 text-xs font-bold text-white sm:px-6"
          style={{ backgroundColor: acento }}
        >
          <span className="font-mono">CODIGO: {producto.sku}</span>
          {variante === "con-logo" && (
            <span className="uppercase tracking-wide">
              {empresa.nombreEmpresa} • {empresa.subtituloEmpresa}
            </span>
          )}
        </div>
      </article>
    </div>
  );
}
