"use client";

import { useState } from "react";
import { Download, FileText, Package, Warehouse } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { exportarFicha, exportarFotoProducto } from "../exportador";
import type { MarcaEmpresaConfig, ProductoFichaLab } from "../types";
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

  const stockTotal =
    producto.stockSimulado.almacenPrincipal + producto.stockSimulado.almacenSecundario;

  const descargarFoto = async (formato: "jpg" | "png") => {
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
    formato: "jpg" | "png" | "pdf"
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

      {/* 3 Salidas generadas: carrusel horizontal en movil, grilla 3 columnas en desktop */}
      <div className="space-y-2">
        <div className="flex items-center justify-between">
          <h3 className="text-sm font-bold uppercase tracking-wide text-[var(--text-primary)]">
            Salidas generadas para el SKU {producto.sku}
          </h3>
          <span className="text-xs text-[var(--text-secondary)] md:hidden">
            Desliza horizontalmente &rarr;
          </span>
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
                /catalogo-foto/{producto.sku}.jpg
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
                  loading={ocupado === "foto-jpg"}
                  onClick={() => descargarFoto("jpg")}
                >
                  <Download className="h-4 w-4" aria-hidden="true" />
                  JPG
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  loading={ocupado === "foto-png"}
                  onClick={() => descargarFoto("png")}
                >
                  <Download className="h-4 w-4" aria-hidden="true" />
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
                <span className="text-xs font-medium text-[var(--text-secondary)]">Con Logo</span>
              </div>
              <CardTitle className="text-base">Ficha corporativa</CardTitle>
              <CardDescription className="font-mono text-xs">
                /fichas-foto/{producto.sku}.jpg
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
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
              <div className="flex flex-wrap gap-2">
                <Button
                  variant="brand"
                  size="sm"
                  loading={ocupado === "con-logo-jpg"}
                  onClick={() => descargarFicha("con-logo", "jpg")}
                >
                  <Download className="h-4 w-4" aria-hidden="true" />
                  JPG
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  loading={ocupado === "con-logo-png"}
                  onClick={() => descargarFicha("con-logo", "png")}
                >
                  PNG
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
                <span className="text-xs font-medium text-[var(--text-secondary)]">Sin Logo</span>
              </div>
              <CardTitle className="text-base">Ficha marca neutra</CardTitle>
              <CardDescription className="font-mono text-xs">
                /fichas-sinlogo/{producto.sku}.jpg
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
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
              <div className="flex flex-wrap gap-2">
                <Button
                  variant="brand"
                  size="sm"
                  loading={ocupado === "sin-logo-jpg"}
                  onClick={() => descargarFicha("sin-logo", "jpg")}
                >
                  <Download className="h-4 w-4" aria-hidden="true" />
                  JPG
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  loading={ocupado === "sin-logo-png"}
                  onClick={() => descargarFicha("sin-logo", "png")}
                >
                  PNG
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
