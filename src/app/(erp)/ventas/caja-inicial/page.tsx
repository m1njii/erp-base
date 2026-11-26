import { redirect } from "next/navigation";
import {
  listarHistoricoTc,
  obtenerContextoOperativo,
} from "@/features/caja-tc/actions";
import { CajaInicialClient } from "./_components/CajaInicialClient";

export const dynamic = "force-dynamic";

function obtenerFechaHoyLima(): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Lima",
  }).format(new Date());
}

export default async function CajaInicialPage() {
  const contextoRes = await obtenerContextoOperativo();
  if (!contextoRes.ok) {
    redirect("/login");
  }

  const historicoRes = await listarHistoricoTc({
    empresaId: contextoRes.datos.empresa.id,
    page: 1,
    pageSize: 25,
  });

  return (
    <CajaInicialClient
      contextoInicial={contextoRes.datos}
      fechaHoyLima={obtenerFechaHoyLima()}
      historicoInicial={
        historicoRes.ok
          ? historicoRes.datos
          : { registros: [], total: 0, page: 1, pageSize: 25 }
      }
      errorHistoricoInicial={
        historicoRes.ok ? null : historicoRes.error.mensajeUsuario
      }
    />
  );
}
