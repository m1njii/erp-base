import { NextRequest, NextResponse } from "next/server";
import ExcelJS from "exceljs";
import { z } from "zod";
import { crearClienteSupabaseServer } from "@/server/db/supabase-server";
import { obtenerClienteSupabaseAdmin } from "@/server/db/supabase-admin";
import { requerirSesion } from "@/server/security/sesion-actual";
import { exito, fallo } from "@/lib/resultado";

const ModoImportacionSchema = z.enum(["PREVIEW", "COMMIT"]);

const FilaExcelProductoSchema = z.object({
  fila: z.number().int().positive(),
  codigo: z
    .string()
    .trim()
    .regex(/^[0-9]{8}$/, "El codigo debe tener 8 digitos numericos")
    .nullable(),
  codigo_proveedor: z.string().trim().max(60).nullable(),
  codigo_sunat: z
    .string()
    .trim()
    .regex(/^[0-9]{6,12}$/)
    .default("27112700"),
  categoria_codigo: z.string().trim().min(1),
  descripcion: z.string().trim().min(3, "Descripcion obligatoria").max(300),
  marca: z.string().trim().min(1, "Marca obligatoria").max(80),
  modelo: z.string().trim().max(100).nullable(),
  medida_busqueda: z.string().trim().max(60).nullable(),
  atributo_primario: z.string().trim().max(40).nullable(),
  atributo_secundario: z.string().trim().max(40).nullable(),
  atributo_terciario: z.string().trim().max(40).nullable(),
  aplicacion: z.string().trim().max(50).nullable(),
  peso_kg: z.coerce.number().min(0).default(0),
  cubicaje: z.coerce.number().min(0).default(0),
  url_foto: z.string().trim().max(500).nullable(),
  url_ficha_tecnica: z.string().trim().max(500).nullable(),
  especificaciones: z.record(z.unknown()),
  precio_contado_usd: z.coerce.number().min(0).nullable(),
  precio_ferreterias_usd: z.coerce.number().min(0).nullable(),
  precio_contratistas_usd: z.coerce.number().min(0).nullable(),
});

function normalizarHeader(val: unknown): string {
  return String(val ?? "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_|_$/g, "");
}

function celdaTexto(cell: ExcelJS.Cell): string {
  const v = cell.value;
  if (v === null || v === undefined) return "";
  if (typeof v === "object") {
    if ("text" in v && typeof v.text === "string") return v.text.trim();
    if ("result" in v) return String(v.result ?? "").trim();
  }
  return String(v).trim();
}

function celdaNumero(cell: ExcelJS.Cell): number | null {
  const txt = celdaTexto(cell);
  if (!txt) return null;
  const n = Number(txt.replace(",", "."));
  return Number.isFinite(n) ? n : null;
}

export async function POST(request: NextRequest) {
  const sesionRes = await requerirSesion(["ADMIN", "ALMACENERO"]);
  if (!sesionRes.ok) {
    return NextResponse.json(sesionRes, {
      status: sesionRes.error.codigo === "NO_AUTENTICADO" ? 401 : 403,
    });
  }

  const sesion = sesionRes.datos;

  try {
    const formData = await request.formData();
    const archivo = formData.get("file");
    const modoRaw = String(formData.get("modo") ?? "PREVIEW").toUpperCase();
    const categoriaDefecto = String(
      formData.get("categoriaPorDefecto") ?? "HERRAMIENTAS"
    )
      .trim()
      .toUpperCase();

    const validModo = ModoImportacionSchema.safeParse(modoRaw);
    if (!validModo.success) {
      return NextResponse.json(
        fallo({
          codigo: "VALIDACION_FALLIDA",
          mensajeUsuario: "Modo invalido. Use PREVIEW o COMMIT.",
          reintentable: false,
        }),
        { status: 400 }
      );
    }

    if (!(archivo instanceof File)) {
      return NextResponse.json(
        fallo({
          codigo: "VALIDACION_FALLIDA",
          mensajeUsuario: "Debe adjuntar un archivo Excel (.xlsx).",
          reintentable: false,
        }),
        { status: 400 }
      );
    }

    if (archivo.size > 10 * 1024 * 1024) {
      return NextResponse.json(
        fallo({
          codigo: "VALIDACION_FALLIDA",
          mensajeUsuario: "El archivo supera el limite maximo de 10 MB.",
          reintentable: false,
        }),
        { status: 400 }
      );
    }

    const buffer = await archivo.arrayBuffer();
    const workbook = new ExcelJS.Workbook();
    await workbook.xlsx.load(buffer);

    const sheet = workbook.worksheets[0];
    if (!sheet || sheet.rowCount < 2) {
      return NextResponse.json(
        fallo({
          codigo: "VALIDACION_FALLIDA",
          mensajeUsuario: "La hoja Excel esta vacia o no contiene filas de datos.",
          reintentable: false,
        }),
        { status: 400 }
      );
    }

    // Mapear columnas de cabecera (fila 1)
    const headerMap = new Map<string, number>();
    const headerRow = sheet.getRow(1);
    headerRow.eachCell((cell, colNumber) => {
      const norm = normalizarHeader(celdaTexto(cell));
      if (norm) headerMap.set(norm, colNumber);
    });

    const getCol = (row: ExcelJS.Row, aliases: string[]): ExcelJS.Cell | null => {
      for (const alias of aliases) {
        const idx = headerMap.get(alias);
        if (idx) return row.getCell(idx);
      }
      return null;
    };

    const getStr = (row: ExcelJS.Row, aliases: string[]): string => {
      const c = getCol(row, aliases);
      return c ? celdaTexto(c) : "";
    };

    const getNum = (row: ExcelJS.Row, aliases: string[]): number | null => {
      const c = getCol(row, aliases);
      return c ? celdaNumero(c) : null;
    };

    const supabase = await crearClienteSupabaseServer();
    const admin = obtenerClienteSupabaseAdmin();

    const [catsRes, listasRes, empRes, existentesRes] = await Promise.all([
      supabase
        .from("categorias")
        .select("id, codigo, esquema_atributos, prefijo_correlativo")
        .eq("activo", true),
      supabase.from("listas_precios").select("id, codigo").eq("activo", true),
      supabase
        .from("empresas")
        .select("id")
        .eq("activo", true)
        .order("codigo", { ascending: true })
        .limit(1)
        .single(),
      admin.from("productos").select("id, codigo, codigo_proveedor"),
    ]);

    const categorias = catsRes.data ?? [];
    const catByCode = new Map(
      categorias.map((c) => [(c.codigo as string).toUpperCase(), c])
    );
    const listaByCode = new Map(
      (listasRes.data ?? []).map((l) => [
        (l.codigo as string).toUpperCase(),
        l.id as string,
      ])
    );
    const empresaId =
      (empRes.data?.id as string | undefined) ??
      sesion.perfil.empresa_defecto_id ??
      null;

    const existingByCode = new Map<string, string>();
    const maxSuffixByPrefix = new Map<string, number>();
    for (const p of existentesRes.data ?? []) {
      const cod = p.codigo as string;
      existingByCode.set(cod, p.id as string);
      const pref = cod.slice(0, 2);
      const num = Number.parseInt(cod.slice(2), 10);
      if (Number.isFinite(num)) {
        const prev = maxSuffixByPrefix.get(pref) ?? 0;
        if (num > prev) maxSuffixByPrefix.set(pref, num);
      }
    }

    const nextCodeForPrefix = (prefijo: string): string => {
      const pref = prefijo.trim() || "10";
      const next = (maxSuffixByPrefix.get(pref) ?? 0) + 1;
      maxSuffixByPrefix.set(pref, next);
      return `${pref}${String(next).padStart(Math.max(1, 8 - pref.length), "0")}`;
    };

    interface FilaProcesada {
      fila: number;
      estado: "VALIDA" | "ERROR";
      accion: "CREAR" | "ACTUALIZAR";
      errores: string[];
      codigoGenerado: string | null;
      datos: z.infer<typeof FilaExcelProductoSchema> | null;
    }

    const filas: FilaProcesada[] = [];

    for (let r = 2; r <= sheet.rowCount; r++) {
      const row = sheet.getRow(r);
      const descripcion = getStr(row, ["descripcion", "nombre", "producto"]);
      const marca = getStr(row, ["marca", "brand"]);
      const codigoRaw = getStr(row, ["codigo", "cod", "codigo_interno"]);
      if (!descripcion && !marca && !codigoRaw) continue;

      const catRaw = (
        getStr(row, ["categoria", "tipo", "linea"]) || categoriaDefecto
      ).toUpperCase();
      const catMatch =
        catByCode.get(catRaw) ??
        categorias.find(
          (c) => (c.esquema_atributos as string).toUpperCase() === catRaw
        );

      const especificaciones: Record<string, unknown> = {};
      const camposSpecs: Array<[string, string[]]> = [
        ["potencia", ["potencia", "watts", "hp", "potencia_nominal"]],
        ["voltaje", ["voltaje", "tension", "voltaje_nominal"]],
        ["amperaje", ["amperaje", "corriente"]],
        ["rpm", ["rpm", "velocidad_rpm"]],
        ["energia_impacto", ["energia_impacto", "impacto_joules", "joules"]],
        ["motor", ["motor", "tipo_motor"]],
        ["combustible", ["combustible", "energia"]],
        ["capacidad_tanque", ["capacidad_tanque", "tanque_litros", "capacidad"]],
        ["presion_max", ["presion_max", "presion", "psi"]],
        ["caudal", ["caudal", "caudal_lmin"]],
        ["diametro_disco", ["diametro_disco", "diametro"]],
        ["material", ["material"]],
        ["color", ["color"]],
      ];
      for (const [k, aliases] of camposSpecs) {
        const val = getStr(row, aliases);
        if (val) especificaciones[k] = val;
      }

      const candidato = {
        fila: r,
        codigo: codigoRaw || null,
        codigo_proveedor:
          getStr(row, ["codigo_proveedor", "cod_prov", "sku_proveedor"]) ||
          null,
        codigo_sunat: getStr(row, ["codigo_sunat", "sunat"]) || "27112700",
        categoria_codigo: catRaw,
        descripcion,
        marca,
        modelo: getStr(row, ["modelo", "diseno"]) || null,
        medida_busqueda:
          getStr(row, ["medida_busqueda", "medida", "especificacion_clave"]) ||
          null,
        atributo_primario:
          getStr(row, ["atributo_primario", "especificacion_1", "capacidad_diametro", "atributo_1"]) ||
          null,
        atributo_secundario:
          getStr(row, ["atributo_secundario", "especificacion_2", "voltaje_potencia", "atributo_2"]) ||
          null,
        atributo_terciario:
          getStr(row, ["atributo_terciario", "especificacion_3", "serie_linea", "atributo_3"]) ||
          null,
        aplicacion: getStr(row, ["aplicacion", "uso"]) || null,
        peso_kg: getNum(row, ["peso_kg", "peso"]) ?? 0,
        cubicaje: getNum(row, ["cubicaje", "volumen"]) ?? 0,
        url_foto: getStr(row, ["url_foto", "foto"]) || null,
        url_ficha_tecnica:
          getStr(row, ["url_ficha_tecnica", "ficha_tecnica"]) || null,
        especificaciones,
        precio_contado_usd: getNum(row, [
          "precio_contado_usd",
          "precio_contado",
          "contado",
        ]),
        precio_ferreterias_usd: getNum(row, [
          "precio_ferreterias_usd",
          "precio_ferreterias",
          "ferreterias",
          "precio_redes_usd",
          "precio_redes",
        ]),
        precio_contratistas_usd: getNum(row, [
          "precio_contratistas_usd",
          "precio_contratistas",
          "contratistas",
          "precio_xmayor_usd",
          "precio_xmayor",
          "mayor",
        ]),
      };

      const parsed = FilaExcelProductoSchema.safeParse(candidato);
      const errores: string[] = [];

      if (!catMatch) {
        errores.push(`Categoria no encontrada: ${catRaw}`);
      }
      if (!parsed.success) {
        for (const issue of parsed.error.issues) {
          errores.push(issue.message);
        }
      }

      const codigoExistenteId = candidato.codigo
        ? existingByCode.get(candidato.codigo)
        : undefined;
      const accion: "CREAR" | "ACTUALIZAR" = codigoExistenteId
        ? "ACTUALIZAR"
        : "CREAR";

      if (accion === "CREAR" && sesion.rol !== "ADMIN") {
        errores.push(
          "Solo ADMIN puede crear productos nuevos; ALMACENERO solo actualiza existentes."
        );
      }

      if (errores.length > 0 || !parsed.success || !catMatch) {
        filas.push({
          fila: r,
          estado: "ERROR",
          accion,
          errores,
          codigoGenerado: candidato.codigo,
          datos: null,
        });
        continue;
      }

      const codigoFinal =
        parsed.data.codigo ??
        nextCodeForPrefix(catMatch.prefijo_correlativo as string);

      filas.push({
        fila: r,
        estado: "VALIDA",
        accion,
        errores: [],
        codigoGenerado: codigoFinal,
        datos: parsed.data,
      });
    }

    const validas = filas.filter((f) => f.estado === "VALIDA");
    const conErrores = filas.filter((f) => f.estado === "ERROR");

    if (validModo.data === "PREVIEW") {
      return NextResponse.json(
        exito({
          modo: "PREVIEW" as const,
          totalFilas: filas.length,
          validas: validas.length,
          conErrores: conErrores.length,
          filas: filas.slice(0, 200),
        })
      );
    }

    let insertados = 0;
    let actualizados = 0;
    const erroresCommit: Array<{ fila: number; mensaje: string }> = [];

    for (const item of validas) {
      if (!item.datos || !item.codigoGenerado) continue;
      const d = item.datos;
      const cat =
        catByCode.get(d.categoria_codigo.toUpperCase()) ??
        categorias.find(
          (c) =>
            (c.esquema_atributos as string).toUpperCase() ===
            d.categoria_codigo.toUpperCase()
        );
      if (!cat) continue;

      const existingId = existingByCode.get(item.codigoGenerado);
      let prodId = existingId;

      if (existingId) {
        const updatePayload =
          sesion.rol === "ALMACENERO"
            ? {
                medida_busqueda: d.medida_busqueda,
                atributo_primario: d.atributo_primario,
                atributo_secundario: d.atributo_secundario,
                atributo_terciario: d.atributo_terciario,
                aplicacion: d.aplicacion,
                peso_kg: d.peso_kg,
                cubicaje: d.cubicaje,
                especificaciones: d.especificaciones,
                url_foto: d.url_foto,
                url_ficha_tecnica: d.url_ficha_tecnica,
              }
            : {
                codigo_proveedor: d.codigo_proveedor,
                codigo_sunat: d.codigo_sunat,
                categoria_id: cat.id as string,
                descripcion: d.descripcion.toUpperCase(),
                marca: d.marca.toUpperCase(),
                modelo: d.modelo ? d.modelo.toUpperCase() : null,
                medida_busqueda: d.medida_busqueda,
                atributo_primario: d.atributo_primario,
                atributo_secundario: d.atributo_secundario,
                atributo_terciario: d.atributo_terciario,
                aplicacion: d.aplicacion,
                peso_kg: d.peso_kg,
                cubicaje: d.cubicaje,
                especificaciones: d.especificaciones,
                url_foto: d.url_foto,
                url_ficha_tecnica: d.url_ficha_tecnica,
              };

        const { error: errUpd } = await supabase
          .from("productos")
          .update(updatePayload)
          .eq("id", existingId);

        if (errUpd) {
          erroresCommit.push({ fila: item.fila, mensaje: errUpd.message });
          continue;
        }
        actualizados += 1;
      } else {
        const { data: ins, error: errIns } = await supabase
          .from("productos")
          .insert({
            codigo: item.codigoGenerado,
            codigo_proveedor: d.codigo_proveedor,
            codigo_sunat: d.codigo_sunat,
            categoria_id: cat.id as string,
            descripcion: d.descripcion.toUpperCase(),
            marca: d.marca.toUpperCase(),
            modelo: d.modelo ? d.modelo.toUpperCase() : null,
            medida_busqueda: d.medida_busqueda,
            atributo_primario: d.atributo_primario,
            atributo_secundario: d.atributo_secundario,
            atributo_terciario: d.atributo_terciario,
            aplicacion: d.aplicacion,
            peso_kg: d.peso_kg,
            cubicaje: d.cubicaje,
            especificaciones: d.especificaciones,
            url_foto: d.url_foto,
            url_ficha_tecnica: d.url_ficha_tecnica,
          })
          .select("id")
          .single();

        if (errIns || !ins) {
          erroresCommit.push({
            fila: item.fila,
            mensaje: errIns?.message ?? "No se pudo insertar fila.",
          });
          continue;
        }
        prodId = ins.id as string;
        existingByCode.set(item.codigoGenerado, prodId);
        insertados += 1;
      }

      if (sesion.rol === "ADMIN" && prodId && empresaId) {
        const preciosRows: Array<{
          empresa_id: string;
          producto_id: string;
          lista_precio_id: string;
          precio_usd_con_igv: number;
          precio_minimo_usd_con_igv: number;
          actualizado_por: string;
        }> = [];

        const mapPrecioLista: Array<[string, number | null]> = [
          ["CONTADO", d.precio_contado_usd],
          ["FERRETERIAS", d.precio_ferreterias_usd],
          ["CONTRATISTAS", d.precio_contratistas_usd],
        ];
        for (const [codLista, precio] of mapPrecioLista) {
          const lpId = listaByCode.get(codLista);
          if (lpId && precio !== null && precio > 0) {
            preciosRows.push({
              empresa_id: empresaId,
              producto_id: prodId,
              lista_precio_id: lpId,
              precio_usd_con_igv: precio,
              precio_minimo_usd_con_igv: Number((precio * 0.92).toFixed(4)),
              actualizado_por: sesion.usuarioId,
            });
          }
        }
        if (preciosRows.length > 0) {
          await supabase.from("precios_producto").upsert(preciosRows, {
            onConflict: "empresa_id,producto_id,lista_precio_id",
          });
        }
      }
    }

    return NextResponse.json(
      exito({
        modo: "COMMIT" as const,
        totalFilas: filas.length,
        insertados,
        actualizados,
        conErrores: conErrores.length + erroresCommit.length,
        errores: [
          ...conErrores.map((e) => ({
            fila: e.fila,
            mensaje: e.errores.join("; "),
          })),
          ...erroresCommit,
        ],
      })
    );
  } catch (err) {
    return NextResponse.json(
      fallo({
        codigo: "ERROR_INTERNO",
        mensajeUsuario: "Error al procesar el archivo Excel.",
        detallesTecnicos: {
          detalle: err instanceof Error ? err.message : String(err),
        },
        reintentable: false,
      }),
      { status: 500 }
    );
  }
}
