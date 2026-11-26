import { listarEstadoCuentaPortalAction } from "@/features/portal-cliente/actions";
import { EstadoCuentaPortalClient } from "@/features/portal-cliente/components/EstadoCuentaPortalClient";
import { ErrorState } from "@/components/feedback/ErrorState";

export const dynamic = "force-dynamic";

function obtenerFechaHoyLima(): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Lima",
  }).format(new Date());
}

export default async function PortalEstadoCuentaPage() {
  const res = await listarEstadoCuentaPortalAction();

  if (!res.ok) {
    return (
      <ErrorState
        title="No se pudo cargar el estado de cuenta"
        message={res.error.mensajeUsuario}
        code={res.error.codigo}
      />
    );
  }

  return (
    <EstadoCuentaPortalClient
      inicial={res.datos}
      fechaHoyLima={obtenerFechaHoyLima()}
    />
  );
}
