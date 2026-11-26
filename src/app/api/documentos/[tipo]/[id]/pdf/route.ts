import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { crearClienteSupabaseServer } from "@/server/db/supabase-server";
import { requerirSesion } from "@/server/security/sesion-actual";
import { UuidSchema } from "@/lib/validaciones/comunes";
import { fallo } from "@/lib/resultado";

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

  const sesion = sesionRes.datos;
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
  const esTicket =
    request.nextUrl.searchParams.get("formato")?.toLowerCase() === "ticket";

  const supabase = await crearClienteSupabaseServer();

  let titulo = "DOCUMENTO COMERCIAL";
  let numeroDoc = "";
  let fechaEmision = "";
  let moneda = "USD";
  let condicion = "CONTADO";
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
        "id, numero_pedido, empresa_id, almacen_id, cliente_id, tipo, estado, fecha_emision, condicion_venta, moneda_facturacion, tc_tienda_aplicado, peso_total_kg, subtotal_usd, igv_usd, total_usd, subtotal_pen, igv_pen, total_pen, punto_entrega_direccion, receptor_nombre, receptor_dni, observaciones_despacho_pago"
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
      sesion.rol === "CLIENTE" &&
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
      sesion.rol === "CLIENTE" &&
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
    extraHtml = `<p><strong>Estado SUNAT:</strong> ${escapeHtml(comp.estado_tributario)} | <strong>Vencimiento:</strong> ${escapeHtml(comp.fecha_vencimiento)}${comp.hash_cpe ? ` | <strong>Hash CPE:</strong> ${escapeHtml(comp.hash_cpe)}` : ""}</p>`;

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

    if (sesion.rol === "CLIENTE") {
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

    extraHtml = `
      <p><strong>Inicio Traslado:</strong> ${escapeHtml(guia.fecha_inicio_traslado)} | <strong>Bultos:</strong> ${escapeHtml(guia.numero_bultos)} | <strong>Peso Total:</strong> ${pesoTotalKg.toFixed(2)} kg</p>
      <p><strong>Partida (${escapeHtml(guia.punto_partida_ubigeo)}):</strong> ${escapeHtml(guia.punto_partida_direccion)}</p>
      <p><strong>Llegada (${escapeHtml(guia.punto_llegada_ubigeo)}):</strong> ${escapeHtml(guia.punto_llegada_direccion)}</p>
      <p><strong>Receptor:</strong> ${escapeHtml(guia.receptor_nombre ?? "-")} ${guia.receptor_dni ? `(DNI: ${escapeHtml(guia.receptor_dni)})` : ""}</p>
    `;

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

  const filasHtml = lineas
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

  const html = `<!DOCTYPE html>
<html lang="es">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>${escapeHtml(titulo)} ${escapeHtml(numeroDoc)}</title>
  <style>
    @page { size: ${esTicket ? "80mm auto" : "A4 portrait"}; margin: ${esTicket ? "4mm" : "12mm"}; }
    * { box-sizing: border-box; }
    body {
      font-family: ui-sans-serif, system-ui, -apple-system, Segoe UI, Roboto, sans-serif;
      color: #0f172a;
      margin: 0;
      padding: ${esTicket ? "8px" : "20px"};
      font-size: ${esTicket ? "11px" : "12px"};
      line-height: 1.4;
      background: #f8fafc;
    }
    .sheet {
      max-width: ${esTicket ? "76mm" : "190mm"};
      margin: 0 auto;
      background: #ffffff;
      padding: ${esTicket ? "8px" : "20px"};
      border: 1px solid #e2e8f0;
    }
    .toolbar {
      max-width: ${esTicket ? "76mm" : "190mm"};
      margin: 0 auto 12px;
      display: flex;
      gap: 8px;
      justify-content: flex-end;
    }
    .btn {
      background: #0f172a;
      color: #fff;
      border: 0;
      padding: 8px 14px;
      border-radius: 6px;
      font-size: 12px;
      font-weight: 600;
      cursor: pointer;
    }
    .header {
      display: flex;
      flex-direction: ${esTicket ? "column" : "row"};
      justify-content: space-between;
      gap: 12px;
      border-bottom: 2px solid #0f172a;
      padding-bottom: 10px;
      margin-bottom: 12px;
    }
    .doc-box {
      border: 1.5px solid #0f172a;
      padding: 8px 12px;
      text-align: center;
      min-width: ${esTicket ? "100%" : "220px"};
    }
    .doc-box h2 { margin: 0 0 4px; font-size: ${esTicket ? "12px" : "14px"}; }
    .doc-box .num-doc { font-size: ${esTicket ? "14px" : "16px"}; font-weight: 700; }
    .meta { margin-bottom: 12px; }
    .meta p { margin: 3px 0; }
    table { width: 100%; border-collapse: collapse; margin-top: 8px; }
    th, td { border-bottom: 1px solid #cbd5e1; padding: 6px 4px; text-align: left; }
    th { background: #f1f5f9; font-weight: 700; font-size: 11px; }
    .num { text-align: right; white-space: nowrap; }
    .totales {
      margin-top: 12px;
      margin-left: auto;
      width: ${esTicket ? "100%" : "280px"};
      border-top: 1.5px solid #0f172a;
      padding-top: 8px;
    }
    .totales-row { display: flex; justify-content: space-between; margin: 3px 0; }
    .totales-row.total { font-weight: 700; font-size: 14px; border-top: 1px solid #cbd5e1; padding-top: 4px; }
    @media print {
      body { background: #fff; padding: 0; }
      .toolbar { display: none; }
      .sheet { border: 0; padding: 0; max-width: 100%; }
    }
  </style>
</head>
<body>
  <div class="toolbar">
    <button class="btn" onclick="window.print()">Imprimir / Guardar PDF</button>
  </div>
  <div class="sheet">
    <div class="header">
      <div>
        <h1 style="margin:0 0 4px;font-size:${esTicket ? "14px" : "17px"};">${escapeHtml(emp?.razon_social ?? "FERREMAX INDUSTRIAL S.A.C.")}</h1>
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
        <tr>
          <th class="num">#</th>
          <th>Codigo</th>
          <th>Descripcion</th>
          <th class="num">Cant.</th>
          <th class="num">P.U.</th>
          <th class="num">Total</th>
        </tr>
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
      <div class="totales-row"><span>IGV 18% (${escapeHtml(moneda)}):</span><span>${fmtMoney(moneda === "PEN" ? igvPen : igvUsd, simbolo)}</span></div>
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
