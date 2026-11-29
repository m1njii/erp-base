export interface ResultadoWebp {
  dataUrl: string;
  anchoPx: number;
  altoPx: number;
  pesoOriginalBytes: number;
  pesoWebpBytes: number;
  formatoOriginal: string;
}

function obtenerNombreFormato(mime: string, nombre: string): string {
  if (mime === "image/png") return "PNG";
  if (mime === "image/jpeg" || mime === "image/jpg") return "JPG";
  if (mime === "image/webp") return "WebP";
  const ext = nombre.split(".").pop()?.toUpperCase();
  return ext || "IMG";
}

function cargarImagenArchivo(archivo: File): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(archivo);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      resolve(img);
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error("No se pudo decodificar la imagen seleccionada."));
    };
    img.src = url;
  });
}

/**
 * Convierte cualquier imagen soportada por el navegador (PNG, JPG, WebP, etc.)
 * a formato WebP optimizado manteniendo transparencia y proporcion.
 */
export async function convertirImagenAWebp(
  archivo: File,
  opciones: { maxAncho?: number; maxAlto?: number; calidad?: number } = {}
): Promise<ResultadoWebp> {
  const { maxAncho = 1400, maxAlto = 1800, calidad = 0.86 } = opciones;
  const img = await cargarImagenArchivo(archivo);

  let targetW = img.naturalWidth || 1000;
  let targetH = img.naturalHeight || 1000;

  const escala = Math.min(1, maxAncho / targetW, maxAlto / targetH);
  targetW = Math.max(1, Math.round(targetW * escala));
  targetH = Math.max(1, Math.round(targetH * escala));

  const canvas = document.createElement("canvas");
  canvas.width = targetW;
  canvas.height = targetH;
  const ctx = canvas.getContext("2d");
  if (!ctx) {
    throw new Error("Contexto Canvas 2D no disponible para conversion WebP.");
  }

  ctx.clearRect(0, 0, targetW, targetH);
  ctx.drawImage(img, 0, 0, targetW, targetH);

  const blob = await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob(
      (b) => {
        if (b) resolve(b);
        else reject(new Error("No se pudo convertir la imagen a WebP."));
      },
      "image/webp",
      calidad
    );
  });

  const dataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === "string") resolve(reader.result);
      else reject(new Error("No se pudo leer el archivo WebP generado."));
    };
    reader.onerror = () => reject(new Error("Error leyendo la salida WebP."));
    reader.readAsDataURL(blob);
  });

  return {
    dataUrl,
    anchoPx: targetW,
    altoPx: targetH,
    pesoOriginalBytes: archivo.size,
    pesoWebpBytes: blob.size,
    formatoOriginal: obtenerNombreFormato(archivo.type, archivo.name),
  };
}

export function formatearBytes(bytes: number | null | undefined): string {
  if (!bytes) return "Demo";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}
