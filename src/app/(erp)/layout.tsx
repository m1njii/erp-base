import type { ReactNode } from "react";
import { redirect } from "next/navigation";
import { obtenerSesionActual } from "@/server/security/sesion-actual";
import { obtenerContextoOperativo } from "@/features/caja-tc/actions";
import { ErpShell } from "@/components/erp/ErpShell";
import { ErrorState } from "@/components/feedback/ErrorState";

export const dynamic = "force-dynamic";

export default async function ErpLayout({
  children,
}: {
  children: ReactNode;
}) {
  const sesion = await obtenerSesionActual();

  if (!sesion) {
    redirect("/login");
  }

  if (sesion.rol === "CLIENTE") {
    redirect("/portal/catalogo");
  }

  const contextoRes = await obtenerContextoOperativo();

  if (!contextoRes.ok) {
    return (
      <div className="mx-auto max-w-xl px-4 py-12">
        <ErrorState
          title="No se pudo inicializar la sesion operativa"
          message={contextoRes.error.mensajeUsuario}
          code={contextoRes.error.codigo}
        />
      </div>
    );
  }

  return (
    <ErpShell contextoInicial={contextoRes.datos}>{children}</ErpShell>
  );
}
