import { redirect } from "next/navigation";
import { obtenerContextoOperativo } from "@/features/caja-tc/actions";
import { listarKardexAction } from "@/features/almacen-zonas/actions";
import { listarCatalogoProductosAction } from "@/features/stock-catalogo/actions";
import { KardexClient } from "./_components/KardexClient";

export const dynamic = "force-dynamic";

export default async function AlmacenKardexPage() {
  const contextoRes = await obtenerContextoOperativo();
  if (!contextoRes.ok) {
    redirect("/login");
  }

  const contexto = contextoRes.datos;
  const esVendedorOCliente =
    contexto.perfil.rol === "VENDEDOR" || contexto.perfil.rol === "CLIENTE";

  const [kardexRes, catalogoRes] = await Promise.all([
    esVendedorOCliente
      ? Promise.resolve(null)
      : listarKardexAction({
          almacenId: contexto.almacenActivo?.id ?? undefined,
          limit: 200,
        }),
    listarCatalogoProductosAction({
      soloActivos: true,
      page: 1,
      pageSize: 100,
    }),
  ]);

  const productosIniciales = catalogoRes.ok
    ? catalogoRes.datos.productos.map((p) => ({
        id: p.id,
        codigo: p.codigo,
        descripcion: p.descripcion,
        marca: p.marca,
      }))
    : [];

  return (
    <KardexClient
      contextoInicial={contexto}
      productosIniciales={productosIniciales}
      kardexInicial={kardexRes && kardexRes.ok ? kardexRes.datos : []}
      errorInicial={
        kardexRes && !kardexRes.ok ? kardexRes.error.mensajeUsuario : null
      }
    />
  );
}
