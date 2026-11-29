"use client";

import { useEffect, useState } from "react";
import {
  guardarAgenciaAction,
  guardarChoferAction,
  guardarListaPrecioAction,
  guardarLocalAction,
  guardarSerieAction,
} from "@/features/configuracion-maestros/actions";
import type { AlmacenDTO } from "@/server/security/redact";
import type {
  AgenciaFlotaDTO,
  ChoferFlotaDTO,
} from "../../almacen/despachos/_components/DespachosClient";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import type { MaestrosConfigData } from "./ConfiguracionClient";

export type MaestroModalState =
  | { tipo: "local"; item: AlmacenDTO | null }
  | { tipo: "serie"; item: MaestrosConfigData["series"][number] | null }
  | { tipo: "lista"; item: MaestrosConfigData["listasPrecios"][number] | null }
  | { tipo: "agencia"; item: AgenciaFlotaDTO | null }
  | { tipo: "chofer"; item: ChoferFlotaDTO | null };

const TIPOS_SERIE = [
  "FACTURA",
  "BOLETA",
  "NOTA_CREDITO",
  "NOTA_DEBITO",
  "GUIA_ELECTRONICA",
  "GUIA_FISICA",
  "NOTA_INGRESO",
  "TRASLADO",
] as const;

export function MaestrosCrudModal({
  modal,
  onClose,
  empresas,
  almacenes,
  onSaved,
}: {
  modal: MaestroModalState | null;
  onClose: () => void;
  empresas: Array<{ id: string; codigo: string; razon_social: string }>;
  almacenes: AlmacenDTO[];
  onSaved: (mensaje: string) => Promise<void>;
}) {
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Campos Local
  const [locEmpresaId, setLocEmpresaId] = useState(empresas[0]?.id ?? "");
  const [locCodigo, setLocCodigo] = useState("");
  const [locSub, setLocSub] = useState("");
  const [locNombre, setLocNombre] = useState("");
  const [locDireccion, setLocDireccion] = useState("");
  const [locUbigeo, setLocUbigeo] = useState("150103");
  const [locVisiblePortal, setLocVisiblePortal] = useState(true);
  const [locActivo, setLocActivo] = useState(true);

  // Campos Serie
  const [serEmpresaId, setSerEmpresaId] = useState(empresas[0]?.id ?? "");
  const [serAlmacenId, setSerAlmacenId] = useState(almacenes[0]?.id ?? "");
  const [serTipo, setSerTipo] = useState<(typeof TIPOS_SERIE)[number]>("FACTURA");
  const [serCodigo, setSerCodigo] = useState("");
  const [serCorr, setSerCorr] = useState("0");
  const [serElectronica, setSerElectronica] = useState(true);
  const [serActivo, setSerActivo] = useState(true);

  // Campos Lista de Precios
  const [lpCodigo, setLpCodigo] = useState("");
  const [lpNombre, setLpNombre] = useState("");
  const [lpMoneda, setLpMoneda] = useState<"USD" | "PEN">("USD");
  const [lpIgv, setLpIgv] = useState(true);
  const [lpDesc, setLpDesc] = useState("0");
  const [lpOrden, setLpOrden] = useState("1");
  const [lpActivo, setLpActivo] = useState(true);

  // Campos Agencia
  const [agRuc, setAgRuc] = useState("");
  const [agRazon, setAgRazon] = useState("");
  const [agDir, setAgDir] = useState("");
  const [agTel, setAgTel] = useState("");
  const [agMtc, setAgMtc] = useState("");
  const [agActivo, setAgActivo] = useState(true);

  // Campos Chofer
  const [chDni, setChDni] = useState("");
  const [chNombres, setChNombres] = useState("");
  const [chLicencia, setChLicencia] = useState("");
  const [chPlacaTracto, setChPlacaTracto] = useState("");
  const [chPlacaCarreta, setChPlacaCarreta] = useState("");
  const [chMarca, setChMarca] = useState("");
  const [chCarga, setChCarga] = useState("");
  const [chCert, setChCert] = useState("");
  const [chActivo, setChActivo] = useState(true);

  useEffect(() => {
    setError(null);
    if (!modal) return;
    if (modal.tipo === "local") {
      const it = modal.item;
      setLocEmpresaId(it?.empresa_id ?? empresas[0]?.id ?? "");
      setLocCodigo(it?.codigo_tienda ?? "");
      setLocSub(it?.codigo_subalmacen ?? "");
      setLocNombre(it?.nombre ?? "");
      setLocDireccion(it?.direccion ?? "");
      setLocUbigeo(it?.ubigeo ?? "150103");
      setLocVisiblePortal(true);
      setLocActivo(true);
    } else if (modal.tipo === "serie") {
      const it = modal.item;
      setSerEmpresaId(it?.empresa_id ?? empresas[0]?.id ?? "");
      setSerAlmacenId(it?.almacen_id ?? almacenes[0]?.id ?? "");
      setSerTipo(
        (it?.tipo_documento as (typeof TIPOS_SERIE)[number] | undefined) ??
          "FACTURA"
      );
      setSerCodigo(it?.serie ?? "");
      setSerCorr(it ? String(it.ultimo_correlativo) : "0");
      setSerElectronica(it ? it.es_electronica : true);
      setSerActivo(it ? it.activo : true);
    } else if (modal.tipo === "lista") {
      const it = modal.item;
      setLpCodigo(it?.codigo ?? "");
      setLpNombre(it?.nombre ?? "");
      setLpMoneda((it?.moneda_base as "USD" | "PEN" | undefined) ?? "USD");
      setLpIgv(it ? it.incluye_igv : true);
      setLpDesc(it ? String(it.porcentaje_descuento_referencia) : "0");
      setLpOrden(it ? String(it.orden_visual) : "1");
      setLpActivo(true);
    } else if (modal.tipo === "agencia") {
      const it = modal.item;
      setAgRuc(it?.ruc ?? "");
      setAgRazon(it?.razon_social ?? "");
      setAgDir(it?.direccion_agencia ?? "");
      setAgTel(it?.telefono ?? "");
      setAgMtc(it?.registro_mtc ?? "");
      setAgActivo(true);
    } else if (modal.tipo === "chofer") {
      const it = modal.item;
      setChDni(it?.dni_conductor ?? "");
      setChNombres(it?.nombres_conductor ?? "");
      setChLicencia(it?.licencia_conducir ?? "");
      setChPlacaTracto(it?.placa_tracto ?? "");
      setChPlacaCarreta(it?.placa_carreta ?? "");
      setChMarca(it?.marca_vehiculo ?? "");
      setChCarga(it?.carga_util_kg ? String(it.carga_util_kg) : "");
      setChCert(it?.certificado_habilitacion ?? "");
      setChActivo(true);
    }
  }, [modal, empresas, almacenes]);

  const titulos: Record<MaestroModalState["tipo"], { crear: string; editar: string }> = {
    local: { crear: "Nuevo Local / Sede", editar: "Editar Local / Sede" },
    serie: { crear: "Nueva Serie SUNAT", editar: "Editar Serie SUNAT" },
    lista: { crear: "Nueva Lista de Precios", editar: "Editar Lista de Precios" },
    agencia: { crear: "Nueva Agencia de Transporte", editar: "Editar Agencia de Transporte" },
    chofer: { crear: "Nuevo Chofer / Vehiculo", editar: "Editar Chofer / Vehiculo" },
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!modal) return;
    setError(null);
    setGuardando(true);
    try {
      if (modal.tipo === "local") {
        const res = await guardarLocalAction({
          id: modal.item?.id ?? null,
          empresaId: locEmpresaId,
          codigoTienda: locCodigo.trim().toUpperCase(),
          codigoSubalmacen: locSub.trim() || null,
          nombre: locNombre.trim(),
          direccion: locDireccion.trim(),
          ubigeo: locUbigeo.trim(),
          visiblePortalCliente: locVisiblePortal,
          activo: locActivo,
        });
        if (!res.ok) {
          setError(res.error.mensajeUsuario);
          return;
        }
        await onSaved(
          `Local ${res.datos.codigo_tienda} (${res.datos.nombre}) guardado correctamente.`
        );
      } else if (modal.tipo === "serie") {
        const res = await guardarSerieAction({
          id: modal.item?.id ?? null,
          empresaId: serEmpresaId,
          almacenId: serAlmacenId,
          tipoDocumento: serTipo,
          serie: serCodigo.trim().toUpperCase(),
          ultimoCorrelativo: Number.parseInt(serCorr, 10) || 0,
          esElectronica: serElectronica,
          activo: serActivo,
        });
        if (!res.ok) {
          setError(res.error.mensajeUsuario);
          return;
        }
        await onSaved(`Serie ${res.datos.serie} guardada correctamente.`);
      } else if (modal.tipo === "lista") {
        const res = await guardarListaPrecioAction({
          id: modal.item?.id ?? null,
          codigo: lpCodigo.trim().toUpperCase(),
          nombre: lpNombre.trim(),
          monedaBase: lpMoneda,
          incluyeIgv: lpIgv,
          porcentajeDescuentoReferencia: Number(lpDesc || 0),
          ordenVisual: Number.parseInt(lpOrden, 10) || 1,
          activo: lpActivo,
        });
        if (!res.ok) {
          setError(res.error.mensajeUsuario);
          return;
        }
        await onSaved(`Lista de precios ${res.datos.codigo} guardada correctamente.`);
      } else if (modal.tipo === "agencia") {
        const res = await guardarAgenciaAction({
          id: modal.item?.id ?? null,
          ruc: agRuc.trim(),
          razonSocial: agRazon.trim(),
          direccionAgencia: agDir.trim(),
          telefono: agTel.trim() || null,
          registroMtc: agMtc.trim() || null,
          activo: agActivo,
        });
        if (!res.ok) {
          setError(res.error.mensajeUsuario);
          return;
        }
        await onSaved(`Agencia RUC ${res.datos.ruc} guardada correctamente.`);
      } else if (modal.tipo === "chofer") {
        const res = await guardarChoferAction({
          id: modal.item?.id ?? null,
          dniConductor: chDni.trim(),
          nombresConductor: chNombres.trim(),
          licenciaConducir: chLicencia.trim().toUpperCase(),
          placaTracto: chPlacaTracto.trim().toUpperCase(),
          placaCarreta: chPlacaCarreta.trim().toUpperCase() || null,
          marcaVehiculo: chMarca.trim() || null,
          cargaUtilKg: chCarga.trim() ? Number(chCarga) : null,
          certificadoHabilitacion: chCert.trim() || null,
          activo: chActivo,
        });
        if (!res.ok) {
          setError(res.error.mensajeUsuario);
          return;
        }
        await onSaved(
          `Chofer / placa ${res.datos.placa_tracto} guardado correctamente.`
        );
      }
      onClose();
    } finally {
      setGuardando(false);
    }
  };

  return (
    <Dialog
      open={Boolean(modal)}
      onClose={onClose}
      title={
        modal
          ? modal.item
            ? titulos[modal.tipo].editar
            : titulos[modal.tipo].crear
          : ""
      }
      description="Los cambios actualizan inmediatamente las listas operativas y generan registro de auditoria."
      footer={
        <>
          <Button type="button" variant="outline" onClick={onClose}>
            Cancelar
          </Button>
          <Button
            type="submit"
            form="form-maestro-crud"
            variant="brand"
            loading={guardando}
          >
            Guardar
          </Button>
        </>
      }
    >
      <form id="form-maestro-crud" onSubmit={handleSubmit} className="space-y-3">
        {error ? (
          <div
            role="alert"
            className="rounded-[var(--radius-control)] border border-[var(--status-danger-border)] bg-[var(--status-danger-bg)] px-3 py-2 text-xs font-medium text-[var(--status-danger-fg)]"
          >
            {error}
          </div>
        ) : null}

        {modal?.tipo === "local" ? (
          <>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="space-y-1">
                <label htmlFor="m-loc-codigo" className="text-xs font-semibold">
                  Codigo Tienda *
                </label>
                <Input
                  id="m-loc-codigo"
                  value={locCodigo}
                  onChange={(e) => setLocCodigo(e.target.value.toUpperCase())}
                  placeholder="11"
                  maxLength={20}
                  required
                />
              </div>
              <div className="space-y-1">
                <label htmlFor="m-loc-sub" className="text-xs font-semibold">
                  Subalmacen (opcional)
                </label>
                <Input
                  id="m-loc-sub"
                  value={locSub}
                  onChange={(e) => setLocSub(e.target.value.toUpperCase())}
                  placeholder="ALM-01"
                  maxLength={20}
                />
              </div>
            </div>
            <div className="space-y-1">
              <label htmlFor="m-loc-nombre" className="text-xs font-semibold">
                Nombre de Sede *
              </label>
              <Input
                id="m-loc-nombre"
                value={locNombre}
                onChange={(e) => setLocNombre(e.target.value)}
                placeholder="SEDE SURCO"
                maxLength={150}
                required
              />
            </div>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <div className="space-y-1 sm:col-span-2">
                <label htmlFor="m-loc-dir" className="text-xs font-semibold">
                  Direccion *
                </label>
                <Input
                  id="m-loc-dir"
                  value={locDireccion}
                  onChange={(e) => setLocDireccion(e.target.value)}
                  maxLength={300}
                  required
                />
              </div>
              <div className="space-y-1">
                <label htmlFor="m-loc-ubigeo" className="text-xs font-semibold">
                  Ubigeo (6 digitos) *
                </label>
                <Input
                  id="m-loc-ubigeo"
                  value={locUbigeo}
                  onChange={(e) => setLocUbigeo(e.target.value)}
                  maxLength={6}
                  className="font-tabular"
                  required
                />
              </div>
            </div>
            <div className="flex flex-wrap gap-4 pt-1 text-xs">
              <label className="flex min-h-10 items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={locVisiblePortal}
                  onChange={(e) => setLocVisiblePortal(e.target.checked)}
                />
                <span>Visible en Portal Cliente</span>
              </label>
              <label className="flex min-h-10 items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={locActivo}
                  onChange={(e) => setLocActivo(e.target.checked)}
                />
                <span>Sede Activa</span>
              </label>
            </div>
          </>
        ) : null}

        {modal?.tipo === "serie" ? (
          <>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="space-y-1">
                <label htmlFor="m-ser-alm" className="text-xs font-semibold">
                  Sede *
                </label>
                <Select
                  id="m-ser-alm"
                  value={serAlmacenId}
                  onChange={(e) => setSerAlmacenId(e.target.value)}
                  required
                >
                  {almacenes.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.codigo_tienda} - {a.nombre}
                    </option>
                  ))}
                </Select>
              </div>
              <div className="space-y-1">
                <label htmlFor="m-ser-tipo" className="text-xs font-semibold">
                  Tipo de Documento *
                </label>
                <Select
                  id="m-ser-tipo"
                  value={serTipo}
                  onChange={(e) =>
                    setSerTipo(e.target.value as (typeof TIPOS_SERIE)[number])
                  }
                >
                  {TIPOS_SERIE.map((t) => (
                    <option key={t} value={t}>
                      {t}
                    </option>
                  ))}
                </Select>
              </div>
            </div>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="space-y-1">
                <label htmlFor="m-ser-codigo" className="text-xs font-semibold">
                  Serie *
                </label>
                <Input
                  id="m-ser-codigo"
                  value={serCodigo}
                  onChange={(e) => setSerCodigo(e.target.value.toUpperCase())}
                  placeholder="F011 / B011 / T011"
                  maxLength={6}
                  className="font-tabular"
                  required
                />
              </div>
              <div className="space-y-1">
                <label htmlFor="m-ser-corr" className="text-xs font-semibold">
                  Ultimo Correlativo
                </label>
                <Input
                  id="m-ser-corr"
                  type="number"
                  min={0}
                  value={serCorr}
                  onChange={(e) => setSerCorr(e.target.value)}
                  className="font-tabular"
                  required
                />
              </div>
            </div>
            <div className="flex flex-wrap gap-4 pt-1 text-xs">
              <label className="flex min-h-10 items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={serElectronica}
                  onChange={(e) => setSerElectronica(e.target.checked)}
                />
                <span>Serie Electronica SUNAT</span>
              </label>
              <label className="flex min-h-10 items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={serActivo}
                  onChange={(e) => setSerActivo(e.target.checked)}
                />
                <span>Serie Activa</span>
              </label>
            </div>
          </>
        ) : null}

        {modal?.tipo === "lista" ? (
          <>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="space-y-1">
                <label htmlFor="m-lp-codigo" className="text-xs font-semibold">
                  Codigo *
                </label>
                <Input
                  id="m-lp-codigo"
                  value={lpCodigo}
                  onChange={(e) => setLpCodigo(e.target.value.toUpperCase())}
                  placeholder="ESPECIAL"
                  maxLength={20}
                  required
                />
              </div>
              <div className="space-y-1">
                <label htmlFor="m-lp-moneda" className="text-xs font-semibold">
                  Moneda Base
                </label>
                <Select
                  id="m-lp-moneda"
                  value={lpMoneda}
                  onChange={(e) => setLpMoneda(e.target.value as "USD" | "PEN")}
                >
                  <option value="USD">USD</option>
                  <option value="PEN">PEN</option>
                </Select>
              </div>
            </div>
            <div className="space-y-1">
              <label htmlFor="m-lp-nombre" className="text-xs font-semibold">
                Nombre de Lista *
              </label>
              <Input
                id="m-lp-nombre"
                value={lpNombre}
                onChange={(e) => setLpNombre(e.target.value)}
                placeholder="Distribuidor Autorizado"
                maxLength={80}
                required
              />
            </div>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="space-y-1">
                <label htmlFor="m-lp-desc" className="text-xs font-semibold">
                  Descuento Referencial (%)
                </label>
                <Input
                  id="m-lp-desc"
                  type="number"
                  min={0}
                  max={95}
                  step="0.01"
                  value={lpDesc}
                  onChange={(e) => setLpDesc(e.target.value)}
                  className="font-tabular"
                />
              </div>
              <div className="space-y-1">
                <label htmlFor="m-lp-orden" className="text-xs font-semibold">
                  Orden Visual
                </label>
                <Input
                  id="m-lp-orden"
                  type="number"
                  min={1}
                  max={99}
                  value={lpOrden}
                  onChange={(e) => setLpOrden(e.target.value)}
                  className="font-tabular"
                />
              </div>
            </div>
            <div className="flex flex-wrap gap-4 pt-1 text-xs">
              <label className="flex min-h-10 items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={lpIgv}
                  onChange={(e) => setLpIgv(e.target.checked)}
                />
                <span>Precios incluyen IGV</span>
              </label>
              <label className="flex min-h-10 items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={lpActivo}
                  onChange={(e) => setLpActivo(e.target.checked)}
                />
                <span>Lista Activa</span>
              </label>
            </div>
          </>
        ) : null}

        {modal?.tipo === "agencia" ? (
          <>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <div className="space-y-1">
                <label htmlFor="m-ag-ruc" className="text-xs font-semibold">
                  RUC (11 digitos) *
                </label>
                <Input
                  id="m-ag-ruc"
                  value={agRuc}
                  onChange={(e) => setAgRuc(e.target.value)}
                  maxLength={11}
                  className="font-tabular"
                  required
                />
              </div>
              <div className="space-y-1 sm:col-span-2">
                <label htmlFor="m-ag-razon" className="text-xs font-semibold">
                  Razon Social *
                </label>
                <Input
                  id="m-ag-razon"
                  value={agRazon}
                  onChange={(e) => setAgRazon(e.target.value)}
                  maxLength={200}
                  required
                />
              </div>
            </div>
            <div className="space-y-1">
              <label htmlFor="m-ag-dir" className="text-xs font-semibold">
                Direccion Agencia *
              </label>
              <Input
                id="m-ag-dir"
                value={agDir}
                onChange={(e) => setAgDir(e.target.value)}
                maxLength={300}
                required
              />
            </div>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="space-y-1">
                <label htmlFor="m-ag-tel" className="text-xs font-semibold">
                  Telefono
                </label>
                <Input
                  id="m-ag-tel"
                  value={agTel}
                  onChange={(e) => setAgTel(e.target.value)}
                  maxLength={30}
                />
              </div>
              <div className="space-y-1">
                <label htmlFor="m-ag-mtc" className="text-xs font-semibold">
                  Registro MTC
                </label>
                <Input
                  id="m-ag-mtc"
                  value={agMtc}
                  onChange={(e) => setAgMtc(e.target.value)}
                  maxLength={40}
                />
              </div>
            </div>
            <label className="flex min-h-10 items-center gap-2 text-xs cursor-pointer">
              <input
                type="checkbox"
                checked={agActivo}
                onChange={(e) => setAgActivo(e.target.checked)}
              />
              <span>Agencia Activa</span>
            </label>
          </>
        ) : null}

        {modal?.tipo === "chofer" ? (
          <>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="space-y-1">
                <label htmlFor="m-ch-dni" className="text-xs font-semibold">
                  DNI Conductor *
                </label>
                <Input
                  id="m-ch-dni"
                  value={chDni}
                  onChange={(e) => setChDni(e.target.value)}
                  maxLength={12}
                  className="font-tabular"
                  required
                />
              </div>
              <div className="space-y-1">
                <label htmlFor="m-ch-lic" className="text-xs font-semibold">
                  Licencia Conducir *
                </label>
                <Input
                  id="m-ch-lic"
                  value={chLicencia}
                  onChange={(e) => setChLicencia(e.target.value.toUpperCase())}
                  maxLength={20}
                  className="font-tabular"
                  required
                />
              </div>
            </div>
            <div className="space-y-1">
              <label htmlFor="m-ch-nom" className="text-xs font-semibold">
                Nombres y Apellidos *
              </label>
              <Input
                id="m-ch-nom"
                value={chNombres}
                onChange={(e) => setChNombres(e.target.value)}
                maxLength={150}
                required
              />
            </div>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <div className="space-y-1">
                <label htmlFor="m-ch-placa" className="text-xs font-semibold">
                  Placa Tracto *
                </label>
                <Input
                  id="m-ch-placa"
                  value={chPlacaTracto}
                  onChange={(e) =>
                    setChPlacaTracto(e.target.value.toUpperCase())
                  }
                  maxLength={15}
                  className="font-tabular"
                  required
                />
              </div>
              <div className="space-y-1">
                <label htmlFor="m-ch-carreta" className="text-xs font-semibold">
                  Placa Carreta
                </label>
                <Input
                  id="m-ch-carreta"
                  value={chPlacaCarreta}
                  onChange={(e) =>
                    setChPlacaCarreta(e.target.value.toUpperCase())
                  }
                  maxLength={15}
                  className="font-tabular"
                />
              </div>
              <div className="space-y-1">
                <label htmlFor="m-ch-marca" className="text-xs font-semibold">
                  Marca Vehiculo
                </label>
                <Input
                  id="m-ch-marca"
                  value={chMarca}
                  onChange={(e) => setChMarca(e.target.value)}
                  maxLength={60}
                />
              </div>
            </div>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="space-y-1">
                <label htmlFor="m-ch-carga" className="text-xs font-semibold">
                  Carga Util (kg)
                </label>
                <Input
                  id="m-ch-carga"
                  type="number"
                  min={0}
                  step="0.01"
                  value={chCarga}
                  onChange={(e) => setChCarga(e.target.value)}
                  className="font-tabular"
                />
              </div>
              <div className="space-y-1">
                <label htmlFor="m-ch-cert" className="text-xs font-semibold">
                  Cert. Habilitacion Vehicular
                </label>
                <Input
                  id="m-ch-cert"
                  value={chCert}
                  onChange={(e) => setChCert(e.target.value)}
                  maxLength={40}
                />
              </div>
            </div>
            <label className="flex min-h-10 items-center gap-2 text-xs cursor-pointer">
              <input
                type="checkbox"
                checked={chActivo}
                onChange={(e) => setChActivo(e.target.checked)}
              />
              <span>Conductor / Vehiculo Activo</span>
            </label>
          </>
        ) : null}
      </form>
    </Dialog>
  );
}
