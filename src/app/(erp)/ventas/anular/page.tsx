import { redirect } from "next/navigation";
import { obtenerContextoOperativo } from "@/features/caja-tc/actions";
import { listarMaestrosPedidoAction } from "@/features/creditos-clientes/actions";
import { listarComprobantesYGuiasAction } from "@/features/facturacion-guias/actions";
import { AnularComprobanteClient } from "./_components/AnularComprobanteClient";

export const dynamic = "force-dynamic";

export default async function AnularComprobantePage() {
  const contextoRes = await obtenerContextoOperativo();
  if (!contextoRes.ok) {
    redirect("/login");
  }

  const almacenId = contextoRes.datos.almacenActivo?.id ?? null;

  const [listadoRes, maestrosRes] = await Promise.all([
    listarComprobantesYGuiasAction({ almacenId, limit: 80 }),
    listarMaestrosPedidoAction(almacenId),
  ]);

  return (
    <AnularComprobanteClient
      contextoInicial={contextoRes.datos}
      comprobantesIniciales={
        listadoRes.ok ? listadoRes.datos.comprobantes : []
      }
      seriesNcIniciales={
        maestrosRes.ok
          ? maestrosRes.datos.seriesActivas.filter(
              (s) => s.tipo_documento === "NOTA_CREDITO"
            )
          : []
      }
      errorInicial={listadoRes.ok ? null : listadoRes.error.mensajeUsuario}
    />
  );
}
