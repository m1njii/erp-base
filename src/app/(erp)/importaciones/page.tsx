import { redirect } from "next/navigation";
import { obtenerContextoOperativo } from "@/features/caja-tc/actions";
import { listarImportacionesViajandoAction } from "@/features/almacen-zonas/actions";
import {
  ImportacionesClient,
  type ImportacionRow,
} from "./_components/ImportacionesClient";

export const dynamic = "force-dynamic";

export default async function ImportacionesPage() {
  const contextoRes = await obtenerContextoOperativo();
  if (!contextoRes.ok) {
    redirect("/login");
  }

  const res = await listarImportacionesViajandoAction();

  return (
    <ImportacionesClient
      contextoInicial={contextoRes.datos}
      importacionesIniciales={
        res.ok ? (res.datos as ImportacionRow[]) : []
      }
      errorInicial={res.ok ? null : res.error.mensajeUsuario}
    />
  );
}
