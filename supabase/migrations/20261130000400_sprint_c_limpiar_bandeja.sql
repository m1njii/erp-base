-- ============================================================================
-- Migracion 20261130000400: Limpieza selectiva de Bandeja por Estado (solo ADMIN)
-- ============================================================================

ALTER TABLE public.pedidos
  ADD COLUMN IF NOT EXISTS oculto_bandeja boolean NOT NULL DEFAULT false;

CREATE INDEX IF NOT EXISTS idx_pedidos_oculto_bandeja
  ON public.pedidos (oculto_bandeja, almacen_id, estado, fecha_emision DESC);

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
  actualizado_en, adelanto_usd, tipo_transporte, oculto_bandeja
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
  p.adelanto_usd,
  p.tipo_transporte,
  p.oculto_bandeja
FROM public.pedidos p;

CREATE OR REPLACE FUNCTION public.rpc_limpiar_bandeja_por_estado(
  p_estados text[],
  p_almacen_id uuid DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_rol public.rol_sistema := public.fn_rol_actual();
  v_limpiados integer := 0;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION '[NO_AUTENTICADO] Sesion no autenticada.' USING ERRCODE = 'P0001';
  END IF;

  IF v_rol <> 'ADMIN' THEN
    RAISE EXCEPTION '[NO_AUTORIZADO] Solo el rol ADMIN puede limpiar la bandeja de ventas.' USING ERRCODE = 'P0001';
  END IF;

  IF p_estados IS NULL OR array_length(p_estados, 1) IS NULL OR array_length(p_estados, 1) = 0 THEN
    RAISE EXCEPTION '[VALIDACION_FALLIDA] Selecciona al menos un estado para limpiar.' USING ERRCODE = 'P0001';
  END IF;

  UPDATE public.pedidos
  SET oculto_bandeja = true
  WHERE oculto_bandeja = false
    AND estado::text = ANY(p_estados)
    AND (p_almacen_id IS NULL OR almacen_id = p_almacen_id);

  GET DIAGNOSTICS v_limpiados = ROW_COUNT;

  INSERT INTO public.auditoria_eventos (
    usuario_id, rol_ejecutor, almacen_contexto_id, modulo, accion,
    entidad_tabla, motivo, estado_nuevo
  ) VALUES (
    v_uid, v_rol, p_almacen_id, 'VENTAS_BANDEJA', 'LIMPIAR_BANDEJA',
    'pedidos',
    'Limpieza selectiva de bandeja por estados (' || array_to_string(p_estados, ', ') || ')',
    jsonb_build_object('estados', p_estados, 'almacen_id', p_almacen_id, 'limpiados', v_limpiados)
  );

  RETURN jsonb_build_object(
    'limpiados', v_limpiados,
    'estados', p_estados
  );
END;
$$;

REVOKE ALL ON FUNCTION public.rpc_limpiar_bandeja_por_estado(text[], uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.rpc_limpiar_bandeja_por_estado(text[], uuid) TO authenticated;
