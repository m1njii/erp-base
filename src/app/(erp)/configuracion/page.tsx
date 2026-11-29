import { redirect } from "next/navigation";
import { obtenerContextoOperativo } from "@/features/caja-tc/actions";
import {
  listarConfiguracionMaestrosAction,
  listarDespachosYFlotaAction,
} from "@/features/almacen-zonas/actions";
import { obtenerConfiguracionOperativaAction } from "@/features/configuracion-operativa/actions";
import { ErrorState } from "@/components/feedback/ErrorState";
import { ConfiguracionClient } from "./_components/ConfiguracionClient";

export default async function ConfiguracionPage() {
  const contextoRes = await obtenerContextoOperativo();
  if (!contextoRes.ok) {
    redirect("/login");
  }

  const rol = contextoRes.datos.perfil.rol;
  if (rol !== "ADMIN" && rol !== "CAJA_CREDITOS") {
    return (
      <ErrorState
        title="Acceso restringido a Configuracion y Maestros"
        message={`Su rol (${rol}) no tiene autorizacion para consultar o modificar los parametros maestros del sistema.`}
        code="NO_AUTORIZADO"
      />
    );
  }

  const [maestrosRes, flotaRes, configOperativaRes] = await Promise.all([
    listarConfiguracionMaestrosAction(),
    listarDespachosYFlotaAction(null),
    rol === "ADMIN"
      ? obtenerConfiguracionOperativaAction(contextoRes.datos.empresa.id)
      : Promise.resolve(null),
  ]);

  const dataInicial = maestrosRes.ok
    ? {
        ...maestrosRes.datos,
        agencias: flotaRes.ok ? flotaRes.datos.agencias : [],
        choferes: flotaRes.ok ? flotaRes.datos.choferes : [],
      }
    : {
        empresas: [],
        almacenes: [],
        categorias: [],
        listasPrecios: [],
        series: [],
        usuarios: [],
        clientes: [],
        agencias: [],
        choferes: [],
      };

  return (
    <ConfiguracionClient
      contextoInicial={contextoRes.datos}
      dataInicial={dataInicial}
      configOperativaInicial={
        configOperativaRes && configOperativaRes.ok
          ? configOperativaRes.datos
          : null
      }
      errorInicial={maestrosRes.ok ? null : maestrosRes.error.mensajeUsuario}
    />
  );
}
