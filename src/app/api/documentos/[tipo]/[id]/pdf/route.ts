import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { obtenerClienteSupabaseAdmin } from "@/server/db/supabase-admin";
import { crearClienteSupabaseServer } from "@/server/db/supabase-server";
import { requerirSesion } from "@/server/security/sesion-actual";
import { UuidSchema } from "@/lib/validaciones/comunes";
import { verificarTokenPdfTemporal } from "@/lib/pdf-token";
import { fallo } from "@/lib/resultado";
import { generarPdfDocumentoBinario } from "@/lib/pdf-documentos";

const TipoDocRutaSchema = z.enum([
  "proforma",
  "pedido",
  "factura",
  "boleta",
  "nota_credito",
  "guia",
]);

function escapeHtml(val: unknown): string {
  return String(val ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function fmtMoney(n: unknown, prefix = ""): string {
  const num = Number(n ?? 0);
  return `${prefix}${num.toFixed(2)}`;
}

export async function GET(
  request: NextRequest,
  context: { params: Promise<{ tipo: string; id: string }> }
) {
  const { tipo: rawTipo, id: rawId } = await context.params;
  const validTipo = TipoDocRutaSchema.safeParse(rawTipo.toLowerCase());
  const validId = UuidSchema.safeParse(rawId);

  if (!validTipo.success || !validId.success) {
    return NextResponse.json(
      fallo({
        codigo: "VALIDACION_FALLIDA",
        mensajeUsuario: "Tipo o identificador de documento invalido.",
        reintentable: false,
      }),
      { status: 400 }
    );
  }

  const tipoDoc = validTipo.data;
  const docId = validId.data;
  const tokenParam = request.nextUrl.searchParams.get("token");
  const tokenValido = verificarTokenPdfTemporal(tipoDoc, docId, tokenParam);

  let sesion: Awaited<ReturnType<typeof requerirSesion>> extends infer R
    ? R extends { ok: true; datos: infer D }
      ? D | null
      : null
    : null = null;

  if (!tokenValido) {
    const sesionRes = await requerirSesion([
      "ADMIN",
      "VENDEDOR",
      "ALMACENERO",
      "CAJA_CREDITOS",
      "CLIENTE",
    ]);
    if (!sesionRes.ok) {
      return NextResponse.json(sesionRes, {
        status: sesionRes.error.codigo === "NO_AUTENTICADO" ? 401 : 403,
      });
    }
    sesion = sesionRes.datos;
  }

  const esTicket =
    request.nextUrl.searchParams.get("formato")?.toLowerCase() === "ticket";
  const quiereDescargaBinaria =
    request.nextUrl.searchParams.get("download") === "1" ||
    request.nextUrl.searchParams.get("pdf") === "1" ||
    request.headers.get("accept")?.includes("application/pdf") === true;

  const supabase = tokenValido
    ? obtenerClienteSupabaseAdmin()
    : await crearClienteSupabaseServer();

  let titulo = "DOCUMENTO COMERCIAL";
  let numeroDoc = "";
  let fechaEmision = "";
  let moneda = "USD";
  let condicion = "CONTADO";
  let esFob = false;
  let empresaId = "";
  let almacenId = "";
  let clienteId = "";
  let subtotalUsd = 0;
  let igvUsd = 0;
  let totalUsd = 0;
  let subtotalPen = 0;
  let igvPen = 0;
  let totalPen = 0;
  let tcTienda = 3.52;
  let pesoTotalKg = 0;
  let observacion = "";
  let extraHtml = "";
  const extraLineasPdf: string[] = [];
  let lineas: Array<{
    codigo: string;
    descripcion: string;
    cantidad: number;
    unidad: string;
    pu: number;
    total: number;
  }> = [];

  if (tipoDoc === "proforma" || tipoDoc === "pedido") {
    const { data: ped, error } = await supabase
      .from("v_pedidos_operativos")
      .select(
        "id, numero_pedido, empresa_id, almacen_id, cliente_id, tipo, estado, fecha_emision, condicion_venta, moneda_facturacion, es_exportacion_fob, tc_tienda_aplicado, peso_total_kg, subtotal_usd, igv_usd, total_usd, subtotal_pen, igv_pen, total_pen, punto_entrega_direccion, receptor_nombre, receptor_dni, observaciones_despacho_pago"
      )
      .eq("id", docId)
      .maybeSingle();

    if (error || !ped) {
      return NextResponse.json(
        fallo({
          codigo: "NO_AUTORIZADO",
          mensajeUsuario: "Documento no encontrado o sin acceso.",
          reintentable: false,
        }),
        { status: 404 }
      );
    }

    if (
      sesion?.rol === "CLIENTE" &&
      ped.cliente_id !== sesion.perfil.cliente_id
    ) {
      return NextResponse.json(
        fallo({
          codigo: "NO_AUTORIZADO",
          mensajeUsuario: "No autorizado para acceder a este documento.",
          reintentable: false,
        }),
        { status: 403 }
      );
    }

    titulo =
      ped.tipo === "PROFORMA"
        ? "PROFORMA COMERCIAL"
        : ped.tipo === "SEPARACION"
          ? "CONSTANCIA DE SEPARACION"
          : "PEDIDO COMERCIAL";
    numeroDoc = `N° ${ped.numero_pedido}`;
    fechaEmision = String(ped.fecha_emision ?? "");
    moneda = String(ped.moneda_facturacion ?? "USD");
    condicion = String(ped.condicion_venta ?? "CONTADO");
    esFob = Boolean(ped.es_exportacion_fob);
    empresaId = ped.empresa_id as string;
    almacenId = ped.almacen_id as string;
    clienteId = ped.cliente_id as string;
    subtotalUsd = Number(ped.subtotal_usd ?? 0);
    igvUsd = Number(ped.igv_usd ?? 0);
    totalUsd = Number(ped.total_usd ?? 0);
    subtotalPen = Number(ped.subtotal_pen ?? 0);
    igvPen = Number(ped.igv_pen ?? 0);
    totalPen = Number(ped.total_pen ?? 0);
    tcTienda = Number(ped.tc_tienda_aplicado ?? 3.52);
    pesoTotalKg = Number(ped.peso_total_kg ?? 0);
    observacion = String(ped.observaciones_despacho_pago ?? "");

    if (ped.punto_entrega_direccion || ped.receptor_nombre) {
      extraHtml = `<p><strong>Entrega:</strong> ${escapeHtml(ped.punto_entrega_direccion ?? "-")} | <strong>Receptor:</strong> ${escapeHtml(ped.receptor_nombre ?? "-")} ${ped.receptor_dni ? `(${escapeHtml(ped.receptor_dni)})` : ""}</p>`;
      extraLineasPdf.push(
        `Entrega: ${ped.punto_entrega_direccion ?? "-"} | Receptor: ${ped.receptor_nombre ?? "-"} ${ped.receptor_dni ? `(${ped.receptor_dni})` : ""}`
      );
    }

    const { data: itemsRaw } = await supabase
      .from("v_pedido_items_operativos")
      .select(
        "numero_linea, producto_id, cantidad, pu_usd_con_igv, total_linea_usd, pu_pen_con_igv, total_linea_pen"
      )
      .eq("pedido_id", docId)
      .order("numero_linea", { ascending: true });

    const prodIds = Array.from(
      new Set((itemsRaw ?? []).map((i) => i.producto_id as string))
    );
    const { data: prods } =
      prodIds.length > 0
        ? await supabase
            .from("productos")
            .select("id, codigo, descripcion, unidad_medida_sunat")
            .in("id", prodIds)
        : { data: [] };
    const mapProd = new Map(
      (prods ?? []).map((p) => [
        p.id as string,
        {
          codigo: p.codigo as string,
          descripcion: p.descripcion as string,
          unidad: p.unidad_medida_sunat as string,
        },
      ])
    );

    lineas = (itemsRaw ?? []).map((it) => {
      const p = mapProd.get(it.producto_id as string);
      return {
        codigo: p?.codigo ?? "",
        descripcion: p?.descripcion ?? "",
        cantidad: Number(it.cantidad),
        unidad: p?.unidad ?? "NIU",
        pu: Number(
          moneda === "PEN" ? it.pu_pen_con_igv : it.pu_usd_con_igv
        ),
        total: Number(
          moneda === "PEN" ? it.total_linea_pen : it.total_linea_usd
        ),
      };
    });
  } else if (
    tipoDoc === "factura" ||
    tipoDoc === "boleta" ||
    tipoDoc === "nota_credito"
  ) {
    const { data: comp, error } = await supabase
      .from("comprobantes")
      .select(
        "id, empresa_id, almacen_id, cliente_id, tipo, serie, correlativo, numero_formateado, fecha_emision, fecha_vencimiento, moneda, condicion_venta, tc_tienda, subtotal_usd, igv_usd, total_usd, subtotal_pen, igv_pen, total_pen, estado_tributario, hash_cpe, motivo_nota_o_anulacion"
      )
      .eq("id", docId)
      .maybeSingle();

    if (error || !comp) {
      return NextResponse.json(
        fallo({
          codigo: "NO_AUTORIZADO",
          mensajeUsuario: "Comprobante no encontrado o sin acceso.",
          reintentable: false,
        }),
        { status: 404 }
      );
    }

    if (
      sesion?.rol === "CLIENTE" &&
      comp.cliente_id !== sesion.perfil.cliente_id
    ) {
      return NextResponse.json(
        fallo({
          codigo: "NO_AUTORIZADO",
          mensajeUsuario: "No autorizado para acceder a este comprobante.",
          reintentable: false,
        }),
        { status: 403 }
      );
    }

    titulo =
      comp.tipo === "FACTURA"
        ? "FACTURA ELECTRONICA"
        : comp.tipo === "BOLETA"
          ? "BOLETA DE VENTA ELECTRONICA"
          : "NOTA DE CREDITO ELECTRONICA";
    numeroDoc = String(comp.numero_formateado ?? `${comp.serie}-${comp.correlativo}`);
    fechaEmision = String(comp.fecha_emision ?? "");
    moneda = String(comp.moneda ?? "USD");
    condicion = String(comp.condicion_venta ?? "CONTADO");
    empresaId = comp.empresa_id as string;
    almacenId = comp.almacen_id as string;
    clienteId = comp.cliente_id as string;
    subtotalUsd = Number(comp.subtotal_usd ?? 0);
    igvUsd = Number(comp.igv_usd ?? 0);
    totalUsd = Number(comp.total_usd ?? 0);
    subtotalPen = Number(comp.subtotal_pen ?? 0);
    igvPen = Number(comp.igv_pen ?? 0);
    totalPen = Number(comp.total_pen ?? 0);
    tcTienda = Number(comp.tc_tienda ?? 3.52);
    observacion = String(comp.motivo_nota_o_anulacion ?? "");
    esFob = igvUsd === 0 && subtotalUsd > 0;
    extraHtml = `<p><strong>Estado SUNAT:</strong> ${escapeHtml(comp.estado_tributario)} | <strong>Vencimiento:</strong> ${escapeHtml(comp.fecha_vencimiento)}${comp.hash_cpe ? ` | <strong>Hash CPE:</strong> ${escapeHtml(comp.hash_cpe)}` : ""}</p>`;
    extraLineasPdf.push(
      `Estado SUNAT: ${comp.estado_tributario} | Vencimiento: ${comp.fecha_vencimiento}${comp.hash_cpe ? ` | Hash CPE: ${comp.hash_cpe}` : ""}`
    );

    const { data: compItems } = await supabase
      .from("comprobante_items")
      .select(
        "numero_linea, codigo_producto, descripcion_impresa, unidad_medida, cantidad, precio_unitario_con_igv, total_linea"
      )
      .eq("comprobante_id", docId)
      .order("numero_linea", { ascending: true });

    lineas = (compItems ?? []).map((it) => ({
      codigo: String(it.codigo_producto ?? ""),
      descripcion: String(it.descripcion_impresa ?? ""),
      cantidad: Number(it.cantidad),
      unidad: String(it.unidad_medida ?? "NIU"),
      pu: Number(it.precio_unitario_con_igv),
      total: Number(it.total_linea),
    }));
  } else {
    // guia
    const { data: guia, error } = await supabase
      .from("guias_remision")
      .select("*")
      .eq("id", docId)
      .maybeSingle();

    if (error || !guia) {
      return NextResponse.json(
        fallo({
          codigo: "NO_AUTORIZADO",
          mensajeUsuario: "Guia de remision no encontrada o sin acceso.",
          reintentable: false,
        }),
        { status: 404 }
      );
    }

    if (sesion?.rol === "CLIENTE") {
      let pertenece = false;
      if (guia.pedido_id) {
        const { data: pedOwn } = await supabase
          .from("v_pedidos_operativos")
          .select("cliente_id")
          .eq("id", guia.pedido_id as string)
          .maybeSingle();
        if (pedOwn?.cliente_id === sesion.perfil.cliente_id) pertenece = true;
      }
      if (!pertenece && guia.comprobante_id) {
        const { data: compOwn } = await supabase
          .from("comprobantes")
          .select("cliente_id")
          .eq("id", guia.comprobante_id as string)
          .maybeSingle();
        if (compOwn?.cliente_id === sesion.perfil.cliente_id) pertenece = true;
      }
      if (!pertenece) {
        return NextResponse.json(
          fallo({
            codigo: "NO_AUTORIZADO",
            mensajeUsuario: "No autorizado para acceder a esta guia.",
            reintentable: false,
          }),
          { status: 403 }
        );
      }
    }

    titulo = guia.es_electronica
      ? "GUIA DE REMISION ELECTRONICA - REMITENTE"
      : "GUIA DE REMISION REMITENTE";
    numeroDoc = `${guia.serie}-${guia.correlativo}`;
    fechaEmision = String(guia.fecha_emision ?? "");
    empresaId = guia.empresa_id as string;
    almacenId = guia.almacen_origen_id as string;
    pesoTotalKg = Number(guia.peso_bruto_total_kg ?? 0);

    const modalidadLabel =
      guia.modalidad_transporte === "01"
        ? "Transporte Publico (01)"
        : "Transporte Privado (02)";

    extraHtml = `
      <p><strong>Modalidad de Traslado:</strong> ${escapeHtml(modalidadLabel)}</p>
      <p><strong>Inicio Traslado:</strong> ${escapeHtml(guia.fecha_inicio_traslado)} | <strong>Bultos:</strong> ${escapeHtml(guia.numero_bultos)} | <strong>Peso Total:</strong> ${pesoTotalKg.toFixed(2)} kg</p>
      <p><strong>Partida (${escapeHtml(guia.punto_partida_ubigeo)}):</strong> ${escapeHtml(guia.punto_partida_direccion)}</p>
      <p><strong>Llegada (${escapeHtml(guia.punto_llegada_ubigeo)}):</strong> ${escapeHtml(guia.punto_llegada_direccion)}</p>
      <p><strong>Receptor:</strong> ${escapeHtml(guia.receptor_nombre ?? "-")} ${guia.receptor_dni ? `(DNI: ${escapeHtml(guia.receptor_dni)})` : ""}</p>
    `;
    extraLineasPdf.push(
      `Modalidad: ${modalidadLabel}`,
      `Inicio Traslado: ${guia.fecha_inicio_traslado} | Bultos: ${guia.numero_bultos} | Peso: ${pesoTotalKg.toFixed(2)} kg`,
      `Partida (${guia.punto_partida_ubigeo}): ${guia.punto_partida_direccion}`,
      `Llegada (${guia.punto_llegada_ubigeo}): ${guia.punto_llegada_direccion}`,
      `Receptor: ${guia.receptor_nombre ?? "-"} ${guia.receptor_dni ? `(DNI: ${guia.receptor_dni})` : ""}`
    );

    if (guia.pedido_id) {
      const { data: pedGuia } = await supabase
        .from("v_pedidos_operativos")
        .select("cliente_id")
        .eq("id", guia.pedido_id as string)
        .maybeSingle();
      if (pedGuia?.cliente_id) clienteId = pedGuia.cliente_id as string;

      const { data: itemsRaw } = await supabase
        .from("v_pedido_items_operativos")
        .select("producto_id, cantidad, pu_usd_con_igv, total_linea_usd")
        .eq("pedido_id", guia.pedido_id as string)
        .order("numero_linea", { ascending: true });

      const prodIds = Array.from(
        new Set((itemsRaw ?? []).map((i) => i.producto_id as string))
      );
      const { data: prods } =
        prodIds.length > 0
          ? await supabase
              .from("productos")
              .select("id, codigo, descripcion, unidad_medida_sunat")
              .in("id", prodIds)
          : { data: [] };
      const mapProd = new Map(
        (prods ?? []).map((p) => [
          p.id as string,
          {
            codigo: p.codigo as string,
            descripcion: p.descripcion as string,
            unidad: p.unidad_medida_sunat as string,
          },
        ])
      );

      lineas = (itemsRaw ?? []).map((it) => {
        const p = mapProd.get(it.producto_id as string);
        return {
          codigo: p?.codigo ?? "",
          descripcion: p?.descripcion ?? "",
          cantidad: Number(it.cantidad),
          unidad: p?.unidad ?? "NIU",
          pu: Number(it.pu_usd_con_igv),
          total: Number(it.total_linea_usd),
        };
      });
    }
  }

  const [empRes, almRes, cliRes] = await Promise.all([
    empresaId
      ? supabase
          .from("empresas")
          .select("ruc, razon_social, nombre_comercial, direccion_fiscal")
          .eq("id", empresaId)
          .maybeSingle()
      : Promise.resolve({ data: null }),
    almacenId
      ? supabase
          .from("locales_almacenes")
          .select("nombre, codigo_tienda, direccion")
          .eq("id", almacenId)
          .maybeSingle()
      : Promise.resolve({ data: null }),
    clienteId
      ? supabase
          .from("clientes")
          .select("tipo_documento, numero_documento, razon_social, direccion_fiscal")
          .eq("id", clienteId)
          .maybeSingle()
      : Promise.resolve({ data: null }),
  ]);

  const emp = empRes.data;
  const alm = almRes.data;
  const cli = cliRes.data;
  const simbolo = moneda === "PEN" ? "S/ " : "US$ ";
  const fechaFormateada = fechaEmision.slice(0, 19).replace("T", " ");

  if (quiereDescargaBinaria) {
    const pdfBytes = await generarPdfDocumentoBinario({
      tipoDoc,
      esTicket,
      titulo,
      numeroDoc,
      fechaFormateada,
      empresa: {
        razonSocial: emp?.razon_social ?? "FERREMAX INDUSTRIAL S.A.C.",
        ruc: emp?.ruc ?? "20604589123",
        direccion: emp?.direccion_fiscal ?? "",
        sede: alm
          ? `${alm.nombre}${alm.codigo_tienda ? ` (${alm.codigo_tienda})` : ""}`
          : "",
      },
      cliente: cli
        ? {
            razonSocial: cli.razon_social,
            tipoDocumento: cli.tipo_documento,
            numeroDocumento: cli.numero_documento,
            direccion: cli.direccion_fiscal,
          }
        : null,
      condicion,
      moneda,
      tcTienda,
      pesoTotalKg,
      extraLineas: extraLineasPdf,
      observacion,
      lineas,
      esFob,
      subtotalUsd,
      igvUsd,
      totalUsd,
      subtotalPen,
      igvPen,
      totalPen,
    });

    const slugNumero = numeroDoc
      .replace(/[^A-Za-z0-9_-]+/g, "-")
      .replace(/^-+|-+$/g, "");
    const filename = `${tipoDoc}-${slugNumero || docId}${esTicket ? "-ticket" : ""}.pdf`;

    return new NextResponse(Buffer.from(pdfBytes), {
      status: 200,
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition": `attachment; filename="${filename}"`,
        "Cache-Control": "no-store",
      },
    });
  }

  const filasHtml = esTicket
    ? lineas
        .map(
          (l) => `
      <tr>
        <td class="ticket-desc">
          <div class="ticket-cod">${escapeHtml(l.codigo)}</div>
          <div>${escapeHtml(l.descripcion)}</div>
          <div class="ticket-sub">${l.cantidad} ${escapeHtml(l.unidad)} x ${fmtMoney(l.pu, simbolo)}</div>
        </td>
        <td class="num ticket-total">${fmtMoney(l.total, simbolo)}</td>
      </tr>`
        )
        .join("")
    : lineas
        .map(
          (l, i) => `
      <tr>
        <td class="num">${i + 1}</td>
        <td>${escapeHtml(l.codigo)}</td>
        <td>${escapeHtml(l.descripcion)}</td>
        <td class="num">${l.cantidad} ${escapeHtml(l.unidad)}</td>
        <td class="num">${fmtMoney(l.pu, simbolo)}</td>
        <td class="num">${fmtMoney(l.total, simbolo)}</td>
      </tr>`
        )
        .join("");

  const downloadUrl = `/api/documentos/${tipoDoc}/${docId}/pdf?formato=${esTicket ? "ticket" : "a4"}&download=1`;

  const html = `<!DOCTYPE html>
<html lang="es">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>${escapeHtml(titulo)} ${escapeHtml(numeroDoc)}</title>
  <style>
    @page { size: ${esTicket ? "80mm auto" : "A4 portrait"}; margin: ${esTicket ? "3mm" : "12mm"}; }
    * { box-sizing: border-box; }
    html, body {
      width: 100%;
      overflow-x: hidden;
    }
    body {
      font-family: ui-sans-serif, system-ui, -apple-system, Segoe UI, Roboto, sans-serif;
      color: #0f172a;
      margin: 0;
      padding: ${esTicket ? "8px 4px" : "20px"};
      font-size: ${esTicket ? "11px" : "12px"};
      line-height: 1.4;
      background: #f8fafc;
    }
    .sheet {
      width: 100%;
      max-width: ${esTicket ? "min(80mm, 100%)" : "190mm"};
      margin: 0 auto;
      background: #ffffff;
      padding: ${esTicket ? "10px" : "20px"};
      border: 1px solid #e2e8f0;
      overflow-wrap: anywhere;
      word-break: break-word;
    }
    .toolbar {
      width: 100%;
      max-width: ${esTicket ? "min(80mm, 100%)" : "190mm"};
      margin: 0 auto 10px;
      display: flex;
      flex-wrap: wrap;
      gap: 8px;
      justify-content: flex-end;
    }
    .btn {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      background: #0f172a;
      color: #fff;
      border: 0;
      padding: 8px 12px;
      border-radius: 6px;
      font-size: 12px;
      font-weight: 600;
      text-decoration: none;
      cursor: pointer;
    }
    .btn-primary {
      background: #0f766e;
    }
    .header {
      display: flex;
      flex-direction: ${esTicket ? "column" : "row"};
      justify-content: space-between;
      gap: 10px;
      border-bottom: 2px solid #0f172a;
      padding-bottom: 10px;
      margin-bottom: 10px;
    }
    .doc-box {
      border: 1.5px solid #0f172a;
      padding: 8px 10px;
      text-align: center;
      width: ${esTicket ? "100%" : "auto"};
      min-width: ${esTicket ? "0" : "220px"};
    }
    .doc-box h2 { margin: 0 0 4px; font-size: ${esTicket ? "12px" : "14px"}; }
    .doc-box .num-doc { font-size: ${esTicket ? "14px" : "16px"}; font-weight: 700; }
    .meta { margin-bottom: 10px; }
    .meta p { margin: 3px 0; }
    table {
      width: 100%;
      border-collapse: collapse;
      margin-top: 8px;
      ${esTicket ? "table-layout: fixed;" : ""}
    }
    th, td {
      border-bottom: 1px solid #cbd5e1;
      padding: ${esTicket ? "5px 3px" : "6px 4px"};
      text-align: left;
      vertical-align: top;
    }
    th { background: #f1f5f9; font-weight: 700; font-size: ${esTicket ? "10px" : "11px"}; }
    .num { text-align: right; white-space: nowrap; }
    .ticket-desc { width: 72%; font-size: 10px; overflow-wrap: anywhere; }
    .ticket-cod { font-weight: 700; color: #0f766e; }
    .ticket-sub { font-size: 9.5px; color: #475569; margin-top: 1px; }
    .ticket-total { width: 28%; font-size: 10.5px; font-weight: 700; }
    .totales {
      margin-top: 10px;
      margin-left: auto;
      width: ${esTicket ? "100%" : "280px"};
      border-top: 1.5px solid #0f172a;
      padding-top: 8px;
    }
    .totales-row { display: flex; justify-content: space-between; margin: 3px 0; }
    .totales-row.total { font-weight: 700; font-size: ${esTicket ? "13px" : "14px"}; border-top: 1px solid #cbd5e1; padding-top: 4px; }
    @media print {
      body { background: #fff; padding: 0; }
      .toolbar { display: none; }
      .sheet { border: 0; padding: 0; max-width: 100%; }
    }
  </style>
</head>
<body>
  <div class="toolbar">
    <a class="btn btn-primary" href="${escapeHtml(downloadUrl)}">Descargar PDF</a>
    <button class="btn" onclick="window.print()">Imprimir</button>
  </div>
  <div class="sheet">
    <div class="header">
      <div>
        <h1 style="margin:0 0 4px;font-size:${esTicket ? "13px" : "17px"};">${escapeHtml(emp?.razon_social ?? "FERREMAX INDUSTRIAL S.A.C.")}</h1>
        <div>RUC: ${escapeHtml(emp?.ruc ?? "20604589123")}</div>
        <div>${escapeHtml(emp?.direccion_fiscal ?? "")}</div>
        <div>Sede: ${escapeHtml(alm?.nombre ?? "")} ${alm?.codigo_tienda ? `(${escapeHtml(alm.codigo_tienda)})` : ""}</div>
      </div>
      <div class="doc-box">
        <h2>${escapeHtml(titulo)}</h2>
        <div class="num-doc">${escapeHtml(numeroDoc)}</div>
        <div>Fecha: ${escapeHtml(fechaFormateada)}</div>
      </div>
    </div>

    <div class="meta">
      ${cli ? `<p><strong>Cliente:</strong> ${escapeHtml(cli.razon_social)} (${escapeHtml(cli.tipo_documento)} ${escapeHtml(cli.numero_documento)})</p><p><strong>Direccion Fiscal:</strong> ${escapeHtml(cli.direccion_fiscal)}</p>` : ""}
      <p><strong>Condicion:</strong> ${escapeHtml(condicion)} | <strong>Moneda:</strong> ${escapeHtml(moneda)} | <strong>T.C. Tienda:</strong> ${tcTienda.toFixed(4)}${pesoTotalKg > 0 ? ` | <strong>Peso:</strong> ${pesoTotalKg.toFixed(2)} kg` : ""}</p>
      ${extraHtml}
      ${observacion ? `<p><strong>Obs.:</strong> ${escapeHtml(observacion)}</p>` : ""}
    </div>

    <table>
      <thead>
        ${
          esTicket
            ? `<tr>
          <th class="ticket-desc">Item</th>
          <th class="num ticket-total">Total</th>
        </tr>`
            : `<tr>
          <th class="num">#</th>
          <th>Codigo</th>
          <th>Descripcion</th>
          <th class="num">Cant.</th>
          <th class="num">P.U.</th>
          <th class="num">Total</th>
        </tr>`
        }
      </thead>
      <tbody>
        ${filasHtml}
      </tbody>
    </table>

    ${
      tipoDoc !== "guia"
        ? `
    <div class="totales">
      <div class="totales-row"><span>Op. Gravada (${escapeHtml(moneda)}):</span><span>${fmtMoney(moneda === "PEN" ? subtotalPen : subtotalUsd, simbolo)}</span></div>
      <div class="totales-row"><span>IGV ${esFob ? "0% (FOB)" : "18%"} (${escapeHtml(moneda)}):</span><span>${fmtMoney(moneda === "PEN" ? igvPen : igvUsd, simbolo)}</span></div>
      <div class="totales-row total"><span>TOTAL (${escapeHtml(moneda)}):</span><span>${fmtMoney(moneda === "PEN" ? totalPen : totalUsd, simbolo)}</span></div>
      <div class="totales-row" style="font-size:11px;color:#475569;"><span>Ref. ${moneda === "PEN" ? "USD" : "PEN"}:</span><span>${moneda === "PEN" ? fmtMoney(totalUsd, "US$ ") : fmtMoney(totalPen, "S/ ")}</span></div>
    </div>`
        : ""
    }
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
