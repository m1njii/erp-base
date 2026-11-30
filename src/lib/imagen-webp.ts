export interface ResultadoConversionWebp {
  blob: Blob;
  file: File;
  dataUrl: string;
  anchoPx: number;
  altoPx: number;
  pesoOriginalBytes: number;
  pesoWebpBytes: number;
  formatoOriginal: string;
}

export const FORMATOS_IMAGEN_PERMITIDOS = [
  "image/png",
  "image/jpeg",
  "image/jpg",
  "image/webp",
] as const;

export const ACCEPT_IMAGENES_ESTANDAR = "image/png,image/jpeg,image/webp";

const EXTENSIONES_PERMITIDAS = new Set(["png", "jpg", "jpeg", "webp"]);

export function esImagenPermitida(archivo: File): boolean {
  const mime = archivo.type.toLowerCase();
  if (
    mime === "image/png" ||
    mime === "image/jpeg" ||
    mime === "image/jpg" ||
    mime === "image/webp"
  ) {
    return true;
  }
  const ext = archivo.name.split(".").pop()?.toLowerCase() ?? "";
  return EXTENSIONES_PERMITIDAS.has(ext);
}

function obtenerNombreFormato(mime: string, nombre: string): string {
  const m = mime.toLowerCase();
  if (m === "image/png") return "PNG";
  if (m === "image/jpeg" || m === "image/jpg") return "JPG";
  if (m === "image/webp") return "WebP";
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

function nombreConExtensionWebp(nombreOriginal: string): string {
  const base = nombreOriginal.replace(/\.[^/.]+$/, "").trim() || "imagen";
  return `${base}.webp`;
}

/**
 * Valida que el archivo sea PNG, JPG, JPEG o WebP y lo convierte
 * automaticamente a WebP optimizado antes de subirlo a Storage.
 */
export async function convertirArchivoAWebp(
  archivo: File,
  opciones: { maxAncho?: number; maxAlto?: number; calidad?: number } = {}
): Promise<ResultadoConversionWebp> {
  if (!esImagenPermitida(archivo)) {
    throw new Error(
      "Formato no admitido. Sube unicamente imagenes PNG, JPG, JPEG o WebP."
    );
  }

  const { maxAncho = 1600, maxAlto = 1800, calidad = 0.85 } = opciones;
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

  const file = new File([blob], nombreConExtensionWebp(archivo.name), {
    type: "image/webp",
    lastModified: Date.now(),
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
    blob,
    file,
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

/**
 * Descarga una imagen (WebP, PNG o JPG) convirtiendola al vuelo a formato .jpg
 * mediante Canvas con fondo blanco.
 */
export async function descargarImagenComoJpg(
  url: string,
  nombreArchivo: string
): Promise<void> {
  const res = await fetch(url);
  if (!res.ok) {
    throw new Error("No se pudo descargar la imagen para convertir a JPG.");
  }
  const blob = await res.blob();
  const objectUrl = URL.createObjectURL(blob);

  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () =>
        reject(new Error("No se pudo decodificar la ficha tecnica."));
      el.src = objectUrl;
    });

    const w = img.naturalWidth || 1200;
    const h = img.naturalHeight || 1600;
    const canvas = document.createElement("canvas");
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext("2d");
    if (!ctx) {
      throw new Error("Contexto Canvas 2D no disponible.");
    }

    ctx.fillStyle = "#FFFFFF";
    ctx.fillRect(0, 0, w, h);
    ctx.drawImage(img, 0, 0, w, h);

    const jpgBlob = await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob(
        (b) => (b ? resolve(b) : reject(new Error("Error exportando JPG."))),
        "image/jpeg",
        0.92
      );
    });

    const dlUrl = URL.createObjectURL(jpgBlob);
    const a = document.createElement("a");
    a.href = dlUrl;
    a.download = nombreArchivo.endsWith(".jpg")
      ? nombreArchivo
      : `${nombreArchivo}.jpg`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(dlUrl);
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}
