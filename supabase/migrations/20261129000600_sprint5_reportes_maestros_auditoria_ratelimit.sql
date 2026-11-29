-- ============================================================================
-- Migracion 20261129000600: Sprint 5 - Adelanto en Separaciones, RPC Locales,
-- Rate Limiting de Login en BD y Visor de Auditoria
-- ============================================================================

-- 1. Agregar adelanto_usd a pedidos y exponerlo al final de v_pedidos_operativos
ALTER TABLE public.pedidos
  ADD COLUMN IF NOT EXISTS adelanto_usd numeric(12,2) NOT NULL DEFAULT 0.00
    CHECK (adelanto_usd >= 0);

GRANT SELECT (
  id, numero_pedido, empresa_id, almacen_id, cliente_id, vendedor_id, creado_por,
  origen_canal, tipo, estado, fecha_emision, fecha_despacho_programada,
  expira_separacion_en, condicion_venta, dias_vencimiento, modalidad_cobro_credito,
  lista_precio_id, moneda_facturacion, es_exportacion_fob, tc_tienda_aplicado,
  tc_sunat_aplicado, orden_compra_cliente, observaciones_despacho_pago,
  requiere_guia, punto_entrega_direccion, punto_entrega_ubigeo, receptor_nombre,
  receptor_dni, agencia_transporte_id, peso_total_kg, subtotal_usd, igv_usd,
  total_usd, subtotal_pen, igv_pen, total_pen, autorizado_condicion_por,
  autorizado_pedido_por, motivo_autorizacion_o_rechazo, idempotency_key,
  actualizado_en, adelanto_usd
) ON public.pedidos TO authenticated;

CREATE OR REPLACE VIEW public.v_pedidos_operativos
WITH (security_invoker = true) AS
SELECT
  p.id,
  p.numero_pedido,
  p.empresa_id,
  p.almacen_id,
  p.cliente_id,
  p.vendedor_id,
  p.creado_por,
  p.origen_canal,
  p.tipo,
  p.estado,
  p.fecha_emision,
  p.fecha_despacho_programada,
  p.expira_separacion_en,
  p.condicion_venta,
  p.dias_vencimiento,
  p.modalidad_cobro_credito,
  p.lista_precio_id,
  p.moneda_facturacion,
  p.es_exportacion_fob,
  p.tc_tienda_aplicado,
  p.tc_sunat_aplicado,
  p.orden_compra_cliente,
  p.observaciones_despacho_pago,
  p.requiere_guia,
  p.punto_entrega_direccion,
  p.punto_entrega_ubigeo,
  p.receptor_nombre,
  p.receptor_dni,
  p.agencia_transporte_id,
  p.peso_total_kg,
  p.subtotal_usd,
  p.igv_usd,
  p.total_usd,
  p.subtotal_pen,
  p.igv_pen,
  p.total_pen,
  CASE WHEN public.fn_rol_actual() = 'ADMIN' THEN public.fn_admin_pedido_costo_total(p.id) ELSE NULL END AS costo_total_usd,
  CASE WHEN public.fn_rol_actual() = 'ADMIN' THEN public.fn_admin_pedido_utilidad(p.id) ELSE NULL END AS utilidad_neta_usd,
  CASE WHEN public.fn_rol_actual() = 'ADMIN' THEN public.fn_admin_pedido_margen(p.id) ELSE NULL END AS porcentaje_utilidad,
  p.autorizado_condicion_por,
  p.autorizado_pedido_por,
  p.motivo_autorizacion_o_rechazo,
  p.idempotency_key,
  p.actualizado_en,
  p.adelanto_usd
FROM public.pedidos p;

-- 2. RPC para guardar locales/almacenes asegurando zona por defecto RECEP-01
CREATE OR REPLACE FUNCTION public.rpc_guardar_local_almacen(
  p_almacen_id uuid DEFAULT NULL,
  p_empresa_id uuid DEFAULT NULL,
  p_codigo_tienda varchar DEFAULT NULL,
  p_codigo_subalmacen varchar DEFAULT NULL,
  p_nombre varchar DEFAULT NULL,
  p_direccion varchar DEFAULT NULL,
  p_ubigeo char(6) DEFAULT NULL,
  p_visible_portal_cliente boolean DEFAULT true,
  p_activo boolean DEFAULT true
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_rol public.rol_sistema := public.fn_rol_actual();
  v_cod varchar(20);
  v_sub varchar(20);
  v_nom varchar(150);
  v_dir varchar(300);
  v_ubi char(6);
  v_out public.locales_almacenes%ROWTYPE;
  v_prev public.locales_almacenes%ROWTYPE;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION '[NO_AUTENTICADO] Sesion no autenticada.' USING ERRCODE = 'P0001';
  END IF;

  IF v_rol <> 'ADMIN' THEN
    RAISE EXCEPTION '[NO_AUTORIZADO] Solo ADMIN puede gestionar sedes y almacenes.' USING ERRCODE = 'P0001';
  END IF;

  v_cod := UPPER(TRIM(COALESCE(p_codigo_tienda, '')));
  v_sub := NULLIF(UPPER(TRIM(COALESCE(p_codigo_subalmacen, ''))), '');
  v_nom := TRIM(COALESCE(p_nombre, ''));
  v_dir := TRIM(COALESCE(p_direccion, ''));
  v_ubi := TRIM(COALESCE(p_ubigeo, ''))::char(6);

  IF LENGTH(v_cod) < 1 OR LENGTH(v_nom) < 2 OR LENGTH(v_dir) < 4 THEN
    RAISE EXCEPTION '[VALIDACION_FALLIDA] Codigo de tienda, nombre y direccion son obligatorios.' USING ERRCODE = 'P0001';
  END IF;

  IF v_ubi !~ '^[0-9]{6}$' THEN
    RAISE EXCEPTION '[VALIDACION_FALLIDA] El ubigeo debe tener 6 digitos numericos.' USING ERRCODE = 'P0001';
  END IF;

  IF p_almacen_id IS NULL THEN
    IF p_empresa_id IS NULL THEN
      RAISE EXCEPTION '[VALIDACION_FALLIDA] Indique la empresa propietaria de la sede.' USING ERRCODE = 'P0001';
    END IF;

    INSERT INTO public.locales_almacenes (
      empresa_id, codigo_tienda, codigo_subalmacen, nombre, direccion,
      ubigeo, visible_portal_cliente, activo
    ) VALUES (
      p_empresa_id, v_cod, v_sub, v_nom, v_dir, v_ubi,
      COALESCE(p_visible_portal_cliente, true), COALESCE(p_activo, true)
    )
    RETURNING * INTO v_out;

    INSERT INTO public.zonas_almacen (
      almacen_id, codigo_zona, nombre, pasillo, nivel, es_zona_defecto, activo
    ) VALUES (
      v_out.id, 'RECEP-01', 'Zona Recepcion por Defecto', 'P0', 'N1', true, true
    );

    INSERT INTO public.auditoria_eventos (
      usuario_id, rol_ejecutor, almacen_contexto_id, modulo, accion,
      entidad_tabla, entidad_id, motivo, estado_anterior, estado_nuevo
    ) VALUES (
      v_uid, v_rol, v_out.id, 'CONFIGURACION', 'CREAR_LOCAL',
      'locales_almacenes', v_out.id, 'Creacion de local ' || v_out.codigo_tienda || ': ' || v_out.nombre,
      NULL, jsonb_build_object('codigo_tienda', v_out.codigo_tienda, 'nombre', v_out.nombre, 'activo', v_out.activo)
    );
  ELSE
    SELECT * INTO v_prev FROM public.locales_almacenes WHERE id = p_almacen_id FOR UPDATE;
    IF NOT FOUND THEN
      RAISE EXCEPTION '[NO_ENCONTRADO] Sede no encontrada.' USING ERRCODE = 'P0001';
    END IF;

    UPDATE public.locales_almacenes
    SET codigo_tienda = v_cod,
        codigo_subalmacen = v_sub,
        nombre = v_nom,
        direccion = v_dir,
        ubigeo = v_ubi,
        visible_portal_cliente = COALESCE(p_visible_portal_cliente, visible_portal_cliente),
        activo = COALESCE(p_activo, activo)
    WHERE id = p_almacen_id
    RETURNING * INTO v_out;

    INSERT INTO public.auditoria_eventos (
      usuario_id, rol_ejecutor, almacen_contexto_id, modulo, accion,
      entidad_tabla, entidad_id, motivo, estado_anterior, estado_nuevo
    ) VALUES (
      v_uid, v_rol, v_out.id, 'CONFIGURACION', 'EDITAR_LOCAL',
      'locales_almacenes', v_out.id, 'Edicion de local ' || v_out.codigo_tienda || ': ' || v_out.nombre,
      jsonb_build_object('codigo_tienda', v_prev.codigo_tienda, 'nombre', v_prev.nombre, 'activo', v_prev.activo),
      jsonb_build_object('codigo_tienda', v_out.codigo_tienda, 'nombre', v_out.nombre, 'activo', v_out.activo)
    );
  END IF;

  RETURN jsonb_build_object(
    'id', v_out.id,
    'empresa_id', v_out.empresa_id,
    'codigo_tienda', v_out.codigo_tienda,
    'nombre', v_out.nombre,
    'activo', v_out.activo
  );
END;
$$;

REVOKE ALL ON FUNCTION public.rpc_guardar_local_almacen(uuid, uuid, varchar, varchar, varchar, varchar, char, boolean, boolean) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.rpc_guardar_local_almacen(uuid, uuid, varchar, varchar, varchar, varchar, char, boolean, boolean) TO authenticated;

-- 3. Tabla persistente de Rate Limiting para intentos fallidos de Login (compatible Vercel Serverless)
CREATE TABLE IF NOT EXISTS public.auth_login_intentos (
  clave varchar(200) PRIMARY KEY,
  intentos integer NOT NULL DEFAULT 0,
  primer_intento_en timestamptz NOT NULL DEFAULT now(),
  bloqueado_hasta timestamptz,
  actualizado_en timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.auth_login_intentos ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.auth_login_intentos FORCE ROW LEVEL SECURITY;
