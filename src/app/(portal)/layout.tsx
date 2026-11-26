import type { ReactNode } from "react";
import { redirect } from "next/navigation";
import { obtenerSesionActual } from "@/server/security/sesion-actual";
import { listarCatalogoPortalAction } from "@/features/portal-cliente/actions";
import { PortalShell } from "@/features/portal-cliente/components/PortalShell";
import { ErrorState } from "@/components/feedback/ErrorState";

export const dynamic = "force-dynamic";

export default async function PortalLayout({
  children,
}: {
  children: ReactNode;
}) {
  const sesion = await obtenerSesionActual();

  if (!sesion) {
    redirect("/login");
  }

  if (sesion.rol !== "CLIENTE") {
    redirect("/menu");
  }

  const contextoRes = await listarCatalogoPortalAction({
    page: 1,
    pageSize: 1,
  });

  if (!contextoRes.ok) {
    return (
      <div className="mx-auto max-w-xl px-4 py-12">
        <ErrorState
          title="No se pudo inicializar el portal del cliente"
          message={contextoRes.error.mensajeUsuario}
          code={contextoRes.error.codigo}
        />
      </div>
    );
  }

  return (
    <PortalShell
      cliente={{
        id: contextoRes.datos.cliente.id,
        razon_social: contextoRes.datos.cliente.razon_social,
        condicion_habitual: contextoRes.datos.cliente.condicion_habitual,
        es_moroso: contextoRes.datos.cliente.es_moroso,
        bloqueado_venta: contextoRes.datos.cliente.bloqueado_venta,
      }}
      tcTiendaVenta={contextoRes.datos.tcTiendaVenta}
    >
      {children}
    </PortalShell>
  );
}
