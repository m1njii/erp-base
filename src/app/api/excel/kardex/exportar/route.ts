import { NextRequest, NextResponse } from "next/server";
import ExcelJS from "exceljs";
import { crearClienteSupabaseServer } from "@/server/db/supabase-server";
import { obtenerClienteSupabaseAdmin } from "@/server/db/supabase-admin";
import { requerirSesion } from "@/server/security/sesion-actual";
import { sanitizarKardexPorRol } from "@/server/security/redact";
import { FiltroKardexSchema } from "@/lib/validaciones/almacen";
import { fallo } from "@/lib/resultado";

export async function GET(request: NextRequest) {
  const sesionRes = await requerirSesion([
    "ADMIN",
    "ALMACENERO",
    "CAJA_CREDITOS",
  ]);
  if (!sesionRes.ok) {
    return NextResponse.json(sesionRes, {
      status: sesionRes.error.codigo === "NO_AUTENTICADO" ? 401 : 403,
    });
  }

  const sesion = sesionRes.datos;
  const sp = request.nextUrl.searchParams;

  const validFiltro = FiltroKardexSchema.safeParse({
    almacenId: sp.get("almacenId") || undefined,
    productoId: sp.get("productoId") || undefined,
    tipoMovimiento: sp.get("tipoMovimiento") || undefined,
    fechaDesde: sp.get("fechaDesde") || undefined,
    fechaHasta: sp.get("fechaHasta") || undefined,
    limit: 200,
  });

  if (!validFiltro.success) {
    return NextResponse.json(
      fallo({
        codigo: "VALIDACION_FALLIDA",
        mensajeUsuario: "Parametros de exportacion de Kardex invalidos.",
        reintentable: false,
      }),
      { status: 400 }
    );
  }

  const f = validFiltro.data;

  if (
    sesion.rol === "ALMACENERO" &&
    f.almacenId &&
    !sesion.perfil.almacenes_autorizados.includes(f.almacenId)
  ) {
    return NextResponse.json(
      fallo({
        codigo: "NO_AUTORIZADO",
        mensajeUsuario: "No autorizado para exportar el Kardex de este almacen.",
        reintentable: false,
      }),
      { status: 403 }
    );
  }

  const supabase = await crearClienteSupabaseServer();
  const baseClient =
    sesion.rol === "ADMIN" ? obtenerClienteSupabaseAdmin() : supabase;

  const columnas =
    sesion.rol === "ADMIN"
      ? "id, correlativo_kardex, empresa_id, almacen_id, zona_id, producto_id, fecha_movimiento, tipo_movimiento, documento_tipo, documento_serie, documento_numero, referencia_operacion_id, detalle_operacion, cantidad_entrada, cantidad_salida, saldo_cantidad, costo_unitario_usd, precio_venta_usd, tc_sunat_aplicado, movimiento_origen_id, creado_por"
      : "id, correlativo_kardex, empresa_id, almacen_id, zona_id, producto_id, fecha_movimiento, tipo_movimiento, documento_tipo, documento_serie, documento_numero, referencia_operacion_id, detalle_operacion, cantidad_entrada, cantidad_salida, saldo_cantidad, precio_venta_usd, tc_sunat_aplicado, movimiento_origen_id, creado_por";

  let query = baseClient
    .from("movimientos_kardex")
    .select(columnas)
    .order("fecha_movimiento", { ascending: false })
    .order("correlativo_kardex", { ascending: false })
    .limit(2000);

  if (f.almacenId) {
    query = query.eq("almacen_id", f.almacenId);
  } else if (
    sesion.rol === "ALMACENERO" &&
    sesion.perfil.almacenes_autorizados.length > 0
  ) {
    query = query.in("almacen_id", sesion.perfil.almacenes_autorizados);
  }

  if (f.productoId) query = query.eq("producto_id", f.productoId);
  if (f.tipoMovimiento) query = query.eq("tipo_movimiento", f.tipoMovimiento);
  if (f.fechaDesde) {
    query = query.gte("fecha_movimiento", `${f.fechaDesde}T00:00:00-05:00`);
  }
  if (f.fechaHasta) {
    query = query.lte("fecha_movimiento", `${f.fechaHasta}T23:59:59-05:00`);
  }

  const { data: rows, error } = await query;
  if (error) {
    return NextResponse.json(
      fallo({
        codigo: "ERROR_INTERNO",
        mensajeUsuario: "No se pudo consultar el Kardex para exportar.",
        detallesTecnicos: { detalle: error.message },
        reintentable: true,
      }),
      { status: 500 }
    );
  }

  const lista = (rows ?? []) as unknown as Array<Record<string, unknown>>;
  const prodIds = Array.from(new Set(lista.map((r) => r.producto_id as string)));
  const almIds = Array.from(new Set(lista.map((r) => r.almacen_id as string)));

  const [prodsRes, almsRes] = await Promise.all([
    prodIds.length > 0
      ? supabase
          .from("productos")
          .select("id, codigo, descripcion, marca")
          .in("id", prodIds)
      : Promise.resolve({ data: [], error: null }),
    almIds.length > 0
      ? supabase
          .from("locales_almacenes")
          .select("id, nombre")
          .in("id", almIds)
      : Promise.resolve({ data: [], error: null }),
  ]);

  const mapProds = new Map(
    (prodsRes.data ?? []).map((p) => [
      p.id as string,
      {
        codigo: p.codigo as string,
        descripcion: p.descripcion as string,
        marca: p.marca as string,
      },
    ])
  );
  const mapAlms = new Map(
    (almsRes.data ?? []).map((a) => [a.id as string, a.nombre as string])
  );

  const workbook = new ExcelJS.Workbook();
  workbook.creator = "ERP Clientes - Ferremax Industrial";
  workbook.created = new Date();

  const sheet = workbook.addWorksheet("Kardex", {
    views: [{ state: "frozen", ySplit: 1 }],
  });

  const columnasExcel: Partial<ExcelJS.Column>[] = [
    { header: "Correlativo", key: "correlativo", width: 14 },
    { header: "Fecha", key: "fecha", width: 20 },
    { header: "Almacen", key: "almacen", width: 20 },
    { header: "Codigo SKU", key: "codigo", width: 14 },
    { header: "Producto", key: "producto", width: 42 },
    { header: "Marca", key: "marca", width: 16 },
    { header: "Movimiento", key: "tipo", width: 22 },
    { header: "Documento", key: "documento", width: 22 },
    { header: "Detalle", key: "detalle", width: 36 },
    { header: "Entrada", key: "entrada", width: 12 },
    { header: "Salida", key: "salida", width: 12 },
    { header: "Saldo", key: "saldo", width: 12 },
    { header: "P. Venta USD", key: "precio_venta", width: 14 },
    { header: "T.C. SUNAT", key: "tc_sunat", width: 12 },
  ];

  if (sesion.rol === "ADMIN") {
    columnasExcel.splice(12, 0, {
      header: "Costo Unit. USD",
      key: "costo_unitario_usd",
      width: 16,
    });
  }

  sheet.columns = columnasExcel;

  const headerRow = sheet.getRow(1);
  headerRow.font = { bold: true, color: { argb: "FFFFFFFF" } };
  headerRow.fill = {
    type: "pattern",
    pattern: "solid",
    fgColor: { argb: "FF1E293B" },
  };

  for (const raw of lista) {
    const mov = sanitizarKardexPorRol(sesion.rol, raw);
    const prod = mapProds.get(mov.producto_id);
    const docTexto = [
      mov.documento_tipo,
      mov.documento_serie
        ? `${mov.documento_serie}-${mov.documento_numero}`
        : mov.documento_numero,
    ].join(" ");

    const rowData: Record<string, unknown> = {
      correlativo: mov.correlativo_kardex,
      fecha: mov.fecha_movimiento.slice(0, 19).replace("T", " "),
      almacen: mapAlms.get(mov.almacen_id) ?? mov.almacen_id,
      codigo: prod?.codigo ?? "",
      producto: prod?.descripcion ?? "",
      marca: prod?.marca ?? "",
      tipo: mov.tipo_movimiento,
      documento: docTexto,
      detalle: mov.detalle_operacion,
      entrada: mov.cantidad_entrada,
      salida: mov.cantidad_salida,
      saldo: mov.saldo_cantidad,
      precio_venta: mov.precio_venta_usd ?? "",
      tc_sunat: mov.tc_sunat_aplicado,
    };

    if (sesion.rol === "ADMIN" && "costo_unitario_usd" in mov) {
      rowData.costo_unitario_usd = mov.costo_unitario_usd;
    }

    sheet.addRow(rowData);
  }

  const xlsxBuffer = await workbook.xlsx.writeBuffer();
  const fechaArchivo = new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Lima",
  }).format(new Date());

  return new NextResponse(xlsxBuffer, {
    status: 200,
    headers: {
      "Content-Type":
        "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": `attachment; filename="kardex-${fechaArchivo}.xlsx"`,
      "Cache-Control": "no-store",
    },
  });
}
