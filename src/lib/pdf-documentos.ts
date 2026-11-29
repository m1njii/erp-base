import { PDFDocument, StandardFonts, rgb, type PDFFont } from "pdf-lib";

export interface LineaDocumentoPdf {
  codigo: string;
  descripcion: string;
  cantidad: number;
  unidad: string;
  pu: number;
  total: number;
}

export interface DatosDocumentoPdf {
  tipoDoc: "proforma" | "pedido" | "factura" | "boleta" | "nota_credito" | "guia";
  esTicket: boolean;
  titulo: string;
  numeroDoc: string;
  fechaFormateada: string;
  empresa: {
    razonSocial: string;
    ruc: string;
    direccion: string;
    sede: string;
  };
  cliente: {
    razonSocial: string;
    tipoDocumento: string;
    numeroDocumento: string;
    direccion: string;
  } | null;
  condicion: string;
  moneda: string;
  tcTienda: number;
  pesoTotalKg: number;
  extraLineas: string[];
  observacion: string;
  lineas: LineaDocumentoPdf[];
  esFob: boolean;
  subtotalUsd: number;
  igvUsd: number;
  totalUsd: number;
  subtotalPen: number;
  igvPen: number;
  totalPen: number;
}

function sanitizarWinAnsi(texto: string): string {
  return texto
    .normalize("NFC")
    .replace(/[^\x20-\x7E\xA0-\xFF]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function envolverTexto(
  texto: string,
  font: PDFFont,
  fontSize: number,
  maxWidth: number
): string[] {
  const limpio = sanitizarWinAnsi(texto);
  if (!limpio) return [""];
  const palabras = limpio.split(" ");
  const resultado: string[] = [];
  let lineaActual = "";

  for (const palabra of palabras) {
    const candidata = lineaActual ? `${lineaActual} ${palabra}` : palabra;
    if (font.widthOfTextAtSize(candidata, fontSize) <= maxWidth) {
      lineaActual = candidata;
    } else {
      if (lineaActual) {
        resultado.push(lineaActual);
      }
      if (font.widthOfTextAtSize(palabra, fontSize) <= maxWidth) {
        lineaActual = palabra;
      } else {
        let chunk = "";
        for (const ch of palabra) {
          if (font.widthOfTextAtSize(chunk + ch, fontSize) <= maxWidth) {
            chunk += ch;
          } else {
            if (chunk) resultado.push(chunk);
            chunk = ch;
          }
        }
        lineaActual = chunk;
      }
    }
  }

  if (lineaActual) {
    resultado.push(lineaActual);
  }
  return resultado.length > 0 ? resultado : [""];
}

function fmtMoney(n: number, prefix: string): string {
  return `${prefix}${Number(n || 0).toFixed(2)}`;
}

export async function generarPdfDocumentoBinario(
  datos: DatosDocumentoPdf
): Promise<Uint8Array> {
  const pdf = await PDFDocument.create();
  const fontRegular = await pdf.embedFont(StandardFonts.Helvetica);
  const fontBold = await pdf.embedFont(StandardFonts.HelveticaBold);

  const slate900 = rgb(0.059, 0.09, 0.165);
  const slate600 = rgb(0.278, 0.333, 0.412);
  const teal700 = rgb(0.059, 0.463, 0.431);
  const borderGray = rgb(0.8, 0.835, 0.882);
  const headerBg = rgb(0.945, 0.961, 0.976);

  const simbolo = datos.moneda === "PEN" ? "S/ " : "US$ ";

  if (datos.esTicket) {
    const pageWidth = 226.77; // 80mm
    const margin = 10;
    const contentWidth = pageWidth - margin * 2;

    // Precalcular altura necesaria para ticket continuo
    let estimatedHeight = 190 + datos.extraLineas.length * 11;
    for (const l of datos.lineas) {
      const descLines = envolverTexto(
        `${l.codigo} ${l.descripcion}`,
        fontRegular,
        7.5,
        contentWidth
      );
      estimatedHeight += descLines.length * 9.5 + 14;
    }
    if (datos.observacion) estimatedHeight += 24;
    if (datos.tipoDoc !== "guia") estimatedHeight += 70;
    estimatedHeight = Math.max(300, estimatedHeight + 30);

    const page = pdf.addPage([pageWidth, estimatedHeight]);
    let y = estimatedHeight - 16;

    const drawCentered = (text: string, size: number, bold = false) => {
      const f = bold ? fontBold : fontRegular;
      const lines = envolverTexto(text, f, size, contentWidth);
      for (const ln of lines) {
        const w = f.widthOfTextAtSize(ln, size);
        page.drawText(ln, {
          x: Math.max(margin, (pageWidth - w) / 2),
          y,
          size,
          font: f,
          color: slate900,
        });
        y -= size + 2.5;
      }
    };

    const drawLeft = (text: string, size: number, bold = false, color = slate900) => {
      const f = bold ? fontBold : fontRegular;
      const lines = envolverTexto(text, f, size, contentWidth);
      for (const ln of lines) {
        page.drawText(ln, { x: margin, y, size, font: f, color });
        y -= size + 2.5;
      }
    };

    drawCentered(datos.empresa.razonSocial, 9.5, true);
    drawCentered(`RUC: ${datos.empresa.ruc}`, 8);
    if (datos.empresa.sede) drawCentered(datos.empresa.sede, 7.5);
    y -= 2;
    page.drawLine({
      start: { x: margin, y },
      end: { x: pageWidth - margin, y },
      thickness: 0.8,
      color: slate900,
    });
    y -= 10;

    drawCentered(datos.titulo, 8.5, true);
    drawCentered(datos.numeroDoc, 10, true);
    drawCentered(`Fecha: ${datos.fechaFormateada}`, 7.5);
    y -= 4;

    if (datos.cliente) {
      drawLeft(
        `Cliente: ${datos.cliente.razonSocial} (${datos.cliente.tipoDocumento} ${datos.cliente.numeroDocumento})`,
        7.5
      );
      drawLeft(`Dir: ${datos.cliente.direccion}`, 7, false, slate600);
    }
    drawLeft(
      `Cond: ${datos.condicion} | Mon: ${datos.moneda} | TC: ${datos.tcTienda.toFixed(4)}`,
      7.5
    );
    for (const ex of datos.extraLineas) {
      drawLeft(ex, 7, false, slate600);
    }
    if (datos.observacion) {
      drawLeft(`Obs: ${datos.observacion}`, 7, false, slate600);
    }

    y -= 2;
    page.drawLine({
      start: { x: margin, y },
      end: { x: pageWidth - margin, y },
      thickness: 0.6,
      color: borderGray,
    });
    y -= 9;

    page.drawText("ITEM / DESCRIPCION", {
      x: margin,
      y,
      size: 7.5,
      font: fontBold,
      color: slate900,
    });
    const totHeader = "TOTAL";
    page.drawText(totHeader, {
      x: pageWidth - margin - fontBold.widthOfTextAtSize(totHeader, 7.5),
      y,
      size: 7.5,
      font: fontBold,
      color: slate900,
    });
    y -= 9;

    for (const l of datos.lineas) {
      const descLines = envolverTexto(
        `${l.codigo} - ${l.descripcion}`,
        fontRegular,
        7.5,
        contentWidth
      );
      for (const dl of descLines) {
        page.drawText(dl, {
          x: margin,
          y,
          size: 7.5,
          font: fontRegular,
          color: slate900,
        });
        y -= 9;
      }
      const qtyLine = `  ${l.cantidad} ${sanitizarWinAnsi(l.unidad)} x ${fmtMoney(l.pu, simbolo)}`;
      const totalStr = fmtMoney(l.total, simbolo);
      page.drawText(qtyLine, {
        x: margin,
        y,
        size: 7,
        font: fontRegular,
        color: slate600,
      });
      page.drawText(totalStr, {
        x: pageWidth - margin - fontBold.widthOfTextAtSize(totalStr, 7.5),
        y,
        size: 7.5,
        font: fontBold,
        color: slate900,
      });
      y -= 10;
    }

    if (datos.tipoDoc !== "guia") {
      y -= 2;
      page.drawLine({
        start: { x: margin, y },
        end: { x: pageWidth - margin, y },
        thickness: 0.8,
        color: slate900,
      });
      y -= 10;

      const drawTotalRow = (label: string, val: string, bold = false) => {
        const f = bold ? fontBold : fontRegular;
        const sz = bold ? 9 : 7.5;
        page.drawText(label, { x: margin, y, size: sz, font: f, color: slate900 });
        page.drawText(val, {
          x: pageWidth - margin - f.widthOfTextAtSize(val, sz),
          y,
          size: sz,
          font: f,
          color: slate900,
        });
        y -= sz + 3;
      };

      const subVal = datos.moneda === "PEN" ? datos.subtotalPen : datos.subtotalUsd;
      const igvVal = datos.moneda === "PEN" ? datos.igvPen : datos.igvUsd;
      const totVal = datos.moneda === "PEN" ? datos.totalPen : datos.totalUsd;
      drawTotalRow(`Op. Gravada (${datos.moneda}):`, fmtMoney(subVal, simbolo));
      drawTotalRow(
        `IGV (${datos.esFob ? "0% FOB" : "18%"}):`,
        fmtMoney(igvVal, simbolo)
      );
      drawTotalRow(`TOTAL (${datos.moneda}):`, fmtMoney(totVal, simbolo), true);
    }

    return pdf.save();
  }

  // Formato A4 (595.28 x 841.89)
  const pageWidth = 595.28;
  const pageHeight = 841.89;
  const margin = 36;
  const contentWidth = pageWidth - margin * 2;

  let page = pdf.addPage([pageWidth, pageHeight]);
  let y = pageHeight - 40;

  // Cabecera A4
  const boxW = 195;
  const boxH = 62;
  const boxX = pageWidth - margin - boxW;
  const boxY = y - boxH + 10;

  page.drawRectangle({
    x: boxX,
    y: boxY,
    width: boxW,
    height: boxH,
    borderColor: slate900,
    borderWidth: 1.4,
  });

  const empLines = envolverTexto(
    datos.empresa.razonSocial,
    fontBold,
    13,
    contentWidth - boxW - 16
  );
  let ey = y;
  for (const el of empLines) {
    page.drawText(el, { x: margin, y: ey, size: 13, font: fontBold, color: slate900 });
    ey -= 15;
  }
  page.drawText(sanitizarWinAnsi(`RUC: ${datos.empresa.ruc}`), {
    x: margin,
    y: ey,
    size: 9.5,
    font: fontRegular,
    color: slate600,
  });
  ey -= 12;
  if (datos.empresa.direccion) {
    for (const dl of envolverTexto(
      datos.empresa.direccion,
      fontRegular,
      8.5,
      contentWidth - boxW - 16
    )) {
      page.drawText(dl, { x: margin, y: ey, size: 8.5, font: fontRegular, color: slate600 });
      ey -= 11;
    }
  }
  if (datos.empresa.sede) {
    page.drawText(sanitizarWinAnsi(`Sede: ${datos.empresa.sede}`), {
      x: margin,
      y: ey,
      size: 8.5,
      font: fontRegular,
      color: slate600,
    });
    ey -= 11;
  }

  // Recuadro documento
  const drawBoxCenter = (txt: string, topY: number, size: number, bold = false) => {
    const f = bold ? fontBold : fontRegular;
    const clean = sanitizarWinAnsi(txt);
    const w = f.widthOfTextAtSize(clean, size);
    page.drawText(clean, {
      x: boxX + Math.max(6, (boxW - w) / 2),
      y: topY,
      size,
      font: f,
      color: slate900,
    });
  };
  drawBoxCenter(datos.titulo, boxY + boxH - 16, 8.5, true);
  drawBoxCenter(datos.numeroDoc, boxY + boxH - 34, 12, true);
  drawBoxCenter(`Fecha: ${datos.fechaFormateada}`, boxY + 10, 8);

  y = Math.min(ey, boxY) - 10;
  page.drawLine({
    start: { x: margin, y },
    end: { x: pageWidth - margin, y },
    thickness: 1.5,
    color: teal700,
  });
  y -= 16;

  // Bloque cliente y metadatos
  const drawMetaLine = (txt: string, bold = false) => {
    const f = bold ? fontBold : fontRegular;
    for (const ln of envolverTexto(txt, f, 9, contentWidth)) {
      page.drawText(ln, { x: margin, y, size: 9, font: f, color: slate900 });
      y -= 12.5;
    }
  };

  if (datos.cliente) {
    drawMetaLine(
      `Cliente: ${datos.cliente.razonSocial} (${datos.cliente.tipoDocumento} ${datos.cliente.numeroDocumento})`,
      true
    );
    drawMetaLine(`Direccion Fiscal: ${datos.cliente.direccion}`);
  }
  drawMetaLine(
    `Condicion: ${datos.condicion}  |  Moneda: ${datos.moneda}  |  T.C. Tienda: ${datos.tcTienda.toFixed(4)}${
      datos.pesoTotalKg > 0 ? `  |  Peso: ${datos.pesoTotalKg.toFixed(2)} kg` : ""
    }`
  );
  for (const ex of datos.extraLineas) {
    drawMetaLine(ex);
  }
  if (datos.observacion) {
    drawMetaLine(`Observaciones: ${datos.observacion}`);
  }

  y -= 6;

  // Tabla de items
  const colX = {
    num: margin + 4,
    cod: margin + 26,
    desc: margin + 92,
    cant: margin + 345,
    pu: margin + 415,
    tot: pageWidth - margin - 4,
  };

  const drawTableHeader = () => {
    page.drawRectangle({
      x: margin,
      y: y - 16,
      width: contentWidth,
      height: 18,
      color: headerBg,
      borderColor: borderGray,
      borderWidth: 0.6,
    });
    const ty = y - 11;
    page.drawText("#", { x: colX.num, y: ty, size: 8, font: fontBold, color: slate900 });
    page.drawText("CODIGO", { x: colX.cod, y: ty, size: 8, font: fontBold, color: slate900 });
    page.drawText("DESCRIPCION", { x: colX.desc, y: ty, size: 8, font: fontBold, color: slate900 });
    page.drawText("CANT.", { x: colX.cant, y: ty, size: 8, font: fontBold, color: slate900 });
    page.drawText("P.U.", { x: colX.pu, y: ty, size: 8, font: fontBold, color: slate900 });
    const hTot = "TOTAL";
    page.drawText(hTot, {
      x: colX.tot - fontBold.widthOfTextAtSize(hTot, 8),
      y: ty,
      size: 8,
      font: fontBold,
      color: slate900,
    });
    y -= 22;
  };

  drawTableHeader();

  datos.lineas.forEach((l, idx) => {
    const descWrapped = envolverTexto(l.descripcion, fontRegular, 8.5, 244);
    const rowH = Math.max(16, descWrapped.length * 11 + 4);

    if (y - rowH < 90) {
      page = pdf.addPage([pageWidth, pageHeight]);
      y = pageHeight - 40;
      drawTableHeader();
    }

    const rowY = y - 10;
    page.drawText(String(idx + 1), {
      x: colX.num,
      y: rowY,
      size: 8.5,
      font: fontRegular,
      color: slate600,
    });
    page.drawText(sanitizarWinAnsi(l.codigo), {
      x: colX.cod,
      y: rowY,
      size: 8.5,
      font: fontBold,
      color: slate900,
    });
    descWrapped.forEach((dl, di) => {
      page.drawText(dl, {
        x: colX.desc,
        y: rowY - di * 11,
        size: 8.5,
        font: fontRegular,
        color: slate900,
      });
    });

    page.drawText(sanitizarWinAnsi(`${l.cantidad} ${l.unidad}`), {
      x: colX.cant,
      y: rowY,
      size: 8.5,
      font: fontRegular,
      color: slate900,
    });
    page.drawText(fmtMoney(l.pu, simbolo), {
      x: colX.pu,
      y: rowY,
      size: 8.5,
      font: fontRegular,
      color: slate900,
    });
    const totTxt = fmtMoney(l.total, simbolo);
    page.drawText(totTxt, {
      x: colX.tot - fontBold.widthOfTextAtSize(totTxt, 8.5),
      y: rowY,
      size: 8.5,
      font: fontBold,
      color: slate900,
    });

    y -= rowH;
    page.drawLine({
      start: { x: margin, y },
      end: { x: pageWidth - margin, y },
      thickness: 0.4,
      color: borderGray,
    });
  });

  if (datos.tipoDoc !== "guia") {
    if (y < 120) {
      page = pdf.addPage([pageWidth, pageHeight]);
      y = pageHeight - 40;
    }
    y -= 14;
    const totX = pageWidth - margin - 210;
    const drawA4Total = (label: string, val: string, bold = false) => {
      const f = bold ? fontBold : fontRegular;
      const sz = bold ? 11 : 9;
      page.drawText(label, { x: totX, y, size: sz, font: f, color: slate900 });
      page.drawText(val, {
        x: pageWidth - margin - f.widthOfTextAtSize(val, sz),
        y,
        size: sz,
        font: f,
        color: bold ? teal700 : slate900,
      });
      y -= sz + 5;
    };

    const subVal = datos.moneda === "PEN" ? datos.subtotalPen : datos.subtotalUsd;
    const igvVal = datos.moneda === "PEN" ? datos.igvPen : datos.igvUsd;
    const totVal = datos.moneda === "PEN" ? datos.totalPen : datos.totalUsd;

    drawA4Total(`Op. Gravada (${datos.moneda}):`, fmtMoney(subVal, simbolo));
    drawA4Total(
      `I.G.V. (${datos.esFob ? "0% FOB" : "18%"}):`,
      fmtMoney(igvVal, simbolo)
    );
    drawA4Total(`TOTAL (${datos.moneda}):`, fmtMoney(totVal, simbolo), true);
    drawA4Total(
      `Ref. ${datos.moneda === "PEN" ? "USD" : "PEN"}:`,
      datos.moneda === "PEN"
        ? fmtMoney(datos.totalUsd, "US$ ")
        : fmtMoney(datos.totalPen, "S/ ")
    );
  }

  return pdf.save();
}
