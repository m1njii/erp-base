"use client";

import { useRef, useState } from "react";
import { AlertTriangle, CheckCircle2, ImagePlus, Trash2, Upload } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { cn } from "@/components/ui/cn";
import type { ArchivoSubidoWebp, ProductoFichaLab } from "../types";
import {
  ACCEPT_IMAGENES_ESTANDAR,
  convertirImagenAWebp,
  esImagenPermitida,
  formatearBytes,
} from "../webp-utils";

const MAX_INPUT_BYTES = 10 * 1024 * 1024;

interface SlotCorelProps {
  titulo: string;
  subtitulo: string;
  carpetaDestino: string;
  tamanoRecomendado: string;
  sku: string;
  previewUrl: string | null;
  metaTexto: string | null;
  ahorroTexto: string | null;
  maxAncho: number;
  maxAlto: number;
  onSubir: (res: {
    dataUrl: string;
    nombreArchivo: string;
    formatoOriginal: string;
    pesoOriginalBytes: number;
    pesoWebpBytes: number;
    anchoPx: number;
    altoPx: number;
  }) => void;
  onLimpiar?: () => void;
}

function SlotCargaCorel({
  titulo,
  subtitulo,
  carpetaDestino,
  tamanoRecomendado,
  sku,
  previewUrl,
  metaTexto,
  ahorroTexto,
  maxAncho,
  maxAlto,
  onSubir,
  onLimpiar,
}: SlotCorelProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [procesando, setProcesando] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [arrastrando, setArrastrando] = useState(false);

  const manejarArchivo = async (archivo: File) => {
    setError(null);
    if (!esImagenPermitida(archivo)) {
      setError("Solo se aceptan imagenes PNG, JPG, JPEG o WebP.");
      return;
    }
    if (archivo.size > MAX_INPUT_BYTES) {
      setError("La imagen supera el maximo de 10 MB.");
      return;
    }

    try {
      setProcesando(true);
      const res = await convertirImagenAWebp(archivo, {
        maxAncho,
        maxAlto,
        calidad: 0.86,
      });
      onSubir({
        dataUrl: res.dataUrl,
        nombreArchivo: `${sku}.webp`,
        formatoOriginal: res.formatoOriginal,
        pesoOriginalBytes: res.pesoOriginalBytes,
        pesoWebpBytes: res.pesoWebpBytes,
        anchoPx: res.anchoPx,
        altoPx: res.altoPx,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : "No se pudo convertir a WebP.");
    } finally {
      setProcesando(false);
    }
  };

  return (
    <Card className="flex flex-col">
      <CardHeader>
        <div className="flex items-center justify-between gap-2">
          <Badge variant="neutral" className="font-mono">
            {carpetaDestino}
          </Badge>
          {ahorroTexto && (
            <Badge variant="success" className="font-mono text-[11px]">
              {ahorroTexto}
            </Badge>
          )}
        </div>
        <CardTitle className="text-base">{titulo}</CardTitle>
        <CardDescription className="space-y-1">
          <span className="block">{subtitulo}</span>
          <span className="block font-medium text-[var(--text-primary)]">
            Medida ideal: {tamanoRecomendado}
          </span>
        </CardDescription>
      </CardHeader>

      <CardContent className="flex flex-1 flex-col justify-between gap-3">
        <div
          onDragOver={(e) => {
            e.preventDefault();
            setArrastrando(true);
          }}
          onDragLeave={() => setArrastrando(false)}
          onDrop={(e) => {
            e.preventDefault();
            setArrastrando(false);
            const f = e.dataTransfer.files?.[0];
            if (f) void manejarArchivo(f);
          }}
          className={cn(
            "flex min-h-[220px] flex-col items-center justify-center rounded-lg border-2 border-dashed p-3 text-center transition-colors",
            arrastrando
              ? "border-[var(--brand-primary)] bg-[var(--brand-primary-soft)]"
              : "border-[var(--border-subtle)] bg-white"
          )}
        >
          {previewUrl ? (
            <img
              src={previewUrl}
              alt={titulo}
              className="max-h-[200px] w-full object-contain"
            />
          ) : (
            <div className="space-y-1.5 px-2">
              <ImagePlus className="mx-auto h-8 w-8 text-[var(--text-secondary)]" aria-hidden="true" />
              <p className="text-xs font-medium text-[var(--text-primary)]">
                Arrastra tu exportacion de CorelDRAW aqui
              </p>
              <p className="text-[11px] text-[var(--text-secondary)]">
                PNG, JPG o WebP → se convierte automatico a WebP
              </p>
            </div>
          )}
        </div>

        {metaTexto && (
          <div className="flex items-center gap-1.5 rounded bg-[var(--bg-muted)] px-2.5 py-1.5 text-[11px] text-[var(--text-secondary)]">
            <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-[var(--status-success-fg)]" aria-hidden="true" />
            <span className="truncate">{metaTexto}</span>
          </div>
        )}

        {error && (
          <div
            role="alert"
            className="flex items-start gap-1.5 rounded bg-[var(--status-danger-bg)] p-2 text-xs text-[var(--status-danger-fg)]"
          >
            <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span>{error}</span>
          </div>
        )}

        <input
          ref={inputRef}
          type="file"
          accept={ACCEPT_IMAGENES_ESTANDAR}
          className="sr-only"
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) void manejarArchivo(f);
            e.target.value = "";
          }}
        />

        <div className="flex flex-wrap gap-2">
          <Button
            variant="brand"
            size="sm"
            loading={procesando}
            onClick={() => inputRef.current?.click()}
            className="flex-1"
          >
            <Upload className="h-4 w-4" aria-hidden="true" />
            {previewUrl ? "Reemplazar (a WebP)" : "Subir archivo"}
          </Button>
          {previewUrl && onLimpiar && (
            <Button variant="ghost" size="sm" onClick={onLimpiar} title="Quitar archivo subido">
              <Trash2 className="h-4 w-4 text-[var(--status-danger-fg)]" aria-hidden="true" />
            </Button>
          )}
        </div>
      </CardContent>
    </Card>
  );
}

function calcularAhorro(orig?: number | null, webp?: number | null): string | null {
  if (!orig || !webp || orig <= 0) return null;
  const pct = Math.round(((orig - webp) / orig) * 100);
  return pct > 0 ? `-${pct}% WebP` : "WebP";
}

export function CargaDirectaCorelPanel({
  producto,
  onActualizar,
}: {
  producto: ProductoFichaLab;
  onActualizar: (cambios: Partial<ProductoFichaLab>) => void;
}) {
  const crearRegistro = (res: {
    dataUrl: string;
    nombreArchivo: string;
    formatoOriginal: string;
    pesoOriginalBytes: number;
    pesoWebpBytes: number;
    anchoPx: number;
    altoPx: number;
  }): ArchivoSubidoWebp => ({
    ...res,
    actualizadoEn: new Date().toISOString(),
  });

  return (
    <div className="space-y-4">
      <div className="rounded-[var(--radius-surface)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4">
        <h2 className="text-base font-bold text-[var(--text-primary)]">
          Modo CorelDRAW Directo (Sin FTP / Sin WinSCP + Conversión automática a WebP)
        </h2>
        <p className="mt-1 text-sm text-[var(--text-secondary)]">
          Pensado para el diseñador que prefiere seguir diseñando en CorelDRAW: exporta tus archivos en{" "}
          <strong>JPG o PNG</strong> como siempre y súbelos aquí directamente al SKU{" "}
          <span className="font-mono font-semibold text-[var(--text-primary)]">{producto.sku}</span>.
          El sistema los convierte a <strong>WebP ligero</strong> automáticamente para que Stock Global cargue rápido.
        </p>
      </div>

      <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
        <SlotCargaCorel
          titulo="1. Foto física del producto"
          subtitulo="Imagen aislada para catálogo y buscador."
          carpetaDestino="catalogo-foto"
          tamanoRecomendado="1000 × 1000 px (1:1)"
          sku={producto.sku}
          previewUrl={producto.fotoProductoDataUrl}
          metaTexto={
            producto.fotoDimensiones
              ? `${producto.fotoDimensiones.w}×${producto.fotoDimensiones.h}px • ${formatearBytes(
                  producto.fotoPesoBytes
                )} WebP`
              : producto.fotoNombreArchivo
              ? `${producto.fotoNombreArchivo} • ${formatearBytes(producto.fotoPesoBytes)}`
              : null
          }
          ahorroTexto={calcularAhorro(producto.fotoPesoOriginalBytes, producto.fotoPesoBytes)}
          maxAncho={1200}
          maxAlto={1200}
          onSubir={(res) =>
            onActualizar({
              fotoProductoDataUrl: res.dataUrl,
              fotoNombreArchivo: res.nombreArchivo,
              fotoPesoBytes: res.pesoWebpBytes,
              fotoPesoOriginalBytes: res.pesoOriginalBytes,
              fotoFormatoOriginal: res.formatoOriginal,
              fotoDimensiones: { w: res.anchoPx, h: res.altoPx },
              actualizadoEn: new Date().toISOString(),
            })
          }
        />

        <SlotCargaCorel
          titulo="2. Ficha Con Logo (CorelDRAW)"
          subtitulo="Arte exportado con marca de la empresa."
          carpetaDestino="fichas-foto"
          tamanoRecomendado="1200 × 1680 px (vertical 5:7)"
          sku={producto.sku}
          previewUrl={producto.fichaConLogoSubida?.dataUrl ?? null}
          metaTexto={
            producto.fichaConLogoSubida
              ? `${producto.fichaConLogoSubida.anchoPx}×${producto.fichaConLogoSubida.altoPx}px • ${formatearBytes(
                  producto.fichaConLogoSubida.pesoOriginalBytes
                )} (${producto.fichaConLogoSubida.formatoOriginal}) → ${formatearBytes(
                  producto.fichaConLogoSubida.pesoWebpBytes
                )}`
              : null
          }
          ahorroTexto={calcularAhorro(
            producto.fichaConLogoSubida?.pesoOriginalBytes,
            producto.fichaConLogoSubida?.pesoWebpBytes
          )}
          maxAncho={1200}
          maxAlto={1680}
          onSubir={(res) =>
            onActualizar({
              fichaConLogoSubida: crearRegistro(res),
              actualizadoEn: new Date().toISOString(),
            })
          }
          onLimpiar={() => onActualizar({ fichaConLogoSubida: null })}
        />

        <SlotCargaCorel
          titulo="3. Ficha Sin Logo (CorelDRAW)"
          subtitulo="Arte exportado neutro sin logo corporativo."
          carpetaDestino="fichas-sinlogo"
          tamanoRecomendado="1200 × 1680 px (vertical 5:7)"
          sku={producto.sku}
          previewUrl={producto.fichaSinLogoSubida?.dataUrl ?? null}
          metaTexto={
            producto.fichaSinLogoSubida
              ? `${producto.fichaSinLogoSubida.anchoPx}×${producto.fichaSinLogoSubida.altoPx}px • ${formatearBytes(
                  producto.fichaSinLogoSubida.pesoOriginalBytes
                )} (${producto.fichaSinLogoSubida.formatoOriginal}) → ${formatearBytes(
                  producto.fichaSinLogoSubida.pesoWebpBytes
                )}`
              : null
          }
          ahorroTexto={calcularAhorro(
            producto.fichaSinLogoSubida?.pesoOriginalBytes,
            producto.fichaSinLogoSubida?.pesoWebpBytes
          )}
          maxAncho={1200}
          maxAlto={1680}
          onSubir={(res) =>
            onActualizar({
              fichaSinLogoSubida: crearRegistro(res),
              actualizadoEn: new Date().toISOString(),
            })
          }
          onLimpiar={() => onActualizar({ fichaSinLogoSubida: null })}
        />
      </div>
    </div>
  );
}
