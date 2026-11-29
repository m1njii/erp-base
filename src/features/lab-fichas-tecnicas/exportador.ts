import { CATALOGO_ICONOS } from "./presets";
import type {
  AjusteEncuadreFoto,
  FormatoExportacion,
  MarcaEmpresaConfig,
  ProductoFichaLab,
  VarianteFicha,
} from "./types";

const CANVAS_W = 1200;
const CANVAS_H = 1680;

function cargarImagen(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error("No se pudo cargar la imagen para exportar."));
    img.src = src;
  });
}

function envolverTexto(
  ctx: CanvasRenderingContext2D,
  texto: string,
  maxAncho: number
): string[] {
  const palabras = texto.trim().split(/\s+/);
  const lineas: string[] = [];
  let actual = "";

  for (const palabra of palabras) {
    const prueba = actual ? `${actual} ${palabra}` : palabra;
    if (ctx.measureText(prueba).width <= maxAncho) {
      actual = prueba;
    } else {
      if (actual) lineas.push(actual);
      actual = palabra;
    }
  }
  if (actual) lineas.push(actual);
  return lineas;
}

function dibujarImagenContenida(
  ctx: CanvasRenderingContext2D,
  img: HTMLImageElement,
  x: number,
  y: number,
  w: number,
  h: number,
  modo: "contain" | "cover",
  ajuste: AjusteEncuadreFoto = { zoom: 1, offsetX: 0, offsetY: 0 }
): void {
  const ratioImg = img.naturalWidth / Math.max(1, img.naturalHeight);
  const ratioCaja = w / Math.max(1, h);

  ctx.save();
  ctx.beginPath();
  ctx.rect(x, y, w, h);
  ctx.clip();

  let drawW = w;
  let drawH = h;
  if (modo === "contain") {
    if (ratioImg > ratioCaja) {
      drawW = w;
      drawH = w / ratioImg;
    } else {
      drawH = h;
      drawW = h * ratioImg;
    }
  } else {
    if (ratioImg > ratioCaja) {
      drawH = h;
      drawW = h * ratioImg;
    } else {
      drawW = w;
      drawH = w / ratioImg;
    }
  }

  drawW *= ajuste.zoom;
  drawH *= ajuste.zoom;

  const dx = x + (w - drawW) / 2 + (w * ajuste.offsetX) / 100;
  const dy = y + (h - drawH) / 2 + (h * ajuste.offsetY) / 100;
  ctx.drawImage(img, dx, dy, drawW, drawH);
  ctx.restore();
}

export async function renderizarFichaCanvas(
  producto: ProductoFichaLab,
  empresa: MarcaEmpresaConfig,
  variante: VarianteFicha
): Promise<HTMLCanvasElement> {
  const canvas = document.createElement("canvas");
  canvas.width = CANVAS_W;
  canvas.height = CANVAS_H;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Contexto Canvas 2D no disponible.");

  const acento = empresa.colorAcento || "#0f766e";

  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, CANVAS_W, CANVAS_H);

  // Banda superior geometrica
  ctx.fillStyle = acento;
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.lineTo(CANVAS_W, 0);
  ctx.lineTo(CANVAS_W, 66);
  ctx.lineTo(0, 40);
  ctx.closePath();
  ctx.fill();

  ctx.fillStyle = "#0f172a";
  ctx.fillRect(0, 0, CANVAS_W, 12);

  // Logo / Nombre de Fabricante (Izquierda)
  if (producto.logoFabricanteDataUrl) {
    try {
      const logoFab = await cargarImagen(producto.logoFabricanteDataUrl);
      dibujarImagenContenida(ctx, logoFab, 68, 96, 300, 96, "contain");
    } catch {
      ctx.fillStyle = "#0f172a";
      ctx.font = "900 44px system-ui, -apple-system, sans-serif";
      ctx.fillText(producto.fabricante.toUpperCase(), 68, 158);
    }
  } else {
    ctx.fillStyle = "#0f172a";
    ctx.font = "900 44px system-ui, -apple-system, sans-serif";
    ctx.fillText(producto.fabricante.toUpperCase(), 68, 152);
    ctx.fillStyle = "#64748b";
    ctx.font = "700 16px system-ui, -apple-system, sans-serif";
    ctx.fillText("FABRICANTE CERTIFICADO", 70, 180);
  }

  // Logo Corporativo (Derecha, solo si variante === 'con-logo')
  if (variante === "con-logo") {
    if (empresa.logoEmpresaDataUrl) {
      try {
        const logoEmp = await cargarImagen(empresa.logoEmpresaDataUrl);
        dibujarImagenContenida(ctx, logoEmp, CANVAS_W - 390, 92, 322, 102, "contain");
      } catch {
        dibujarBadgeEmpresa(ctx, empresa, acento);
      }
    } else {
      dibujarBadgeEmpresa(ctx, empresa, acento);
    }
  }

  // Foto del producto
  const fotoX = 64;
  const fotoY = 235;
  const fotoW = 500;
  const fotoH = 650;

  ctx.fillStyle = "#ffffff";
  ctx.strokeStyle = "#e2e8f0";
  ctx.lineWidth = 2;
  ctx.fillRect(fotoX, fotoY, fotoW, fotoH);
  ctx.strokeRect(fotoX, fotoY, fotoW, fotoH);

  if (producto.fotoProductoDataUrl) {
    try {
      const imgProd = await cargarImagen(producto.fotoProductoDataUrl);
      dibujarImagenContenida(
        ctx,
        imgProd,
        fotoX + 16,
        fotoY + 16,
        fotoW - 32,
        fotoH - 32,
        producto.fotoAjuste,
        producto.fotoAjusteDetalle
      );
    } catch {
      ctx.fillStyle = "#94a3b8";
      ctx.font = "600 24px system-ui, sans-serif";
      ctx.fillText("Sin imagen", fotoX + 180, fotoY + 320);
    }
  }

  // Info tecnica (derecha)
  const infoX = 604;
  const infoW = CANVAS_W - infoX - 64;
  let cursorY = 270;

  ctx.fillStyle = "#0f172a";
  ctx.fillRect(infoX, cursorY - 26, 178, 34);
  ctx.fillStyle = "#ffffff";
  ctx.font = "700 17px ui-monospace, monospace";
  ctx.fillText(`SKU ${producto.sku}`, infoX + 12, cursorY - 4);
  cursorY += 48;

  ctx.fillStyle = "#0f172a";
  ctx.font = "900 44px system-ui, -apple-system, sans-serif";
  const lineasModelo = envolverTexto(ctx, producto.modelo.toUpperCase(), infoW);
  for (const linea of lineasModelo.slice(0, 2)) {
    ctx.fillText(linea, infoX, cursorY);
    cursorY += 48;
  }
  cursorY += 4;

  // Banda industrial angular (esencia CorelDRAW)
  ctx.fillStyle = acento;
  ctx.beginPath();
  ctx.moveTo(infoX, cursorY);
  ctx.lineTo(infoX + infoW, cursorY);
  ctx.lineTo(infoX + infoW - 18, cursorY + 56);
  ctx.lineTo(infoX, cursorY + 56);
  ctx.closePath();
  ctx.fill();

  ctx.fillStyle = "#0f172a";
  ctx.fillRect(infoX, cursorY, 8, 56);

  ctx.fillStyle = "#ffffff";
  ctx.font = "900 23px system-ui, -apple-system, sans-serif";
  ctx.fillText(producto.especificacionPrincipal.toUpperCase(), infoX + 22, cursorY + 36);
  cursorY += 96;

  // Bullets con marcador cuadrado industrial
  ctx.font = "500 21px system-ui, -apple-system, sans-serif";
  for (const bullet of producto.bullets.slice(0, 3)) {
    if (!bullet.trim()) continue;
    ctx.fillStyle = acento;
    ctx.fillRect(infoX, cursorY - 16, 18, 18);
    ctx.fillStyle = "#ffffff";
    ctx.font = "900 14px system-ui, sans-serif";
    ctx.fillText(">", infoX + 4, cursorY - 2);

    ctx.fillStyle = "#1e293b";
    ctx.font = "500 21px system-ui, -apple-system, sans-serif";
    const lineasBullet = envolverTexto(ctx, bullet, infoW - 34);
    for (const lb of lineasBullet.slice(0, 3)) {
      ctx.fillText(lb, infoX + 28, cursorY);
      cursorY += 30;
    }
    cursorY += 12;
  }

  // Barra de iconos
  const iconosVisibles = producto.iconos.slice(0, 4);
  if (iconosVisibles.length > 0) {
    const iconY = Math.max(cursorY + 12, 748);
    const gap = 18;
    const size = 96;
    iconosVisibles.forEach((iconoId, idx) => {
      const def = CATALOGO_ICONOS.find((i) => i.id === iconoId);
      if (!def) return;
      const ix = infoX + idx * (size + gap);

      ctx.fillStyle = "#f8fafc";
      ctx.strokeStyle = acento;
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(ix + size / 2, iconY + 38, 36, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = acento;
      ctx.font = "800 20px system-ui, sans-serif";
      ctx.textAlign = "center";
      ctx.fillText(def.codigoCorto, ix + size / 2, iconY + 45);

      ctx.fillStyle = "#334155";
      ctx.font = "700 13px system-ui, sans-serif";
      const palabras = def.etiqueta.split(" ");
      ctx.fillText(palabras[0] ?? "", ix + size / 2, iconY + 96);
      if (palabras[1]) {
        ctx.fillText(palabras.slice(1).join(" "), ix + size / 2, iconY + 113);
      }
      ctx.textAlign = "left";
    });
  }

  // Tabla tecnica dinamica
  const tablaX = 64;
  const tablaY = 930;
  const tablaW = CANVAS_W - 128;
  const rowH = 66;
  const specs = producto.especificaciones.slice(0, 12);
  const filas = Math.ceil(specs.length / 2);

  ctx.fillStyle = "#0f172a";
  ctx.font = "800 20px system-ui, sans-serif";
  ctx.fillText("ESPECIFICACIONES TECNICAS", tablaX, tablaY - 16);

  for (let r = 0; r < filas; r++) {
    const ry = tablaY + r * (rowH + 10);
    const parIzq = specs[r * 2];
    const parDer = specs[r * 2 + 1];

    if (parIzq) {
      dibujarCeldaPar(ctx, tablaX, ry, (tablaW - 20) / 2, rowH, parIzq.etiqueta, parIzq.valor, acento);
    }
    if (parDer) {
      dibujarCeldaPar(
        ctx,
        tablaX + (tablaW - 20) / 2 + 20,
        ry,
        (tablaW - 20) / 2,
        rowH,
        parDer.etiqueta,
        parDer.valor,
        acento
      );
    }
  }

  // Banda inferior
  ctx.fillStyle = acento;
  ctx.beginPath();
  ctx.moveTo(0, CANVAS_H - 94);
  ctx.lineTo(CANVAS_W, CANVAS_H - 58);
  ctx.lineTo(CANVAS_W, CANVAS_H);
  ctx.lineTo(0, CANVAS_H);
  ctx.closePath();
  ctx.fill();

  ctx.fillStyle = "#ffffff";
  ctx.font = "700 20px ui-monospace, monospace";
  ctx.fillText(`CODIGO: ${producto.sku}`, 64, CANVAS_H - 28);

  if (variante === "con-logo") {
    ctx.textAlign = "right";
    ctx.font = "700 18px system-ui, sans-serif";
    ctx.fillText(
      `${empresa.nombreEmpresa} • ${empresa.subtituloEmpresa}`,
      CANVAS_W - 64,
      CANVAS_H - 28
    );
    ctx.textAlign = "left";
  }

  return canvas;
}

function dibujarBadgeEmpresa(
  ctx: CanvasRenderingContext2D,
  empresa: MarcaEmpresaConfig,
  acento: string
): void {
  const bx = CANVAS_W - 410;
  const by = 92;
  ctx.fillStyle = "#0f172a";
  ctx.fillRect(bx, by, 346, 94);
  ctx.fillStyle = acento;
  ctx.fillRect(bx, by, 10, 94);

  ctx.fillStyle = "#ffffff";
  ctx.font = "900 32px system-ui, -apple-system, sans-serif";
  ctx.fillText(empresa.nombreEmpresa.toUpperCase(), bx + 26, by + 46);

  ctx.fillStyle = "#cbd5e1";
  ctx.font = "600 15px system-ui, -apple-system, sans-serif";
  ctx.fillText(empresa.subtituloEmpresa.toUpperCase(), bx + 26, by + 74);
}

function dibujarCeldaPar(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  etiqueta: string,
  valor: string,
  acento: string
): void {
  const mitad = Math.round(w * 0.56);
  ctx.fillStyle = "#f1f5f9";
  ctx.fillRect(x, y, mitad, h);
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(x + mitad, y, w - mitad, h);

  ctx.strokeStyle = "#cbd5e1";
  ctx.lineWidth = 1.5;
  ctx.strokeRect(x, y, w, h);

  ctx.fillStyle = acento;
  ctx.font = "800 17px system-ui, -apple-system, sans-serif";
  ctx.fillText(etiqueta.toUpperCase().slice(0, 26), x + 16, y + 40);

  ctx.fillStyle = "#0f172a";
  ctx.font = "700 20px system-ui, -apple-system, sans-serif";
  ctx.textAlign = "center";
  ctx.fillText(valor.slice(0, 20), x + mitad + (w - mitad) / 2, y + 41);
  ctx.textAlign = "left";
}

function descargarBlob(blob: Blob, nombreArchivo: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = nombreArchivo;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

async function canvasABlob(canvas: HTMLCanvasElement, mime: string, quality?: number): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => {
        if (blob) resolve(blob);
        else reject(new Error("No se pudo generar el archivo de imagen."));
      },
      mime,
      quality
    );
  });
}

function construirPdfDesdeJpeg(jpegBytes: Uint8Array, widthPx: number, heightPx: number): Blob {
  const pageW = 595.28;
  const pageH = 841.89;
  const ratio = Math.min(pageW / widthPx, pageH / heightPx);
  const drawW = (widthPx * ratio).toFixed(2);
  const drawH = (heightPx * ratio).toFixed(2);
  const offsetX = ((pageW - Number(drawW)) / 2).toFixed(2);
  const offsetY = ((pageH - Number(drawH)) / 2).toFixed(2);

  const enc = new TextEncoder();
  const chunks: Uint8Array[] = [];
  const offsets: number[] = [0];
  let cursor = 0;

  const pushStr = (s: string) => {
    const b = enc.encode(s);
    chunks.push(b);
    cursor += b.length;
  };
  const pushBytes = (b: Uint8Array) => {
    chunks.push(b);
    cursor += b.length;
  };

  pushStr("%PDF-1.4\n%\xE2\xE3\xCF\xD3\n");
  offsets.push(cursor);
  pushStr("1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n");
  offsets.push(cursor);
  pushStr("2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n");
  offsets.push(cursor);
  pushStr(
    `3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${pageW} ${pageH}] /Resources << /XObject << /Im0 4 0 R >> >> /Contents 5 0 R >>\nendobj\n`
  );
  offsets.push(cursor);
  pushStr(
    `4 0 obj\n<< /Type /XObject /Subtype /Image /Width ${widthPx} /Height ${heightPx} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${jpegBytes.length} >>\nstream\n`
  );
  pushBytes(jpegBytes);
  pushStr("\nendstream\nendobj\n");

  const streamContent = `q\n${drawW} 0 0 ${drawH} ${offsetX} ${offsetY} cm\n/Im0 Do\nQ\n`;
  offsets.push(cursor);
  pushStr(
    `5 0 obj\n<< /Length ${streamContent.length} >>\nstream\n${streamContent}endstream\nendobj\n`
  );

  const xrefPos = cursor;
  pushStr(`xref\n0 ${offsets.length}\n0000000000 65535 f \n`);
  for (let i = 1; i < offsets.length; i++) {
    pushStr(`${String(offsets[i]).padStart(10, "0")} 00000 n \n`);
  }
  pushStr(
    `trailer\n<< /Size ${offsets.length} /Root 1 0 R >>\nstartxref\n${xrefPos}\n%%EOF`
  );

  return new Blob(chunks as BlobPart[], { type: "application/pdf" });
}

export async function exportarFicha(
  producto: ProductoFichaLab,
  empresa: MarcaEmpresaConfig,
  variante: VarianteFicha,
  formato: FormatoExportacion | "webp"
): Promise<void> {
  const canvas = await renderizarFichaCanvas(producto, empresa, variante);
  const sufijo = variante === "con-logo" ? "con-logo" : "sin-logo";
  const nombreBase = `${producto.sku}-${sufijo}`;

  if (formato === "png") {
    const blob = await canvasABlob(canvas, "image/png");
    descargarBlob(blob, `${nombreBase}.png`);
    return;
  }

  if (formato === "webp") {
    const blob = await canvasABlob(canvas, "image/webp", 0.9);
    descargarBlob(blob, `${nombreBase}.webp`);
    return;
  }

  const jpegBlob = await canvasABlob(canvas, "image/jpeg", 0.92);
  if (formato === "jpg") {
    descargarBlob(jpegBlob, `${nombreBase}.jpg`);
    return;
  }

  const buffer = await jpegBlob.arrayBuffer();
  const pdfBlob = construirPdfDesdeJpeg(new Uint8Array(buffer), CANVAS_W, CANVAS_H);
  descargarBlob(pdfBlob, `${nombreBase}.pdf`);
}

export async function exportarFotoProducto(
  producto: ProductoFichaLab,
  formato: "jpg" | "png" | "webp"
): Promise<void> {
  if (!producto.fotoProductoDataUrl) {
    throw new Error("No hay foto del producto cargada para exportar.");
  }
  const img = await cargarImagen(producto.fotoProductoDataUrl);
  const canvas = document.createElement("canvas");
  canvas.width = 1000;
  canvas.height = 1000;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Contexto Canvas 2D no disponible.");

  if (formato === "jpg") {
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, 1000, 1000);
  } else {
    ctx.clearRect(0, 0, 1000, 1000);
  }
  dibujarImagenContenida(
    ctx,
    img,
    40,
    40,
    920,
    920,
    producto.fotoAjuste,
    producto.fotoAjusteDetalle
  );

  const mime =
    formato === "png" ? "image/png" : formato === "webp" ? "image/webp" : "image/jpeg";
  const blob = await canvasABlob(canvas, mime, formato === "png" ? undefined : 0.9);
  descargarBlob(blob, `${producto.sku}.${formato}`);
}
