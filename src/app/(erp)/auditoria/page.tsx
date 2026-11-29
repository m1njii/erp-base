import { redirect } from "next/navigation";
import { obtenerContextoOperativo } from "@/features/caja-tc/actions";
import { listarAuditoriaEventosAction } from "@/features/auditoria/actions";
import { ErrorState } from "@/components/feedback/ErrorState";
import { AuditoriaClient } from "./_components/AuditoriaClient";

export default async function AuditoriaPage() {
  const contextoRes = await obtenerContextoOperativo();
  if (!contextoRes.ok) {
    redirect("/login");
  }

  const rol = contextoRes.datos.perfil.rol;
  if (rol !== "ADMIN") {
    return (
      <ErrorState
        title="Acceso restringido al Visor de Auditoria"
        message={`Su rol (${rol}) no tiene autorizacion para consultar la bitacora inmutable de eventos del sistema.`}
        code="NO_AUTORIZADO"
      />
    );
  }

  const res = await listarAuditoriaEventosAction({ limit: 100 });

  return (
    <AuditoriaClient
      dataInicial={
        res.ok
          ? res.datos
          : { eventos: [], usuarios: [], modulos: [] }
      }
      errorInicial={res.ok ? null : res.error.mensajeUsuario}
    />
  );
}
