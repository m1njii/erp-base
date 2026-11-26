import { redirect } from "next/navigation";
import { obtenerContextoOperativo } from "@/features/caja-tc/actions";
import { listarCatalogoProductosAction } from "@/features/stock-catalogo/actions";
import { ProductosClient } from "./_components/ProductosClient";

export const dynamic = "force-dynamic";

export default async function AlmacenProductosPage() {
  const contextoRes = await obtenerContextoOperativo();
  if (!contextoRes.ok) {
    redirect("/login");
  }

  const catalogoRes = await listarCatalogoProductosAction({
    soloActivos: true,
    page: 1,
    pageSize: 30,
  });

  return (
    <ProductosClient
      contextoInicial={contextoRes.datos}
      catalogoInicial={
        catalogoRes.ok
          ? catalogoRes.datos
          : {
              productos: [],
              categorias: [],
              listasPrecios: [],
              total: 0,
              page: 1,
              pageSize: 30,
            }
      }
      errorInicial={
        catalogoRes.ok ? null : catalogoRes.error.mensajeUsuario
      }
    />
  );
}
