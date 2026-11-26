import { redirect } from "next/navigation";
import { obtenerContextoOperativo } from "@/features/caja-tc/actions";
import { MenuLauncher } from "./_components/MenuLauncher";

export const dynamic = "force-dynamic";

export default async function MenuPage() {
  const contextoRes = await obtenerContextoOperativo();
  if (!contextoRes.ok) {
    redirect("/login");
  }

  return <MenuLauncher contextoInicial={contextoRes.datos} />;
}
