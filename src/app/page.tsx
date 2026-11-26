import { redirect } from "next/navigation";
import { obtenerSesionActual } from "@/server/security/sesion-actual";

export const dynamic = "force-dynamic";

export default async function HomePage() {
  const sesion = await obtenerSesionActual();

  if (!sesion) {
    redirect("/login");
  }

  if (sesion.rol === "CLIENTE") {
    redirect("/portal/catalogo");
  }

  redirect("/menu");
}
