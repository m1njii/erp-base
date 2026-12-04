-- ============================================================================
-- Fix 1: rpc_cerrar_caja usaba pedidos.creado_en (inexistente) en lugar de pedidos.fecha_emision
-- Fix 2: rpc_aperturar_caja_y_tc desactiva todos los tipos de cambio vigentes anteriores
--        de la sede/empresa (no solo los de p_fecha) + limpieza de historicos
-- ============================================================================

CREATE OR REPLACE FUNCTION public.rpc_cerrar_caja(
  p_almacen_id uuid,
  p_fecha date,
  p_efectivo_fisico_pen numeric(12,2),
  p_efectivo_fisico_usd numeric(12,2) DEFAULT 0,
  p_observaciones text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_rol public.rol_sistema := public.fn_rol_actual();
  v_apertura public.aperturas_caja%ROWTYPE;
  v_cont_ef_pen numeric(12,2) := 0;
  v_cont_ef_usd numeric(12,2) := 0;
  v_transf_pen numeric(12,2) := 0;
  v_transf_usd numeric(12,2) := 0;
  v_tarj_pen numeric(12,2) := 0;
  v_tarj_usd numeric(12,2) := 0;
  v_cred_pen numeric(12,2) := 0;
  v_cred_usd numeric(12,2) := 0;
  v_cob_ef_pen numeric(12,2) := 0;
  v_cob_ef_usd numeric(12,2) := 0;
  v_cob_tr_pen numeric(12,2) := 0;
  v_cob_tr_usd numeric(12,2) := 0;
  v_cob_tj_pen numeric(12,2) := 0;
  v_cob_tj_usd numeric(12,2) := 0;
  v_cob_lt_pen numeric(12,2) := 0;
  v_cob_lt_usd numeric(12,2) := 0;
  v_adelantos_usd numeric(12,2) := 0;
  v_esp_pen numeric(12,2) := 0;
  v_esp_usd numeric(12,2) := 0;
  v_dif_pen numeric(12,2) := 0;
  v_dif_usd numeric(12,2) := 0;
  v_resumen jsonb;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION '[NO_AUTENTICADO] Sesion no autenticada.' USING ERRCODE = 'P0001';
  END IF;

  IF v_rol NOT IN ('ADMIN', 'CAJA_CREDITOS') THEN
    RAISE EXCEPTION '[NO_AUTORIZADO] Solo ADMIN o CAJA_CREDITOS pueden cerrar caja.' USING ERRCODE = 'P0001';
  END IF;

  IF v_rol <> 'ADMIN' AND NOT (p_almacen_id = ANY(public.fn_almacenes_autorizados())) THEN
    RAISE EXCEPTION '[NO_AUTORIZADO] No tienes permisos en la sede seleccionada.' USING ERRCODE = 'P0001';
  END IF;

  IF COALESCE(p_efectivo_fisico_pen, 0) < 0 OR COALESCE(p_efectivo_fisico_usd, 0) < 0 THEN
    RAISE EXCEPTION '[VALIDACION_FALLIDA] El efectivo fisico contado no puede ser negativo.' USING ERRCODE = 'P0001';
  END IF;

  SELECT * INTO v_apertura
  FROM public.aperturas_caja
  WHERE almacen_id = p_almacen_id
    AND fecha = p_fecha
  ORDER BY (cajero_id = v_uid) DESC, abierta_en DESC
  LIMIT 1
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION '[REGLA_NEGOCIO] No existe apertura de caja registrada para la sede en la fecha %.', p_fecha USING ERRCODE = 'P0001';
  END IF;

  SELECT
    COALESCE(SUM(CASE WHEN condicion_venta = 'CONTADO' AND COALESCE(metodo_pago, 'EFECTIVO') = 'EFECTIVO' AND moneda = 'PEN' THEN total_pen ELSE 0 END), 0),
    COALESCE(SUM(CASE WHEN condicion_venta = 'CONTADO' AND COALESCE(metodo_pago, 'EFECTIVO') = 'EFECTIVO' AND moneda = 'USD' THEN total_usd ELSE 0 END), 0),
    COALESCE(SUM(CASE WHEN condicion_venta = 'CONTADO' AND metodo_pago IN ('TRANSFERENCIA', 'YAPE_PLIN', 'TRANSFERENCIA_YAPE_PLIN') AND moneda = 'PEN' THEN total_pen ELSE 0 END), 0),
    COALESCE(SUM(CASE WHEN condicion_venta = 'CONTADO' AND metodo_pago IN ('TRANSFERENCIA', 'YAPE_PLIN', 'TRANSFERENCIA_YAPE_PLIN') AND moneda = 'USD' THEN total_usd ELSE 0 END), 0),
    COALESCE(SUM(CASE WHEN condicion_venta = 'CONTADO' AND metodo_pago = 'TARJETA' AND moneda = 'PEN' THEN total_pen ELSE 0 END), 0),
    COALESCE(SUM(CASE WHEN condicion_venta = 'CONTADO' AND metodo_pago = 'TARJETA' AND moneda = 'USD' THEN total_usd ELSE 0 END), 0),
    COALESCE(SUM(CASE WHEN condicion_venta = 'CREDITO' AND moneda = 'PEN' THEN total_pen ELSE 0 END), 0),
    COALESCE(SUM(CASE WHEN condicion_venta = 'CREDITO' AND moneda = 'USD' THEN total_usd ELSE 0 END), 0)
  INTO v_cont_ef_pen, v_cont_ef_usd, v_transf_pen, v_transf_usd, v_tarj_pen, v_tarj_usd, v_cred_pen, v_cred_usd
  FROM public.comprobantes
  WHERE almacen_id = p_almacen_id
    AND (fecha_emision AT TIME ZONE 'America/Lima')::date = p_fecha
    AND tipo IN ('FACTURA', 'BOLETA')
    AND estado_tributario NOT IN ('ANULADO', 'RECHAZADO');

  SELECT
    COALESCE(SUM(CASE WHEN metodo_pago = 'EFECTIVO' AND moneda = 'PEN' THEN monto_original ELSE 0 END), 0),
    COALESCE(SUM(CASE WHEN metodo_pago = 'EFECTIVO' AND moneda = 'USD' THEN monto_original ELSE 0 END), 0),
    COALESCE(SUM(CASE WHEN metodo_pago IN ('TRANSFERENCIA', 'YAPE_PLIN') AND moneda = 'PEN' THEN monto_original ELSE 0 END), 0),
    COALESCE(SUM(CASE WHEN metodo_pago IN ('TRANSFERENCIA', 'YAPE_PLIN') AND moneda = 'USD' THEN monto_original ELSE 0 END), 0),
    COALESCE(SUM(CASE WHEN metodo_pago = 'TARJETA' AND moneda = 'PEN' THEN monto_original ELSE 0 END), 0),
    COALESCE(SUM(CASE WHEN metodo_pago = 'TARJETA' AND moneda = 'USD' THEN monto_original ELSE 0 END), 0),
    COALESCE(SUM(CASE WHEN metodo_pago = 'LETRA' AND moneda = 'PEN' THEN monto_original ELSE 0 END), 0),
    COALESCE(SUM(CASE WHEN metodo_pago = 'LETRA' AND moneda = 'USD' THEN monto_original ELSE 0 END), 0)
  INTO v_cob_ef_pen, v_cob_ef_usd, v_cob_tr_pen, v_cob_tr_usd, v_cob_tj_pen, v_cob_tj_usd, v_cob_lt_pen, v_cob_lt_usd
  FROM public.pagos_cobranzas
  WHERE almacen_id = p_almacen_id
    AND (fecha_pago AT TIME ZONE 'America/Lima')::date = p_fecha
    AND NOT COALESCE(anulado, false);

  SELECT COALESCE(SUM(adelanto_usd), 0)
  INTO v_adelantos_usd
  FROM public.pedidos
  WHERE almacen_id = p_almacen_id
    AND (fecha_emision AT TIME ZONE 'America/Lima')::date = p_fecha
    AND estado NOT IN ('FACTURADO', 'ANULADO', 'RECHAZADO')
    AND adelanto_usd > 0;

  v_esp_pen := ROUND(v_apertura.monto_apertura_pen + v_cont_ef_pen + v_cob_ef_pen, 2);
  v_esp_usd := ROUND(v_apertura.monto_apertura_usd + v_cont_ef_usd + v_cob_ef_usd + v_adelantos_usd, 2);
  v_dif_pen := ROUND(COALESCE(p_efectivo_fisico_pen, 0) - v_esp_pen, 2);
  v_dif_usd := ROUND(COALESCE(p_efectivo_fisico_usd, 0) - v_esp_usd, 2);

  v_resumen := jsonb_build_object(
    'apertura_pen', v_apertura.monto_apertura_pen,
    'apertura_usd', v_apertura.monto_apertura_usd,
    'contado_efectivo_pen', ROUND(v_cont_ef_pen + v_cob_ef_pen, 2),
    'contado_efectivo_usd', ROUND(v_cont_ef_usd + v_cob_ef_usd, 2),
    'transferencia_yape_plin_pen', ROUND(v_transf_pen + v_cob_tr_pen, 2),
    'transferencia_yape_plin_usd', ROUND(v_transf_usd + v_cob_tr_usd, 2),
    'tarjeta_pen', ROUND(v_tarj_pen + v_cob_tj_pen, 2),
    'tarjeta_usd', ROUND(v_tarj_usd + v_cob_tj_usd, 2),
    'credito_pen', ROUND(v_cred_pen, 2),
    'credito_usd', ROUND(v_cred_usd, 2),
    'letras_cobradas_pen', ROUND(v_cob_lt_pen, 2),
    'letras_cobradas_usd', ROUND(v_cob_lt_usd, 2),
    'adelantos_pedidos_usd', ROUND(v_adelantos_usd, 2),
    'esperado_efectivo_pen', v_esp_pen,
    'esperado_efectivo_usd', v_esp_usd,
    'efectivo_fisico_pen', ROUND(COALESCE(p_efectivo_fisico_pen, 0), 2),
    'efectivo_fisico_usd', ROUND(COALESCE(p_efectivo_fisico_usd, 0), 2),
    'diferencia_pen', v_dif_pen,
    'diferencia_usd', v_dif_usd
  );

  UPDATE public.aperturas_caja
  SET estado = 'CERRADA',
      cerrada_en = now(),
      cerrado_por = v_uid,
      monto_cierre_pen = ROUND(COALESCE(p_efectivo_fisico_pen, 0), 2),
      monto_cierre_usd = ROUND(COALESCE(p_efectivo_fisico_usd, 0), 2),
      efectivo_fisico_pen = ROUND(COALESCE(p_efectivo_fisico_pen, 0), 2),
      efectivo_fisico_usd = ROUND(COALESCE(p_efectivo_fisico_usd, 0), 2),
      esperado_efectivo_pen = v_esp_pen,
      esperado_efectivo_usd = v_esp_usd,
      diferencia_pen = v_dif_pen,
      diferencia_usd = v_dif_usd,
      resumen_cierre = v_resumen,
      observaciones = COALESCE(NULLIF(TRIM(COALESCE(p_observaciones, '')), ''), observaciones)
  WHERE id = v_apertura.id;

  INSERT INTO public.auditoria_eventos (
    usuario_id, rol_ejecutor, almacen_contexto_id, modulo, accion,
    entidad_tabla, entidad_id, motivo, estado_anterior, estado_nuevo
  ) VALUES (
    v_uid, v_rol, p_almacen_id, 'CAJA_TC', 'CERRAR_CAJA',
    'aperturas_caja', v_apertura.id,
    COALESCE(NULLIF(TRIM(COALESCE(p_observaciones, '')), ''), 'Cierre y arqueo diario de caja'),
    jsonb_build_object('estado', v_apertura.estado),
    v_resumen
  );

  RETURN v_resumen || jsonb_build_object('apertura_caja_id', v_apertura.id, 'estado', 'CERRADA');
END;
$$;

-- Actualizar rpc_aperturar_caja_y_tc para dejar vigente = false en todos los T.C. previos de la sede
CREATE OR REPLACE FUNCTION public.rpc_aperturar_caja_y_tc(
  p_empresa_id uuid,
  p_almacen_id uuid,
  p_fecha date,
  p_monto_apertura_pen numeric(12,2),
  p_tc_sunat_compra numeric(8,4),
  p_tc_sunat_venta numeric(8,4),
  p_tc_tienda_venta numeric(8,4),
  p_motivo varchar,
  p_pin_supervisor text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_rol public.rol_sistema := public.fn_rol_actual();
  v_tc_anterior public.tipos_cambio_diario%ROWTYPE;
  v_tc_id uuid;
  v_caja_id uuid;
  v_pin_valido boolean := false;
  v_monto_pen numeric(12,2) := COALESCE(p_monto_apertura_pen, 0);
  v_min_pen numeric(12,2) := 0;
  v_max_pen numeric(12,2) := 50000;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION '[NO_AUTENTICADO] Sesion no autenticada.' USING ERRCODE = 'P0001';
  END IF;

  IF v_rol NOT IN ('ADMIN', 'CAJA_CREDITOS') THEN
    RAISE EXCEPTION '[NO_AUTORIZADO] Solo ADMIN o CAJA_CREDITOS pueden aperturar caja o modificar el tipo de cambio.' USING ERRCODE = 'P0001';
  END IF;

  IF p_tc_sunat_compra <= 0 OR p_tc_sunat_venta <= 0 OR p_tc_tienda_venta <= 0 THEN
    RAISE EXCEPTION '[VALIDACION_FALLIDA] Los tipos de cambio deben ser mayores a cero.' USING ERRCODE = 'P0001';
  END IF;

  IF v_monto_pen < 0 THEN
    RAISE EXCEPTION '[VALIDACION_FALLIDA] El monto de apertura no puede ser negativo.' USING ERRCODE = 'P0001';
  END IF;

  SELECT
    COALESCE(caja_monto_minimo_pen, 0),
    COALESCE(caja_monto_maximo_pen, 50000)
  INTO v_min_pen, v_max_pen
  FROM public.configuracion_operativa_empresa
  WHERE empresa_id = p_empresa_id;

  IF v_min_pen IS NULL THEN v_min_pen := 0; END IF;
  IF v_max_pen IS NULL THEN v_max_pen := 50000; END IF;

  IF v_monto_pen < v_min_pen OR v_monto_pen > v_max_pen THEN
    RAISE EXCEPTION '[REGLA_NEGOCIO] El monto de apertura (S/ %) esta fuera del rango permitido configurado para la empresa (S/ % a S/ %).',
      TO_CHAR(v_monto_pen, 'FM999999990.00'),
      TO_CHAR(v_min_pen, 'FM999999990.00'),
      TO_CHAR(v_max_pen, 'FM999999990.00')
    USING ERRCODE = 'P0001';
  END IF;

  -- Verificar si ya existe T.C. vigente en el mismo dia (requiere PIN para cambiarlo)
  SELECT * INTO v_tc_anterior
  FROM public.tipos_cambio_diario
  WHERE empresa_id = p_empresa_id
    AND (almacen_id = p_almacen_id OR almacen_id IS NULL)
    AND fecha = p_fecha
    AND vigente = true
  ORDER BY almacen_id NULLS LAST
  LIMIT 1
  FOR UPDATE;

  IF FOUND THEN
    IF v_tc_anterior.tc_sunat_compra <> p_tc_sunat_compra
       OR v_tc_anterior.tc_sunat_venta <> p_tc_sunat_venta
       OR v_tc_anterior.tc_tienda_venta <> p_tc_tienda_venta THEN
      IF NULLIF(trim(COALESCE(p_pin_supervisor, '')), '') IS NULL THEN
        RAISE EXCEPTION '[NO_AUTORIZADO] Se requiere PIN de supervisor para modificar el Tipo de Cambio vigente del dia.' USING ERRCODE = 'P0001';
      END IF;

      SELECT EXISTS (
        SELECT 1
        FROM public.perfiles_usuario pu
        WHERE pu.activo = true
          AND pu.rol IN ('ADMIN', 'CAJA_CREDITOS')
          AND pu.pin_autorizacion_hash IS NOT NULL
          AND extensions.crypt(p_pin_supervisor, pu.pin_autorizacion_hash) = pu.pin_autorizacion_hash
      ) INTO v_pin_valido;

      IF NOT v_pin_valido THEN
        RAISE EXCEPTION '[NO_AUTORIZADO] PIN de supervisor invalido.' USING ERRCODE = 'P0001';
      END IF;
    END IF;
  END IF;

  -- Desactivar todos los T.C. vigentes anteriores de la sede (incluyendo dias pasados)
  UPDATE public.tipos_cambio_diario
  SET vigente = false
  WHERE empresa_id = p_empresa_id
    AND (almacen_id = p_almacen_id OR almacen_id IS NULL)
    AND vigente = true;

  INSERT INTO public.tipos_cambio_diario (
    empresa_id, almacen_id, fecha,
    tc_sunat_compra, tc_sunat_venta, tc_tienda_venta,
    autorizado_por, motivo_cambio, vigente
  ) VALUES (
    p_empresa_id, p_almacen_id, p_fecha,
    p_tc_sunat_compra, p_tc_sunat_venta, p_tc_tienda_venta,
    v_uid, NULLIF(trim(COALESCE(p_motivo, '')), ''), true
  )
  RETURNING id INTO v_tc_id;

  INSERT INTO public.aperturas_caja (
    almacen_id, fecha, cajero_id, tipo_cambio_id, monto_apertura_pen, estado
  ) VALUES (
    p_almacen_id, p_fecha, v_uid, v_tc_id, v_monto_pen, 'ABIERTA'
  )
  ON CONFLICT (almacen_id, fecha, cajero_id)
  DO UPDATE SET
    tipo_cambio_id = EXCLUDED.tipo_cambio_id,
    monto_apertura_pen = EXCLUDED.monto_apertura_pen,
    estado = 'ABIERTA',
    cerrada_en = NULL,
    cerrado_por = NULL,
    efectivo_fisico_pen = NULL,
    efectivo_fisico_usd = NULL,
    diferencia_pen = NULL,
    diferencia_usd = NULL
  RETURNING id INTO v_caja_id;

  INSERT INTO public.auditoria_eventos (
    usuario_id, rol_ejecutor, almacen_contexto_id, modulo, accion,
    entidad_tabla, entidad_id, motivo, estado_anterior, estado_nuevo
  ) VALUES (
    v_uid, v_rol, p_almacen_id, 'CAJA_TC',
    CASE WHEN v_tc_anterior.id IS NOT NULL THEN 'CAMBIO_TC_MANUAL' ELSE 'APERTURA_CAJA_TC' END,
    'tipos_cambio_diario', v_tc_id,
    COALESCE(NULLIF(trim(p_motivo), ''), 'Apertura diaria de caja y T.C.'),
    CASE WHEN v_tc_anterior.id IS NOT NULL THEN jsonb_build_object(
      'tc_sunat_compra', v_tc_anterior.tc_sunat_compra,
      'tc_sunat_venta', v_tc_anterior.tc_sunat_venta,
      'tc_tienda_venta', v_tc_anterior.tc_tienda_venta
    ) ELSE NULL END,
    jsonb_build_object(
      'tc_sunat_compra', p_tc_sunat_compra,
      'tc_sunat_venta', p_tc_sunat_venta,
      'tc_tienda_venta', p_tc_tienda_venta,
      'monto_apertura_pen', v_monto_pen
    )
  );

  RETURN jsonb_build_object(
    'tipo_cambio_id', v_tc_id,
    'apertura_caja_id', v_caja_id,
    'almacen_id', p_almacen_id,
    'fecha', p_fecha,
    'tc_sunat_compra', p_tc_sunat_compra,
    'tc_sunat_venta', p_tc_sunat_venta,
    'tc_tienda_venta', p_tc_tienda_venta,
    'monto_apertura_pen', v_monto_pen
  );
END;
$$;

-- Limpiar historicos previos dejando vigente = true solo en el mas reciente por sede/empresa
WITH ranked AS (
  SELECT id,
         ROW_NUMBER() OVER (
           PARTITION BY empresa_id, almacen_id
           ORDER BY fecha DESC, creado_en DESC
         ) AS rn
  FROM public.tipos_cambio_diario
  WHERE vigente = true
)
UPDATE public.tipos_cambio_diario tc
SET vigente = false
FROM ranked r
WHERE tc.id = r.id
  AND r.rn > 1;
