import {
  listarCatalogoPortalAction,
  listarEstadoCuentaPortalAction,
} from "@/features/portal-cliente/actions";
import { NuevoPedidoPortalClient } from "@/features/portal-cliente/components/NuevoPedidoPortalClient";
import { ErrorState } from "@/components/feedback/ErrorState";

export const dynamic = "force-dynamic";

export default async function PortalNuevoPedidoPage() {
  const [catalogoRes, cuentaRes] = await Promise.all([
    listarCatalogoPortalAction({ page: 1, pageSize: 1 }),
    listarEstadoCuentaPortalAction(),
  ]);

  if (!catalogoRes.ok) {
    return (
      <ErrorState
        title="No se pudo inicializar el formulario de pedido"
        message={catalogoRes.error.mensajeUsuario}
        code={catalogoRes.error.codigo}
      />
    );
  }

  if (!cuentaRes.ok) {
    return (
      <ErrorState
        title="No se pudieron cargar las direcciones del cliente"
        message={cuentaRes.error.mensajeUsuario}
        code={cuentaRes.error.codigo}
      />
    );
  }

  return (
    <NuevoPedidoPortalClient
      empresaId={catalogoRes.datos.empresaId}
      tcTiendaVenta={catalogoRes.datos.tcTiendaVenta}
      sedesVisibles={catalogoRes.datos.sedesVisibles}
      cliente={cuentaRes.datos.cliente}
      direcciones={cuentaRes.datos.direcciones}
      agencias={cuentaRes.datos.agencias}
    />
  );
}
