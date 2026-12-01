import { NextRequest, NextResponse } from "next/server";
import { obtenerClienteSupabaseAdmin } from "@/server/db/supabase-admin";
import { requerirSesion } from "@/server/security/sesion-actual";
import { crearZipBuffer, type ZipEntry } from "@/lib/zip-store";
import { fallo } from "@/lib/resultado";

export const runtime = "nodejs";

export async function GET(request: NextRequest) {
  const sesionRes = await requerirSesion(["ADMIN", "ALMACENERO"]);
  if (!sesionRes.ok) {
    return NextResponse.json(sesionRes, {
      status: sesionRes.error.codigo === "NO_AUTENTICADO" ? 401 : 403,
    });
  }

  const tipo = (request.nextUrl.searchParams.get("tipo") ?? "con_logo").toLowerCase();
  const admin = obtenerClienteSupabaseAdmin();

  const { data: productos, error } = await admin
    .from("productos")
    .select("codigo, url_ficha_tecnica, url_ficha_tecnica_sin_logo")
    .eq("activo", true)
    .order("codigo", { ascending: true })
    .limit(500);

  if (error) {
    return NextResponse.json(
      fallo({
        codigo: "ERROR_INTERNO",
        mensajeUsuario: "No se pudo consultar el catalogo de fichas.",
        reintentable: true,
      }),
      { status: 500 }
    );
  }

  const tareas: Array<{ nombre: string; url: string }> = [];
  for (const p of productos ?? []) {
    const sku = String(p.codigo ?? "").trim();
    if (!sku) continue;
    if ((tipo === "con_logo" || tipo === "todas") && p.url_ficha_tecnica) {
      tareas.push({
        nombre: `con-logo/${sku}.webp`,
        url: String(p.url_ficha_tecnica),
      });
    }
    if (
      (tipo === "sin_logo" || tipo === "todas") &&
      p.url_ficha_tecnica_sin_logo
    ) {
      tareas.push({
        nombre: `sin-logo/${sku}.webp`,
        url: String(p.url_ficha_tecnica_sin_logo),
      });
    }
  }

  const entries: ZipEntry[] = [];
  for (const t of tareas) {
    try {
      const resp = await fetch(t.url);
      if (!resp.ok) continue;
      const buf = new Uint8Array(await resp.arrayBuffer());
      if (buf.length > 0) {
        entries.push({ name: t.nombre, data: buf });
      }
    } catch {
      // Omitir URLs externas inaccesibles
    }
  }

  if (entries.length === 0) {
    return NextResponse.json(
      fallo({
        codigo: "VALIDACION_FALLIDA",
        mensajeUsuario: "No hay fichas disponibles para descargar en esta carpeta.",
        reintentable: false,
      }),
      { status: 404 }
    );
  }

  const zipBuf = crearZipBuffer(entries);
  const nombreArchivo =
    tipo === "sin_logo"
      ? "fichas-sin-logo.zip"
      : tipo === "todas"
        ? "fichas-catalogo.zip"
        : "fichas-con-logo.zip";

  return new NextResponse(new Uint8Array(zipBuf), {
    status: 200,
    headers: {
      "Content-Type": "application/zip",
      "Content-Disposition": `attachment; filename="${nombreArchivo}"`,
      "Cache-Control": "no-store",
    },
  });
}
