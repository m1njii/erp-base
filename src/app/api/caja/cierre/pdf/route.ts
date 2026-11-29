import { NextRequest, NextResponse } from "next/server";
import { PDFDocument, StandardFonts, rgb } from "pdf-lib";
import { crearClienteSupabaseServer } from "@/server/db/supabase-server";
import { requerirSesion } from "@/server/security/sesion-actual";
import { UuidSchema } from "@/lib/validaciones/comunes";
import { obtenerResumenCierreCajaAction } from "@/features/caja-tc/actions";
import { fallo } from "@/lib/resultado";

function escapeHtml(val: unknown): string {
  return String(val ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function sanitizarWinAnsi(t: string): string {
  return t
    .normalize("NFC")
    .replace(/[^\x20-\x7E\xA0-\xFF]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export async function GET(request: NextRequest) {
  const sesionRes = await requerirSesion(["ADMIN", "CAJA_CREDITOS"]);
  if (!sesionRes.ok) {
    return NextResponse.json(sesionRes, {
      status: sesionRes.error.codigo === "NO_AUTENTICADO" ? 401 : 403,
    });
  }

  const sp = request.nextUrl.searchParams;
  const rawAlmacenId =
    sp.get("almacenId") ?? sesionRes.datos.almacenActivoId ?? "";
  const validAlm = UuidSchema.safeParse(rawAlmacenId);
  if (!validAlm.success) {
    return NextResponse.json(
      fallo({
        codigo: "VALIDACION_FALLIDA",
        mensajeUsuario: "Almacen invalido para emitir reporte de cierre.",
        reintentable: false,
      }),
      { status: 400 }
    );
  }

  const fechaParam = sp.get("fecha") ?? undefined;
  const resumenRes = await obtenerResumenCierreCajaAction(
    validAlm.data,
    fechaParam
  );
  if (!resumenRes.ok) {
    return NextResponse.json(resumenRes, { status: 400 });
  }

  const r = resumenRes.datos;
  const supabase = await crearClienteSupabaseServer();
  const { data: alm } = await supabase
    .from("locales_almacenes")
    .select("codigo_tienda, nombre, direccion, empresa_id")
    .eq("id", validAlm.data)
    .maybeSingle();

  const { data: emp } = alm?.empresa_id
    ? await supabase
        .from("empresas")
        .select("razon_social, ruc")
        .eq("id", alm.empresa_id as string)
        .maybeSingle()
    : { data: null };

  const fisicoPen = r.efectivoFisicoPenGuardado ?? r.esperadoEfectivoPen;
  const fisicoUsd = r.efectivoFisicoUsdGuardado ?? r.esperadoEfectivoUsd;
  const difPen =
    r.diferenciaPenGuardada ??
    Number((fisicoPen - r.esperadoEfectivoPen).toFixed(2));
  const difUsd =
    r.diferenciaUsdGuardada ??
    Number((fisicoUsd - r.esperadoEfectivoUsd).toFixed(2));

  const download = sp.get("download") === "1" || sp.get("pdf") === "1";

  if (download) {
    const pdf = await PDFDocument.create();
    const page = pdf.addPage([595.28, 841.89]);
    const fontReg = await pdf.embedFont(StandardFonts.Helvetica);
    const fontBold = await pdf.embedFont(StandardFonts.HelveticaBold);

    let y = 795;
    const draw = (
      txt: string,
      size = 10,
      bold = false,
      x = 42,
      color = rgb(0.06, 0.09, 0.16)
    ) => {
      page.drawText(sanitizarWinAnsi(txt), {
        x,
        y,
        size,
        font: bold ? fontBold : fontReg,
        color,
      });
    };

    draw(String(emp?.razon_social ?? "FERREMAX INDUSTRIAL"), 14, true);
    y -= 16;
    draw(
      `RUC: ${emp?.ruc ?? "-"} | Sede: ${alm?.codigo_tienda ?? ""} ${alm?.nombre ?? ""}`,
      10,
      false,
      42,
      rgb(0.28, 0.34, 0.42)
    );
    y -= 24;
    draw(`ARQUEO Y CIERRE DE CAJA DIARIO (${r.fecha})`, 13, true);
    y -= 16;
    draw(
      `Estado de caja: ${r.cajaEstado} | Responsable: ${sesionRes.datos.perfil.nombres_completos}`,
      9.5
    );
    y -= 22;

    const filas: Array<[string, string, string]> = [
      ["Concepto", "Soles (PEN)", "Dolares (USD)"],
      ["Fondo Apertura Inicial", `S/ ${r.aperturaPen.toFixed(2)}`, `US$ ${r.aperturaUsd.toFixed(2)}`],
      ["Contado Efectivo (Ventas + Abonos)", `S/ ${r.contadoEfectivoPen.toFixed(2)}`, `US$ ${r.contadoEfectivoUsd.toFixed(2)}`],
      ["Transferencia / Yape / Plin", `S/ ${r.transferenciaYapePlinPen.toFixed(2)}`, `US$ ${r.transferenciaYapePlinUsd.toFixed(2)}`],
      ["Tarjeta (POS)", `S/ ${r.tarjetaPen.toFixed(2)}`, `US$ ${r.tarjetaUsd.toFixed(2)}`],
      ["Credito Emitido del Dia (Informativo)", `S/ ${r.creditoPen.toFixed(2)}`, `US$ ${r.creditoUsd.toFixed(2)}`],
      ["Letras Cobradas", `S/ ${r.letrasCobradasPen.toFixed(2)}`, `US$ ${r.letrasCobradasUsd.toFixed(2)}`],
      ["Efectivo Esperado en Caja", `S/ ${r.esperadoEfectivoPen.toFixed(2)}`, `US$ ${r.esperadoEfectivoUsd.toFixed(2)}`],
      ["Efectivo Fisico Contado", `S/ ${fisicoPen.toFixed(2)}`, `US$ ${fisicoUsd.toFixed(2)}`],
      ["Diferencia (Sobrante / Faltante)", `S/ ${difPen.toFixed(2)}`, `US$ ${difUsd.toFixed(2)}`],
    ];

    filas.forEach(([c1, c2, c3], idx) => {
      const esCab = idx === 0;
      const esRes = idx >= 7;
      draw(c1, esCab || esRes ? 10 : 9.5, esCab || esRes, 42);
      draw(c2, esCab || esRes ? 10 : 9.5, esCab || esRes, 340);
      draw(c3, esCab || esRes ? 10 : 9.5, esCab || esRes, 455);
      y -= 18;
      if (esCab || idx === 6) {
        page.drawLine({
          start: { x: 42, y: y + 10 },
          end: { x: 550, y: y + 10 },
          thickness: 0.7,
          color: rgb(0.8, 0.84, 0.88),
        });
      }
    });

    if (r.observaciones) {
      y -= 10;
      draw(`Observaciones: ${r.observaciones}`, 9.5);
    }

    const bytes = await pdf.save();
    return new NextResponse(Buffer.from(bytes), {
      status: 200,
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition": `attachment; filename="cierre-caja-${r.fecha}.pdf"`,
        "Cache-Control": "no-store",
      },
    });
  }

  const html = `<!doctype html>
<html lang="es">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>Arqueo y Cierre de Caja ${escapeHtml(r.fecha)}</title>
  <style>
    body { font-family: system-ui, -apple-system, Segoe UI, Roboto, sans-serif; color: #0f172a; background: #f8fafc; margin: 0; padding: 24px; }
    .sheet { max-width: 780px; margin: 0 auto; background: #fff; border: 1px solid #cbd5e1; border-radius: 10px; padding: 24px; }
    .top { display: flex; justify-content: space-between; align-items: flex-start; gap: 16px; border-bottom: 2px solid #0f172a; padding-bottom: 12px; margin-bottom: 16px; }
    h1 { font-size: 18px; margin: 0 0 4px; }
    .meta { font-size: 12px; color: #475569; margin: 2px 0; }
    table { width: 100%; border-collapse: collapse; margin-top: 12px; font-size: 13px; }
    th, td { padding: 10px 8px; border-bottom: 1px solid #e2e8f0; text-align: left; }
    th.num, td.num { text-align: right; font-variant-numeric: tabular-nums; }
    tr.strong td { font-weight: 700; background: #f8fafc; }
    .actions { display: flex; gap: 10px; justify-content: flex-end; margin-bottom: 14px; }
    .btn { padding: 9px 14px; border-radius: 6px; border: 1px solid #0f172a; background: #0f172a; color: #fff; font-size: 12px; font-weight: 600; text-decoration: none; cursor: pointer; }
    .btn.sec { background: #fff; color: #0f172a; }
    @media print { .actions { display: none; } body { background: #fff; padding: 0; } .sheet { border: none; } }
  </style>
</head>
<body>
  <div class="sheet">
    <div class="actions">
      <a class="btn sec" href="?almacenId=${encodeURIComponent(validAlm.data)}&fecha=${encodeURIComponent(r.fecha)}&download=1">Descargar PDF</a>
      <button class="btn" onclick="window.print()">Imprimir Arqueo</button>
    </div>
    <div class="top">
      <div>
        <h1>${escapeHtml(emp?.razon_social ?? "FERREMAX INDUSTRIAL")}</h1>
        <p class="meta">RUC: ${escapeHtml(emp?.ruc ?? "-")} | Sede: ${escapeHtml(alm?.codigo_tienda ?? "")} ${escapeHtml(alm?.nombre ?? "")}</p>
        <p class="meta">Responsable: ${escapeHtml(sesionRes.datos.perfil.nombres_completos)}</p>
      </div>
      <div style="text-align:right">
        <p style="margin:0;font-weight:700;font-size:15px">ARQUEO DE CAJA</p>
        <p class="meta">Fecha: ${escapeHtml(r.fecha)}</p>
        <p class="meta">Estado: ${escapeHtml(r.cajaEstado)}</p>
      </div>
    </div>
    <table>
      <thead>
        <tr>
          <th>Concepto</th>
          <th class="num">Soles (PEN)</th>
          <th class="num">Dolares (USD)</th>
        </tr>
      </thead>
      <tbody>
        <tr><td>Fondo de Apertura Inicial</td><td class="num">S/ ${r.aperturaPen.toFixed(2)}</td><td class="num">US$ ${r.aperturaUsd.toFixed(2)}</td></tr>
        <tr><td>Contado Efectivo (Ventas + Abonos)</td><td class="num">S/ ${r.contadoEfectivoPen.toFixed(2)}</td><td class="num">US$ ${r.contadoEfectivoUsd.toFixed(2)}</td></tr>
        <tr><td>Transferencia / Yape / Plin</td><td class="num">S/ ${r.transferenciaYapePlinPen.toFixed(2)}</td><td class="num">US$ ${r.transferenciaYapePlinUsd.toFixed(2)}</td></tr>
        <tr><td>Tarjeta (POS)</td><td class="num">S/ ${r.tarjetaPen.toFixed(2)}</td><td class="num">US$ ${r.tarjetaUsd.toFixed(2)}</td></tr>
        <tr><td>Credito Emitido (No ingresa efectivo)</td><td class="num">S/ ${r.creditoPen.toFixed(2)}</td><td class="num">US$ ${r.creditoUsd.toFixed(2)}</td></tr>
        <tr><td>Letras Cobradas</td><td class="num">S/ ${r.letrasCobradasPen.toFixed(2)}</td><td class="num">US$ ${r.letrasCobradasUsd.toFixed(2)}</td></tr>
        <tr class="strong"><td>Efectivo Esperado en Caja</td><td class="num">S/ ${r.esperadoEfectivoPen.toFixed(2)}</td><td class="num">US$ ${r.esperadoEfectivoUsd.toFixed(2)}</td></tr>
        <tr class="strong"><td>Efectivo Fisico Contado</td><td class="num">S/ ${fisicoPen.toFixed(2)}</td><td class="num">US$ ${fisicoUsd.toFixed(2)}</td></tr>
        <tr class="strong"><td>Diferencia (Sobrante / Faltante)</td><td class="num">S/ ${difPen.toFixed(2)}</td><td class="num">US$ ${difUsd.toFixed(2)}</td></tr>
      </tbody>
    </table>
    ${r.observaciones ? `<p class="meta" style="margin-top:14px"><strong>Observaciones:</strong> ${escapeHtml(r.observaciones)}</p>` : ""}
  </div>
</body>
</html>`;

  return new NextResponse(html, {
    status: 200,
    headers: {
      "Content-Type": "text/html; charset=utf-8",
      "Cache-Control": "no-store",
    },
  });
}
