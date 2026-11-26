import { redirect } from "next/navigation";
import { obtenerContextoOperativo } from "@/features/caja-tc/actions";
import { buscarStockGlobalAction } from "@/features/stock-catalogo/actions";
import { StockGlobalClient } from "./_components/StockGlobalClient";

export const dynamic = "force-dynamic";

export default async function StockGlobalPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string; productoId?: string }>;
}) {
  const sp = await searchParams;
  const queryInicial = sp.q?.trim() ?? "";

  const contextoRes = await obtenerContextoOperativo();
  if (!contextoRes.ok) {
    redirect("/login");
  }

  const stockRes = await buscarStockGlobalAction(
    queryInicial,
    contextoRes.datos.almacenActivo?.id ?? null
  );

  return (
    <StockGlobalClient
      contextoInicial={contextoRes.datos}
      datosIniciales={
        stockRes.ok
          ? stockRes.datos
          : {
              almacenContextoId: contextoRes.datos.almacenActivo?.id ?? null,
              almacenes: [],
              productos: [],
            }
      }
      queryInicial={queryInicial}
      productoIdInicial={sp.productoId ?? null}
      errorInicial={stockRes.ok ? null : stockRes.error.mensajeUsuario}
    />
  );
}
