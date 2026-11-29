import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requerirSesion } from "@/server/security/sesion-actual";
import { obtenerContextoOperativo } from "@/features/caja-tc/actions";
import { calcularLineaPedido, calcularTotalesPedido } from "@/lib/calculo-fiscal";
import { generarPdfDocumentoBinario } from "@/lib/pdf-documentos";
import { fallo } from "@/lib/resultado";

const LineaBorradorPdfSchema = z.object({
  codigo: z.string().trim().min(1).max(30),
  descripcion: z.string().trim().min(1).max(300),
  unidad: z.string().trim().min(1).max(10).default("NIU"),
  cantidad: z.coerce.number().int().min(1).max(99999),
  puUsdConIgv: z.coerce.number().nonnegative(),
  pesoUnitarioKg: z.coerce.number().nonnegative().default(0),
});

const GenerarBorradorPdfSchema = z.object({
  sedeNombre: z.string().trim().max(120).optional(),
  cliente: z.object({
    razonSocial: z.string().trim().min(1).max(200),
    tipoDocumento: z.string().trim().max(20).default("RUC"),
    numeroDocumento: z.string().trim().min(1).max(20),
    direccion: z.string().trim().max(250).default("-"),
  }),
  condicion: z.enum(["CONTADO", "CREDITO"]).default("CONTADO"),
  diasVencimiento: z.coerce.number().int().min(0).max(365).default(0),
  moneda: z.enum(["USD", "PEN"]).default("USD"),
  tcTienda: z.coerce.number().positive(),
  esFob: z.boolean().default(false),
  observacion: z.string().trim().max(400).optional(),
  vendedorNombre: z.string().trim().max(120).optional(),
  lineas: z.array(LineaBorradorPdfSchema).min(1).max(100),
});

export async function POST(request: NextRequest) {
  const sesionRes = await requerirSesion([
    "ADMIN",
    "VENDEDOR",
    "CAJA_CREDITOS",
  ]);
  if (!sesionRes.ok) {
    return NextResponse.json(sesionRes, {
      status: sesionRes.error.codigo === "NO_AUTENTICADO" ? 401 : 403,
    });
  }

  let bodyRaw: unknown;
  try {
    bodyRaw = await request.json();
  } catch {
    return NextResponse.json(
      fallo({
        codigo: "VALIDACION_FALLIDA",
        mensajeUsuario: "Cuerpo JSON invalido para generar borrador PDF.",
        reintentable: false,
      }),
      { status: 400 }
    );
  }

  const parsed = GenerarBorradorPdfSchema.safeParse(bodyRaw);
  if (!parsed.success) {
    return NextResponse.json(
      fallo({
        codigo: "VALIDACION_FALLIDA",
        mensajeUsuario:
          parsed.error.issues[0]?.message ??
          "Complete cliente y al menos un producto para generar el PDF.",
        reintentable: false,
      }),
      { status: 400 }
    );
  }

  const d = parsed.data;
  const ctxRes = await obtenerContextoOperativo();
  const empresaCtx = ctxRes.ok
    ? ctxRes.datos.empresa
    : { razon_social: "EMPRESA", ruc: "-" };
  const direccionEmpresa = ctxRes.ok
    ? ctxRes.datos.almacenActivo?.direccion ?? ""
    : "";
  const sedeFallback = ctxRes.ok
    ? ctxRes.datos.almacenActivo?.nombre ?? "-"
    : "-";

  const calculos = d.lineas.map((l) =>
    calcularLineaPedido({
      cantidad: l.cantidad,
      puUsdConIgv: l.puUsdConIgv,
      tcTienda: d.tcTienda,
      pesoUnitarioKg: l.pesoUnitarioKg,
      costoUnitarioUsd: 0,
      precioListaUsd: l.puUsdConIgv,
      precioMinimoUsd: l.puUsdConIgv,
    })
  );
  const totales = calcularTotalesPedido(calculos, d.esFob);

  const fechaFormateada = new Intl.DateTimeFormat("es-PE", {
    dateStyle: "short",
    timeStyle: "short",
    timeZone: "America/Lima",
  }).format(new Date());

  const extraLineas = [
    `Documento referencial (cotizacion / borrador no guardado en sistema ni con reserva de stock)`,
    d.condicion === "CREDITO"
      ? `Condicion credito: ${d.diasVencimiento} dias`
      : "Condicion: Pago al contado",
  ];
  if (d.vendedorNombre) {
    extraLineas.push(`Asesor comercial: ${d.vendedorNombre}`);
  }

  const pdfBytes = await generarPdfDocumentoBinario({
    tipoDoc: "proforma",
    esTicket: false,
    titulo: "COTIZACION / BORRADOR",
    numeroDoc: "BORRADOR",
    fechaFormateada,
    empresa: {
      razonSocial: empresaCtx.razon_social,
      ruc: empresaCtx.ruc,
      direccion: direccionEmpresa,
      sede: d.sedeNombre || sedeFallback,
    },
    cliente: {
      razonSocial: d.cliente.razonSocial,
      tipoDocumento: d.cliente.tipoDocumento,
      numeroDocumento: d.cliente.numeroDocumento,
      direccion: d.cliente.direccion,
    },
    condicion:
      d.condicion === "CREDITO"
        ? `CREDITO ${d.diasVencimiento}D`
        : "CONTADO",
    moneda: d.moneda,
    tcTienda: d.tcTienda,
    pesoTotalKg: totales.pesoTotalKg,
    extraLineas,
    observacion: d.observacion ?? "",
    lineas: d.lineas.map((l, i) => {
      const calc = calculos[i];
      const pu = d.moneda === "PEN" ? calc.puPenConIgv : calc.puUsdConIgv;
      const tot = d.moneda === "PEN" ? calc.totalLineaPen : calc.totalLineaUsd;
      return {
        codigo: l.codigo,
        descripcion: l.descripcion,
        cantidad: l.cantidad,
        unidad: l.unidad,
        pu,
        total: tot,
      };
    }),
    esFob: d.esFob,
    subtotalUsd: totales.subtotalUsd,
    igvUsd: totales.igvUsd,
    totalUsd: totales.totalUsd,
    subtotalPen: totales.subtotalPen,
    igvPen: totales.igvPen,
    totalPen: totales.totalPen,
  });

  const stamp = new Date().toISOString().slice(0, 10);
  return new NextResponse(Buffer.from(pdfBytes), {
    status: 200,
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `attachment; filename="cotizacion-borrador-${stamp}.pdf"`,
      "Cache-Control": "no-store",
    },
  });
}
