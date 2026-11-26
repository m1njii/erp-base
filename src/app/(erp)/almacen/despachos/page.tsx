import { redirect } from "next/navigation";
import { obtenerContextoOperativo } from "@/features/caja-tc/actions";
import { listarDespachosYFlotaAction } from "@/features/almacen-zonas/actions";
import { DespachosClient } from "./_components/DespachosClient";

export const dynamic = "force-dynamic";

export default async function AlmacenDespachosPage() {
  const contextoRes = await obtenerContextoOperativo();
  if (!contextoRes.ok) {
    redirect("/login");
  }

  const contexto = contextoRes.datos;
  const res = await listarDespachosYFlotaAction(
    contexto.almacenActivo?.id ?? undefined
  );

  return (
    <DespachosClient
      contextoInicial={contexto}
      dataInicial={
        res.ok
          ? res.datos
          : {
              guias: [],
              choferes: [],
              agencias: [],
              pedidosPendientesDespacho: [],
            }
      }
      errorInicial={res.ok ? null : res.error.mensajeUsuario}
    />
  );
}
