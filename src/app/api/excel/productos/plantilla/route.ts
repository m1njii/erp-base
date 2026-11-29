import { NextResponse } from "next/server";
import ExcelJS from "exceljs";
import { crearClienteSupabaseServer } from "@/server/db/supabase-server";
import { requerirSesion } from "@/server/security/sesion-actual";

export const runtime = "nodejs";

export async function GET() {
  const sesionRes = await requerirSesion([
    "ADMIN",
    "ALMACENERO",
    "VENDEDOR",
    "CAJA_CREDITOS",
  ]);
  if (!sesionRes.ok) {
    return NextResponse.json(sesionRes, {
      status: sesionRes.error.codigo === "NO_AUTENTICADO" ? 401 : 403,
    });
  }

  const supabase = await crearClienteSupabaseServer();
  const { data: cat } = await supabase
    .from("categorias")
    .select("codigo")
    .eq("activo", true)
    .order("codigo", { ascending: true })
    .limit(1)
    .maybeSingle();

  const categoriaEjemplo = String(cat?.codigo ?? "HERR");

  const workbook = new ExcelJS.Workbook();
  workbook.creator = "ERP Ferremax Pro";
  const sheet = workbook.addWorksheet("Productos");

  sheet.columns = [
    { header: "codigo", key: "codigo", width: 14 },
    { header: "codigo_proveedor", key: "codigo_proveedor", width: 18 },
    { header: "codigo_sunat", key: "codigo_sunat", width: 14 },
    { header: "categoria", key: "categoria", width: 14 },
    { header: "descripcion", key: "descripcion", width: 38 },
    { header: "marca", key: "marca", width: 16 },
    { header: "modelo", key: "modelo", width: 16 },
    { header: "medida_busqueda", key: "medida_busqueda", width: 18 },
    { header: "atributo_primario", key: "atributo_primario", width: 18 },
    { header: "atributo_secundario", key: "atributo_secundario", width: 18 },
    { header: "atributo_terciario", key: "atributo_terciario", width: 18 },
    { header: "aplicacion", key: "aplicacion", width: 18 },
    { header: "peso_kg", key: "peso_kg", width: 12 },
    { header: "cubicaje", key: "cubicaje", width: 12 },
    { header: "precio_contado_usd", key: "precio_contado_usd", width: 20 },
    { header: "precio_ferreterias_usd", key: "precio_ferreterias_usd", width: 22 },
    { header: "precio_contratistas_usd", key: "precio_contratistas_usd", width: 23 },
  ];

  const headerRow = sheet.getRow(1);
  headerRow.font = { bold: true, color: { argb: "FFFFFFFF" } };
  headerRow.fill = {
    type: "pattern",
    pattern: "solid",
    fgColor: { argb: "FF0F172A" },
  };
  headerRow.alignment = { vertical: "middle", horizontal: "left" };

  sheet.addRow({
    codigo: "",
    codigo_proveedor: "PROV-TAL-13MM",
    codigo_sunat: "27112700",
    categoria: categoriaEjemplo,
    descripcion: "Taladro Percutor Industrial 850W Mandril 13mm",
    marca: "BOSCH",
    modelo: "GSB-16RE",
    medida_busqueda: "850W 13MM",
    atributo_primario: "13MM",
    atributo_secundario: "220V",
    atributo_terciario: "HEAVY",
    aplicacion: "CONSTRUCCION",
    peso_kg: 2.2,
    cubicaje: 0.012,
    precio_contado_usd: 118.5,
    precio_ferreterias_usd: 112.0,
    precio_contratistas_usd: 105.0,
  });

  const buffer = await workbook.xlsx.writeBuffer();
  return new NextResponse(Buffer.from(buffer), {
    status: 200,
    headers: {
      "Content-Type":
        "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition":
        'attachment; filename="plantilla-productos-ferremax.xlsx"',
      "Cache-Control": "no-store",
    },
  });
}
