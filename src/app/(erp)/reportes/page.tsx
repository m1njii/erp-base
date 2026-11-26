import { redirect } from "next/navigation";
import { obtenerContextoOperativo } from "@/features/caja-tc/actions";
import { listarReportesOperativosAction } from "@/features/almacen-zonas/actions";
import { ReportesClient } from "./_components/ReportesClient";

export const dynamic = "force-dynamic";

export default async function ReportesPage() {
  const contextoRes = await obtenerContextoOperativo();
  if (!contextoRes.ok) {
    redirect("/login");
  }

  const res = await listarReportesOperativosAction({});

  return (
    <ReportesClient
      contextoInicial={contextoRes.datos}
      dataInicial={res.ok ? res.datos : null}
      errorInicial={res.ok ? null : res.error.mensajeUsuario}
    />
  );
}
