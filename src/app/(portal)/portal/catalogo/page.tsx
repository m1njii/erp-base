import { listarCatalogoPortalAction } from "@/features/portal-cliente/actions";
import { CatalogoPortalClient } from "@/features/portal-cliente/components/CatalogoPortalClient";
import { ErrorState } from "@/components/feedback/ErrorState";

export const dynamic = "force-dynamic";

export default async function PortalCatalogoPage() {
  const res = await listarCatalogoPortalAction();

  if (!res.ok) {
    return (
      <ErrorState
        title="No se pudo cargar el catalogo de productos"
        message={res.error.mensajeUsuario}
        code={res.error.codigo}
      />
    );
  }

  return <CatalogoPortalClient inicial={res.datos} />;
}
