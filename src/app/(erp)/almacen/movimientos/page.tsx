import { redirect } from "next/navigation";
import { obtenerContextoOperativo } from "@/features/caja-tc/actions";
import { listarConfiguracionMaestrosAction } from "@/features/almacen-zonas/actions";
import { listarCatalogoProductosAction } from "@/features/stock-catalogo/actions";
import { MovimientosClient } from "./_components/MovimientosClient";

export const dynamic = "force-dynamic";

export default async function AlmacenMovimientosPage() {
  const contextoRes = await obtenerContextoOperativo();
  if (!contextoRes.ok) {
    redirect("/login");
  }

  const [maestrosRes, catalogoRes] = await Promise.all([
    listarConfiguracionMaestrosAction(),
    listarCatalogoProductosAction({
      soloActivos: true,
      page: 1,
      pageSize: 60,
    }),
  ]);

  const todosAlmacenes = maestrosRes.ok
    ? maestrosRes.datos.almacenes
    : contextoRes.datos.almacenesAutorizados;

  const productosIniciales = catalogoRes.ok
    ? catalogoRes.datos.productos.map((p) => ({
        id: p.id,
        codigo: p.codigo,
        descripcion: p.descripcion,
        marca: p.marca,
      }))
    : [];

  return (
    <MovimientosClient
      contextoInicial={contextoRes.datos}
      todosAlmacenes={todosAlmacenes}
      productosIniciales={productosIniciales}
    />
  );
}
