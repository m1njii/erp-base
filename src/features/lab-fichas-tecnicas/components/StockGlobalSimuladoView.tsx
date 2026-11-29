"use client";

import { useState } from "react";
import { Download, FileText, Package, Warehouse } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { cn } from "@/components/ui/cn";
import { exportarFicha, exportarFotoProducto } from "../exportador";
import type { MarcaEmpresaConfig, ProductoFichaLab } from "../types";
import { formatearBytes } from "../webp-utils";
import { FichaTecnicaPreview } from "./FichaTecnicaPreview";

export function StockGlobalSimuladoView({
  producto,
  empresa,
}: {
  producto: ProductoFichaLab;
  empresa: MarcaEmpresaConfig;
}) {
  const [ocupado, setOcupado] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [origenVista, setOrigenVista] = useState<"auto" | "generador" | "corel">("auto");

  const stockTotal =
    producto.stockSimulado.almacenPrincipal + producto.stockSimulado.almacenSecundario;

  const mostrarConLogoCorel =
    origenVista === "corel" ||
    (origenVista === "auto" && Boolean(producto.fichaConLogoSubida?.dataUrl));
  const mostrarSinLogoCorel =
    origenVista === "corel" ||
    (origenVista === "auto" && Boolean(producto.fichaSinLogoSubida?.dataUrl));

  const descargarFoto = async (formato: "jpg" | "png" | "webp") => {
    const key = `foto-${formato}`;
    try {
      setOcupado(key);
      setError(null);
      await exportarFotoProducto(producto, formato);
    } catch (err) {
      setError(err instanceof Error ? err.message : "No se pudo descargar la foto.");
    } finally {
      setOcupado(null);
    }
  };

  const descargarFicha = async (
    variante: "con-logo" | "sin-logo",
    formato: "jpg" | "png" | "pdf" | "webp"
  ) => {
    const key = `${variante}-${formato}`;
    try {
      setOcupado(key);
      setError(null);
      await exportarFicha(producto, empresa, variante, formato);
    } catch (err) {
      setError(err instanceof Error ? err.message : "No se pudo descargar la ficha.");
    } finally {
      setOcupado(null);
    }
  };

  return (
    <div className="space-y-5">
      {/* Cabecera simulada estilo Stock Global */}
      <Card>
        <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <Badge variant="neutral" className="font-mono">
                {producto.sku}
              </Badge>
              <Badge variant="success">Simulador Stock Global (Sin BD)</Badge>
            </div>
            <CardTitle className="text-lg">{producto.nombreProducto}</CardTitle>
            <CardDescription>
              Fabricante: {producto.fabricante} • Modelo: {producto.modelo}
            </CardDescription>
          </div>
          <div className="flex items-center gap-3 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-muted)] px-4 py-2.5">
            <Warehouse className="h-5 w-5 text-[var(--brand-primary)]" aria-hidden="true" />
            <div>
              <p className="text-[11px] font-semibold uppercase text-[var(--text-secondary)]">
                Stock Global Simulado
              </p>
              <p className="text-lg font-bold text-[var(--text-primary)]">
                {stockTotal} UNID.
              </p>
            </div>
          </div>
        </CardHeader>
        <CardContent>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <div className="rounded-md border border-[var(--border-subtle)] p-3">
              <p className="text-xs text-[var(--text-secondary)]">Almacen Principal</p>
              <p className="mt-0.5 text-base font-bold">
                {producto.stockSimulado.almacenPrincipal} UNID.
              </p>
            </div>
            <div className="rounded-md border border-[var(--border-subtle)] p-3">
              <p className="text-xs text-[var(--text-secondary)]">Almacen Secundario</p>
              <p className="mt-0.5 text-base font-bold">
                {producto.stockSimulado.almacenSecundario} UNID.
              </p>
            </div>
            <div className="rounded-md border border-[var(--border-subtle)] p-3">
              <p className="text-xs text-[var(--text-secondary)]">Precio Mayor USD</p>
              <p className="mt-0.5 text-base font-bold">
                US$ {producto.stockSimulado.precioMayorUsd.toFixed(2)}
              </p>
            </div>
            <div className="rounded-md border border-[var(--border-subtle)] p-3">
              <p className="text-xs text-[var(--text-secondary)]">Precio Lista PEN</p>
              <p className="mt-0.5 text-base font-bold">
                S/ {producto.stockSimulado.precioListaPen.toFixed(2)}
              </p>
            </div>
          </div>
        </CardContent>
      </Card>

      {error && (
        <p role="alert" className="text-sm font-medium text-[var(--status-danger-fg)]">
          {error}
        </p>
      )}

      {/* Selector de origen para presentacion: Automatico / CorelDRAW / Generador Web */}
      <div className="space-y-3">
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
          <h3 className="text-sm font-bold uppercase tracking-wide text-[var(--text-primary)]">
            Salidas WebP para el SKU {producto.sku}
          </h3>
          <div className="inline-flex flex-wrap rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-1">
            {(
              [
                { id: "auto", label: "Automatico (prioriza CorelDRAW si existe)" },
                { id: "corel", label: "Ver subida CorelDRAW" },
                { id: "generador", label: "Ver Generador Web" },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setOrigenVista(opt.id)}
                className={cn(
                  "min-h-9 rounded px-2.5 text-xs font-semibold transition-colors",
                  origenVista === opt.id
                    ? "bg-[var(--brand-primary)] text-white"
                    : "text-[var(--text-secondary)] hover:bg-[var(--bg-muted)]"
                )}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>

        <div className="flex snap-x snap-mandatory gap-4 overflow-x-auto pb-2 md:grid md:grid-cols-3 md:overflow-visible md:pb-0">
          {/* 1. catalogo-foto */}
          <Card className="w-[88vw] shrink-0 snap-center md:w-auto">
            <CardHeader>
              <div className="flex items-center justify-between gap-2">
                <Badge variant="neutral" className="font-mono">
                  catalogo-foto
                </Badge>
                <Package className="h-4 w-4 text-[var(--text-secondary)]" aria-hidden="true" />
              </div>
              <CardTitle className="text-base">Foto fisica aislada</CardTitle>
              <CardDescription className="font-mono text-xs">
                /catalogo-foto/{producto.sku}.webp
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="flex h-64 items-center justify-center rounded-md border border-[var(--border-subtle)] bg-white p-3">
                {producto.fotoProductoDataUrl ? (
                  <img
                    src={producto.fotoProductoDataUrl}
                    alt={`Foto ${producto.sku}`}
                    className="max-h-full max-w-full object-contain"
                  />
                ) : (
                  <span className="text-xs text-[var(--text-secondary)]">Sin foto</span>
                )}
              </div>
              <div className="flex flex-wrap gap-2">
                <Button
                  variant="brand"
                  size="sm"
                  loading={ocupado === "foto-webp"}
                  onClick={() => descargarFoto("webp")}
                >
                  <Download className="h-4 w-4" aria-hidden="true" />
                  WebP
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  loading={ocupado === "foto-jpg"}
                  onClick={() => descargarFoto("jpg")}
                >
                  JPG
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  loading={ocupado === "foto-png"}
                  onClick={() => descargarFoto("png")}
                >
                  PNG
                </Button>
              </div>
            </CardContent>
          </Card>

          {/* 2. fichas-foto */}
          <Card className="w-[88vw] shrink-0 snap-center md:w-auto">
            <CardHeader>
              <div className="flex items-center justify-between gap-2">
                <Badge variant="success" className="font-mono">
                  fichas-foto
                </Badge>
                <span className="text-[11px] font-semibold text-[var(--text-secondary)]">
                  {mostrarConLogoCorel && producto.fichaConLogoSubida
                    ? `CorelDRAW (${formatearBytes(producto.fichaConLogoSubida.pesoWebpBytes)})`
                    : "Generador Web"}
                </span>
              </div>
              <CardTitle className="text-base">Ficha corporativa (Con Logo)</CardTitle>
              <CardDescription className="font-mono text-xs">
                /fichas-foto/{producto.sku}.webp
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              {mostrarConLogoCorel && producto.fichaConLogoSubida ? (
                <div className="flex h-64 items-center justify-center rounded border border-[var(--border-subtle)] bg-white p-2">
                  <img
                    src={producto.fichaConLogoSubida.dataUrl}
                    alt={`Ficha con logo ${producto.sku}`}
                    className="max-h-full max-w-full object-contain"
                  />
                </div>
              ) : mostrarConLogoCorel ? (
                <div className="flex h-64 items-center justify-center rounded border border-dashed border-[var(--border-subtle)] bg-[var(--bg-muted)] p-4 text-center text-xs text-[var(--text-secondary)]">
                  No se subio archivo CorelDRAW para fichas-foto. Subelo en la pestana 1 o cambia a Generador Web.
                </div>
              ) : (
                <div className="max-h-64 overflow-y-auto rounded border border-[var(--border-subtle)]">
                  <div className="origin-top scale-[0.58] sm:scale-[0.65]">
                    <FichaTecnicaPreview
                      producto={producto}
                      empresa={empresa}
                      variante="con-logo"
                      compacto
                    />
                  </div>
                </div>
              )}

              <div className="flex flex-wrap gap-2">
                <Button
                  variant="brand"
                  size="sm"
                  loading={ocupado === "con-logo-webp"}
                  onClick={() => descargarFicha("con-logo", "webp")}
                >
                  <Download className="h-4 w-4" aria-hidden="true" />
                  WebP
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  loading={ocupado === "con-logo-jpg"}
                  onClick={() => descargarFicha("con-logo", "jpg")}
                >
                  JPG
                </Button>
                <Button
                  variant="primary"
                  size="sm"
                  loading={ocupado === "con-logo-pdf"}
                  onClick={() => descargarFicha("con-logo", "pdf")}
                >
                  <FileText className="h-4 w-4" aria-hidden="true" />
                  PDF
                </Button>
              </div>
            </CardContent>
          </Card>

          {/* 3. fichas-sinlogo */}
          <Card className="w-[88vw] shrink-0 snap-center md:w-auto">
            <CardHeader>
              <div className="flex items-center justify-between gap-2">
                <Badge variant="warning" className="font-mono">
                  fichas-sinlogo
                </Badge>
                <span className="text-[11px] font-semibold text-[var(--text-secondary)]">
                  {mostrarSinLogoCorel && producto.fichaSinLogoSubida
                    ? `CorelDRAW (${formatearBytes(producto.fichaSinLogoSubida.pesoWebpBytes)})`
                    : "Generador Web"}
                </span>
              </div>
              <CardTitle className="text-base">Ficha marca neutra (Sin Logo)</CardTitle>
              <CardDescription className="font-mono text-xs">
                /fichas-sinlogo/{producto.sku}.webp
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              {mostrarSinLogoCorel && producto.fichaSinLogoSubida ? (
                <div className="flex h-64 items-center justify-center rounded border border-[var(--border-subtle)] bg-white p-2">
                  <img
                    src={producto.fichaSinLogoSubida.dataUrl}
                    alt={`Ficha sin logo ${producto.sku}`}
                    className="max-h-full max-w-full object-contain"
                  />
                </div>
              ) : mostrarSinLogoCorel ? (
                <div className="flex h-64 items-center justify-center rounded border border-dashed border-[var(--border-subtle)] bg-[var(--bg-muted)] p-4 text-center text-xs text-[var(--text-secondary)]">
                  No se subio archivo CorelDRAW para fichas-sinlogo. Subelo en la pestana 1 o cambia a Generador Web.
                </div>
              ) : (
                <div className="max-h-64 overflow-y-auto rounded border border-[var(--border-subtle)]">
                  <div className="origin-top scale-[0.58] sm:scale-[0.65]">
                    <FichaTecnicaPreview
                      producto={producto}
                      empresa={empresa}
                      variante="sin-logo"
                      compacto
                    />
                  </div>
                </div>
              )}

              <div className="flex flex-wrap gap-2">
                <Button
                  variant="brand"
                  size="sm"
                  loading={ocupado === "sin-logo-webp"}
                  onClick={() => descargarFicha("sin-logo", "webp")}
                >
                  <Download className="h-4 w-4" aria-hidden="true" />
                  WebP
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  loading={ocupado === "sin-logo-jpg"}
                  onClick={() => descargarFicha("sin-logo", "jpg")}
                >
                  JPG
                </Button>
                <Button
                  variant="primary"
                  size="sm"
                  loading={ocupado === "sin-logo-pdf"}
                  onClick={() => descargarFicha("sin-logo", "pdf")}
                >
                  <FileText className="h-4 w-4" aria-hidden="true" />
                  PDF
                </Button>
              </div>
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  );
}
