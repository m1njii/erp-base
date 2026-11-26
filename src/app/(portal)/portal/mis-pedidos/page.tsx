import { listarMisPedidosPortalAction } from "@/features/portal-cliente/actions";
import { MisPedidosPortalClient } from "@/features/portal-cliente/components/MisPedidosPortalClient";
import { ErrorState } from "@/components/feedback/ErrorState";

export const dynamic = "force-dynamic";

export default async function PortalMisPedidosPage() {
  const res = await listarMisPedidosPortalAction();

  if (!res.ok) {
    return (
      <ErrorState
        title="No se pudo cargar su historial de pedidos"
        message={res.error.mensajeUsuario}
        code={res.error.codigo}
      />
    );
  }

  return <MisPedidosPortalClient inicial={res.datos} />;
}
