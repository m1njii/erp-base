-- ============================================================================
-- Migracion 20261129000500: Sprint 4 - Topes/Cierre de Caja, Cobranzas/Letras
-- e Importaciones por Contenedor/Folder SUNAT
-- ============================================================================

-- 1. Ampliar aperturas_caja y comprobantes para arqueo y desglose por metodo
ALTER TABLE public.aperturas_caja
  ADD COLUMN IF NOT EXISTS efectivo_fisico_pen numeric(12,2),
  ADD COLUMN IF NOT EXISTS efectivo_fisico_usd numeric(12,2),
  ADD COLUMN IF NOT EXISTS esperado_efectivo_pen numeric(12,2),
  ADD COLUMN IF NOT EXISTS esperado_efectivo_usd numeric(12,2),
  ADD COLUMN IF NOT EXISTS diferencia_pen numeric(12,2),
  ADD COLUMN IF NOT EXISTS diferencia_usd numeric(12,2),
  ADD COLUMN IF NOT EXISTS resumen_cierre jsonb,
  ADD COLUMN IF NOT EXISTS cerrado_por uuid REFERENCES public.perfiles_usuario(id) ON DELETE SET NULL;

ALTER TABLE public.comprobantes
  ADD COLUMN IF NOT EXISTS metodo_pago varchar(30);

UPDATE public.comprobantes
SET metodo_pago = CASE
  WHEN condicion_venta = 'CREDITO' THEN 'CREDITO'
  ELSE 'EFECTIVO'
END
WHERE metodo_pago IS NULL;

ALTER TABLE public.comprobantes
  ALTER COLUMN metodo_pago SET DEFAULT 'EFECTIVO';

-- 2. Actualizar rpc_aperturar_caja_y_tc para respetar caja_monto_minimo_pen y caja_monto_maximo_pen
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

  -- Bloquear registro vigente del dia si existe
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

    UPDATE public.tipos_cambio_diario
    SET vigente = false
    WHERE id = v_tc_anterior.id;
  END IF;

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

-- 3. Tabla de Cobranzas y Letras vinculada a comprobantes y clientes
CREATE TABLE IF NOT EXISTS public.pagos_cobranzas (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  empresa_id uuid NOT NULL REFERENCES public.empresas(id) ON DELETE RESTRICT,
  almacen_id uuid NOT NULL REFERENCES public.locales_almacenes(id) ON DELETE RESTRICT,
  cliente_id uuid NOT NULL REFERENCES public.clientes(id) ON DELETE RESTRICT,
  comprobante_id uuid NOT NULL REFERENCES public.comprobantes(id) ON DELETE RESTRICT,
  fecha_pago timestamptz NOT NULL DEFAULT now(),
  metodo_pago varchar(30) NOT NULL CHECK (
    metodo_pago IN ('EFECTIVO', 'TRANSFERENCIA', 'YAPE_PLIN', 'TARJETA', 'LETRA')
  ),
  moneda public.moneda_iso NOT NULL DEFAULT 'USD',
  monto_original numeric(12,2) NOT NULL CHECK (monto_original > 0),
  tc_aplicado numeric(8,4) NOT NULL DEFAULT 1.0000 CHECK (tc_aplicado > 0),
  monto_usd_equivalente numeric(12,2) NOT NULL CHECK (monto_usd_equivalente > 0),
  numero_operacion varchar(60),
  numero_letra varchar(40),
  fecha_vencimiento_letra date,
  estado_letra varchar(20) CHECK (
    estado_letra IS NULL OR estado_letra IN ('EMITIDA', 'POR_VENCER', 'COBRADA', 'PROTESTADA')
  ),
  observacion varchar(250),
  registrado_por uuid NOT NULL REFERENCES public.perfiles_usuario(id) ON DELETE RESTRICT,
  creado_en timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_pagos_cobranzas_cliente_fecha
  ON public.pagos_cobranzas (cliente_id, fecha_pago DESC);

CREATE INDEX IF NOT EXISTS idx_pagos_cobranzas_almacen_fecha
  ON public.pagos_cobranzas (almacen_id, fecha_pago DESC);

CREATE INDEX IF NOT EXISTS idx_pagos_cobranzas_comprobante
  ON public.pagos_cobranzas (comprobante_id);

ALTER TABLE public.pagos_cobranzas ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.pagos_cobranzas FORCE ROW LEVEL SECURITY;

GRANT SELECT ON public.pagos_cobranzas TO authenticated;

DROP POLICY IF EXISTS rls_pagos_admin_caja ON public.pagos_cobranzas;
CREATE POLICY rls_pagos_admin_caja ON public.pagos_cobranzas FOR SELECT
  USING (public.fn_rol_actual() IN ('ADMIN', 'CAJA_CREDITOS', 'VENDEDOR'));

DROP POLICY IF EXISTS rls_pagos_cliente ON public.pagos_cobranzas;
CREATE POLICY rls_pagos_cliente ON public.pagos_cobranzas FOR SELECT
  USING (
    public.fn_rol_actual() = 'CLIENTE'
    AND cliente_id = public.fn_cliente_actual_id()
  );

-- 4. RPC transaccional para registrar pago/abono o letra sobre comprobantes pendientes
CREATE OR REPLACE FUNCTION public.rpc_registrar_pago_cobranza(
  p_comprobante_id uuid,
  p_metodo_pago varchar,
  p_moneda public.moneda_iso,
  p_monto numeric(12,2),
  p_numero_operacion varchar DEFAULT NULL,
  p_numero_letra varchar DEFAULT NULL,
  p_fecha_vencimiento_letra date DEFAULT NULL,
  p_estado_letra varchar DEFAULT NULL,
  p_observacion varchar DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_rol public.rol_sistema := public.fn_rol_actual();
  v_comp public.comprobantes%ROWTYPE;
  v_cli public.clientes%ROWTYPE;
  v_tc numeric(8,4);
  v_monto_usd numeric(12,2);
  v_aplicado_usd numeric(12,2);
  v_pago_id uuid;
  v_saldo_nuevo numeric(12,2);
  v_deuda_nueva numeric(12,2);
  v_estado_letra_final varchar(20) := NULL;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION '[NO_AUTENTICADO] Sesion no autenticada.' USING ERRCODE = 'P0001';
  END IF;

  IF v_rol NOT IN ('ADMIN', 'CAJA_CREDITOS') THEN
    RAISE EXCEPTION '[NO_AUTORIZADO] Solo ADMIN o CAJA_CREDITOS pueden registrar abonos o cobranzas.' USING ERRCODE = 'P0001';
  END IF;

  IF p_metodo_pago NOT IN ('EFECTIVO', 'TRANSFERENCIA', 'YAPE_PLIN', 'TARJETA', 'LETRA') THEN
    RAISE EXCEPTION '[VALIDACION_FALLIDA] Metodo de pago invalido.' USING ERRCODE = 'P0001';
  END IF;

  IF COALESCE(p_monto, 0) <= 0 THEN
    RAISE EXCEPTION '[VALIDACION_FALLIDA] El monto del abono debe ser mayor a cero.' USING ERRCODE = 'P0001';
  END IF;

  SELECT * INTO v_comp
  FROM public.comprobantes
  WHERE id = p_comprobante_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION '[NO_ENCONTRADO] Comprobante no encontrado.' USING ERRCODE = 'P0001';
  END IF;

  IF v_comp.estado_tributario IN ('ANULADO', 'RECHAZADO') THEN
    RAISE EXCEPTION '[REGLA_NEGOCIO] No se puede abonar a un comprobante anulado o rechazado.' USING ERRCODE = 'P0001';
  END IF;

  IF v_comp.saldo_pendiente_usd <= 0 THEN
    RAISE EXCEPTION '[REGLA_NEGOCIO] El comprobante % ya se encuentra cancelado en su totalidad.', v_comp.numero_formateado USING ERRCODE = 'P0001';
  END IF;

  SELECT * INTO v_cli
  FROM public.clientes
  WHERE id = v_comp.cliente_id
  FOR UPDATE;

  -- Tipo de cambio tienda vigente para conversion PEN -> USD
  SELECT COALESCE(
    (
      SELECT tc.tc_tienda_venta
      FROM public.tipos_cambio_diario tc
      WHERE tc.empresa_id = v_comp.empresa_id
        AND (tc.almacen_id = v_comp.almacen_id OR tc.almacen_id IS NULL)
        AND tc.vigente = true
      ORDER BY tc.fecha DESC, tc.almacen_id NULLS LAST
      LIMIT 1
    ),
    v_comp.tc_tienda,
    3.5200
  ) INTO v_tc;

  IF p_moneda = 'USD' THEN
    v_monto_usd := ROUND(p_monto, 2);
  ELSE
    v_monto_usd := ROUND(p_monto / v_tc, 2);
  END IF;

  IF v_monto_usd <= 0 THEN
    RAISE EXCEPTION '[VALIDACION_FALLIDA] El equivalente USD del abono debe ser mayor a 0.00.' USING ERRCODE = 'P0001';
  END IF;

  IF v_monto_usd > (v_comp.saldo_pendiente_usd + 0.02) THEN
    RAISE EXCEPTION '[REGLA_NEGOCIO] El abono (US$ %) excede el saldo pendiente del comprobante % (US$ %).',
      TO_CHAR(v_monto_usd, 'FM999999990.00'),
      v_comp.numero_formateado,
      TO_CHAR(v_comp.saldo_pendiente_usd, 'FM999999990.00')
    USING ERRCODE = 'P0001';
  END IF;

  v_aplicado_usd := LEAST(v_monto_usd, v_comp.saldo_pendiente_usd);

  IF p_metodo_pago = 'LETRA' THEN
    IF NULLIF(TRIM(COALESCE(p_numero_letra, '')), '') IS NULL THEN
      RAISE EXCEPTION '[VALIDACION_FALLIDA] Debe indicar el numero de letra.' USING ERRCODE = 'P0001';
    END IF;
    v_estado_letra_final := COALESCE(NULLIF(TRIM(COALESCE(p_estado_letra, '')), ''), 'COBRADA');
  END IF;

  INSERT INTO public.pagos_cobranzas (
    empresa_id, almacen_id, cliente_id, comprobante_id,
    metodo_pago, moneda, monto_original, tc_aplicado, monto_usd_equivalente,
    numero_operacion, numero_letra, fecha_vencimiento_letra, estado_letra,
    observacion, registrado_por
  ) VALUES (
    v_comp.empresa_id, v_comp.almacen_id, v_comp.cliente_id, v_comp.id,
    p_metodo_pago, p_moneda, ROUND(p_monto, 2),
    CASE WHEN p_moneda = 'PEN' THEN v_tc ELSE 1.0000 END,
    v_aplicado_usd,
    NULLIF(TRIM(COALESCE(p_numero_operacion, '')), ''),
    NULLIF(TRIM(COALESCE(p_numero_letra, '')), ''),
    p_fecha_vencimiento_letra,
    v_estado_letra_final,
    NULLIF(TRIM(COALESCE(p_observacion, '')), ''),
    v_uid
  )
  RETURNING id INTO v_pago_id;

  v_saldo_nuevo := GREATEST(0, ROUND(v_comp.saldo_pendiente_usd - v_aplicado_usd, 2));
  v_deuda_nueva := GREATEST(0, ROUND(v_cli.deuda_actual_usd - v_aplicado_usd, 2));

  UPDATE public.comprobantes
  SET saldo_pendiente_usd = v_saldo_nuevo
  WHERE id = v_comp.id;

  UPDATE public.clientes
  SET deuda_actual_usd = v_deuda_nueva
  WHERE id = v_comp.cliente_id;

  INSERT INTO public.auditoria_eventos (
    usuario_id, rol_ejecutor, almacen_contexto_id, modulo, accion,
    entidad_tabla, entidad_id, motivo, estado_anterior, estado_nuevo
  ) VALUES (
    v_uid, v_rol, v_comp.almacen_id, 'CREDITOS', 'REGISTRAR_ABONO_COBRANZA',
    'clientes', v_comp.cliente_id,
    'Abono ' || p_metodo_pago || ' a comprobante ' || v_comp.numero_formateado ||
      COALESCE(' (' || NULLIF(TRIM(COALESCE(p_observacion, '')), '') || ')', ''),
    jsonb_build_object(
      'deuda_actual_usd', v_cli.deuda_actual_usd,
      'saldo_comprobante_usd', v_comp.saldo_pendiente_usd,
      'comprobante', v_comp.numero_formateado
    ),
    jsonb_build_object(
      'deuda_actual_usd', v_deuda_nueva,
      'saldo_comprobante_usd', v_saldo_nuevo,
      'abono_usd', v_aplicado_usd,
      'metodo_pago', p_metodo_pago,
      'moneda', p_moneda,
      'monto_original', ROUND(p_monto, 2),
      'numero_letra', NULLIF(TRIM(COALESCE(p_numero_letra, '')), '')
    )
  );

  RETURN jsonb_build_object(
    'pago_id', v_pago_id,
    'comprobante_id', v_comp.id,
    'cliente_id', v_comp.cliente_id,
    'monto_aplicado_usd', v_aplicado_usd,
    'saldo_restante_comprobante_usd', v_saldo_nuevo,
    'deuda_actual_cliente_usd', v_deuda_nueva
  );
END;
$$;

-- 5. RPC para gestionar estado de letras registradas
CREATE OR REPLACE FUNCTION public.rpc_actualizar_estado_letra(
  p_pago_id uuid,
  p_estado_letra varchar,
  p_observacion varchar DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_rol public.rol_sistema := public.fn_rol_actual();
  v_pago public.pagos_cobranzas%ROWTYPE;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION '[NO_AUTENTICADO] Sesion no autenticada.' USING ERRCODE = 'P0001';
  END IF;

  IF v_rol NOT IN ('ADMIN', 'CAJA_CREDITOS') THEN
    RAISE EXCEPTION '[NO_AUTORIZADO] Solo ADMIN o CAJA_CREDITOS pueden actualizar letras.' USING ERRCODE = 'P0001';
  END IF;

  IF p_estado_letra NOT IN ('EMITIDA', 'POR_VENCER', 'COBRADA', 'PROTESTADA') THEN
    RAISE EXCEPTION '[VALIDACION_FALLIDA] Estado de letra invalido.' USING ERRCODE = 'P0001';
  END IF;

  SELECT * INTO v_pago
  FROM public.pagos_cobranzas
  WHERE id = p_pago_id
  FOR UPDATE;

  IF NOT FOUND OR v_pago.metodo_pago <> 'LETRA' THEN
    RAISE EXCEPTION '[NO_ENCONTRADO] Letra no encontrada.' USING ERRCODE = 'P0001';
  END IF;

  UPDATE public.pagos_cobranzas
  SET estado_letra = p_estado_letra,
      observacion = COALESCE(NULLIF(TRIM(COALESCE(p_observacion, '')), ''), observacion)
  WHERE id = p_pago_id;

  INSERT INTO public.auditoria_eventos (
    usuario_id, rol_ejecutor, almacen_contexto_id, modulo, accion,
    entidad_tabla, entidad_id, motivo, estado_anterior, estado_nuevo
  ) VALUES (
    v_uid, v_rol, v_pago.almacen_id, 'CREDITOS', 'ACTUALIZAR_ESTADO_LETRA',
    'clientes', v_pago.cliente_id,
    'Actualizacion letra ' || COALESCE(v_pago.numero_letra, '-'),
    jsonb_build_object('estado_letra', v_pago.estado_letra, 'numero_letra', v_pago.numero_letra),
    jsonb_build_object('estado_letra', p_estado_letra, 'numero_letra', v_pago.numero_letra)
  );

  RETURN jsonb_build_object('pago_id', p_pago_id, 'estado_letra', p_estado_letra);
END;
$$;

-- 6. RPC de Cierre de Caja y Arqueo diario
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
    AND (fecha_pago AT TIME ZONE 'America/Lima')::date = p_fecha;

  v_esp_pen := ROUND(v_apertura.monto_apertura_pen + v_cont_ef_pen + v_cob_ef_pen, 2);
  v_esp_usd := ROUND(v_apertura.monto_apertura_usd + v_cont_ef_usd + v_cob_ef_usd, 2);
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

-- 7. Ampliar importaciones_transito con marca, origen, codigo, contenedor, folder SUNAT y color
ALTER TABLE public.importaciones_transito
  ADD COLUMN IF NOT EXISTS marca varchar(80),
  ADD COLUMN IF NOT EXISTS pais_origen varchar(60),
  ADD COLUMN IF NOT EXISTS codigo_importacion varchar(60),
  ADD COLUMN IF NOT EXISTS numero_contenedor varchar(40),
  ADD COLUMN IF NOT EXISTS codigo_folder_sunat varchar(60),
  ADD COLUMN IF NOT EXISTS color_contenedor varchar(40);

UPDATE public.importaciones_transito
SET marca = COALESCE(marca, 'HONDA / SCHULZ'),
    pais_origen = COALESCE(pais_origen, 'CHINA / BRASIL'),
    codigo_importacion = COALESCE(codigo_importacion, 'HON-CN-2026-041'),
    numero_contenedor = COALESCE(numero_contenedor, 'MSCU4829104'),
    codigo_folder_sunat = COALESCE(codigo_folder_sunat, 'FLD-SUNAT-2026-041'),
    color_contenedor = COALESCE(color_contenedor, 'AZUL MARINO')
WHERE codigo_carpeta = 'IMP-2026-041';

GRANT SELECT (
  id, empresa_id, codigo_carpeta, numero_invoice_ci, almacen_destino_id,
  fecha_embarque, fecha_arribo_estimada, estado, certificado_produce_nro,
  certificado_e4_nro, url_pdf_produce, items_viajando,
  marca, pais_origen, codigo_importacion, numero_contenedor,
  codigo_folder_sunat, color_contenedor, creado_en
) ON public.importaciones_transito TO authenticated;

CREATE OR REPLACE VIEW public.v_importaciones_comercial
WITH (security_invoker = true) AS
SELECT
  it.id,
  it.empresa_id,
  it.codigo_carpeta,
  it.almacen_destino_id,
  it.fecha_embarque,
  it.fecha_arribo_estimada,
  it.estado,
  it.certificado_produce_nro,
  it.certificado_e4_nro,
  it.url_pdf_produce,
  it.items_viajando,
  it.creado_en,
  it.marca,
  it.pais_origen,
  it.codigo_importacion,
  it.numero_contenedor,
  it.codigo_folder_sunat,
  it.color_contenedor
FROM public.importaciones_transito it;

GRANT SELECT ON public.v_importaciones_comercial TO authenticated;

-- 8. RPC transaccional para registrar/editar carpetas de importacion por contenedor
CREATE OR REPLACE FUNCTION public.rpc_guardar_importacion(
  p_importacion_id uuid DEFAULT NULL,
  p_empresa_id uuid DEFAULT NULL,
  p_codigo_carpeta varchar DEFAULT NULL,
  p_almacen_destino_id uuid DEFAULT NULL,
  p_estado varchar DEFAULT 'VIAJANDO',
  p_fecha_embarque date DEFAULT NULL,
  p_fecha_arribo_estimada date DEFAULT NULL,
  p_marca varchar DEFAULT NULL,
  p_pais_origen varchar DEFAULT NULL,
  p_codigo_importacion varchar DEFAULT NULL,
  p_numero_contenedor varchar DEFAULT NULL,
  p_codigo_folder_sunat varchar DEFAULT NULL,
  p_color_contenedor varchar DEFAULT NULL,
  p_proveedor_exterior varchar DEFAULT NULL,
  p_numero_invoice_ci varchar DEFAULT NULL,
  p_certificado_produce_nro varchar DEFAULT NULL,
  p_certificado_e4_nro varchar DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_rol public.rol_sistema := public.fn_rol_actual();
  v_carpeta varchar(40);
  v_marca varchar(80);
  v_origen varchar(60);
  v_codigo_imp varchar(60);
  v_contenedor varchar(40);
  v_folder varchar(60);
  v_color varchar(40);
  v_estado varchar(30);
  v_prev public.importaciones_transito%ROWTYPE;
  v_out public.importaciones_transito%ROWTYPE;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION '[NO_AUTENTICADO] Sesion no autenticada.' USING ERRCODE = 'P0001';
  END IF;

  IF v_rol NOT IN ('ADMIN', 'ALMACENERO') THEN
    RAISE EXCEPTION '[NO_AUTORIZADO] Solo ADMIN o ALMACENERO pueden gestionar carpetas de importacion.' USING ERRCODE = 'P0001';
  END IF;

  v_carpeta := UPPER(TRIM(COALESCE(p_codigo_carpeta, '')));
  v_marca := NULLIF(UPPER(LEFT(TRIM(COALESCE(p_marca, '')), 80)), '');
  v_origen := NULLIF(UPPER(LEFT(TRIM(COALESCE(p_pais_origen, '')), 60)), '');
  v_codigo_imp := NULLIF(UPPER(LEFT(TRIM(COALESCE(p_codigo_importacion, '')), 60)), '');
  v_contenedor := NULLIF(UPPER(LEFT(TRIM(COALESCE(p_numero_contenedor, '')), 40)), '');
  v_folder := NULLIF(UPPER(LEFT(TRIM(COALESCE(p_codigo_folder_sunat, '')), 60)), '');
  v_color := NULLIF(UPPER(LEFT(TRIM(COALESCE(p_color_contenedor, '')), 40)), '');
  v_estado := UPPER(TRIM(COALESCE(p_estado, 'VIAJANDO')));

  IF LENGTH(v_carpeta) < 3 THEN
    RAISE EXCEPTION '[VALIDACION_FALLIDA] El codigo de carpeta es obligatorio.' USING ERRCODE = 'P0001';
  END IF;
  IF v_marca IS NULL OR v_codigo_imp IS NULL OR v_contenedor IS NULL OR v_folder IS NULL OR v_color IS NULL THEN
    RAISE EXCEPTION '[VALIDACION_FALLIDA] Marca, codigo de importacion, numero de contenedor, codigo de folder SUNAT y color de contenedor son obligatorios.' USING ERRCODE = 'P0001';
  END IF;
  IF v_estado NOT IN ('PROFORMA', 'VIAJANDO', 'ADUANA_PRODUCE', 'INGRESADO_ALMACEN', 'CANCELADO') THEN
    RAISE EXCEPTION '[VALIDACION_FALLIDA] Estado de importacion invalido.' USING ERRCODE = 'P0001';
  END IF;
  IF p_fecha_arribo_estimada IS NULL THEN
    RAISE EXCEPTION '[VALIDACION_FALLIDA] La fecha de arribo estimada es obligatoria.' USING ERRCODE = 'P0001';
  END IF;

  IF p_importacion_id IS NULL THEN
    IF p_empresa_id IS NULL OR p_almacen_destino_id IS NULL THEN
      RAISE EXCEPTION '[VALIDACION_FALLIDA] Indique empresa y almacen de destino.' USING ERRCODE = 'P0001';
    END IF;

    IF EXISTS (SELECT 1 FROM public.importaciones_transito WHERE codigo_carpeta = v_carpeta) THEN
      RAISE EXCEPTION '[DATO_DUPLICADO] Ya existe una carpeta con codigo %.', v_carpeta USING ERRCODE = 'P0001';
    END IF;

    INSERT INTO public.importaciones_transito (
      empresa_id, codigo_carpeta, proveedor_exterior, numero_invoice_ci,
      almacen_destino_id, fecha_embarque, fecha_arribo_estimada, estado,
      certificado_produce_nro, certificado_e4_nro,
      marca, pais_origen, codigo_importacion, numero_contenedor,
      codigo_folder_sunat, color_contenedor
    ) VALUES (
      p_empresa_id, v_carpeta,
      COALESCE(NULLIF(TRIM(COALESCE(p_proveedor_exterior, '')), ''), 'PROVEEDOR ' || v_marca),
      NULLIF(TRIM(COALESCE(p_numero_invoice_ci, '')), ''),
      p_almacen_destino_id, p_fecha_embarque, p_fecha_arribo_estimada, v_estado,
      NULLIF(TRIM(COALESCE(p_certificado_produce_nro, '')), ''),
      NULLIF(TRIM(COALESCE(p_certificado_e4_nro, '')), ''),
      v_marca, v_origen, v_codigo_imp, v_contenedor, v_folder, v_color
    )
    RETURNING * INTO v_out;
  ELSE
    SELECT * INTO v_prev
    FROM public.importaciones_transito
    WHERE id = p_importacion_id
    FOR UPDATE;

    IF NOT FOUND THEN
      RAISE EXCEPTION '[NO_ENCONTRADO] Importacion no encontrada.' USING ERRCODE = 'P0001';
    END IF;

    IF EXISTS (SELECT 1 FROM public.importaciones_transito WHERE codigo_carpeta = v_carpeta AND id <> p_importacion_id) THEN
      RAISE EXCEPTION '[DATO_DUPLICADO] Ya existe otra carpeta con codigo %.', v_carpeta USING ERRCODE = 'P0001';
    END IF;

    UPDATE public.importaciones_transito
    SET codigo_carpeta = v_carpeta,
        almacen_destino_id = COALESCE(p_almacen_destino_id, almacen_destino_id),
        fecha_embarque = p_fecha_embarque,
        fecha_arribo_estimada = p_fecha_arribo_estimada,
        estado = v_estado,
        certificado_produce_nro = NULLIF(TRIM(COALESCE(p_certificado_produce_nro, '')), ''),
        certificado_e4_nro = NULLIF(TRIM(COALESCE(p_certificado_e4_nro, '')), ''),
        marca = v_marca,
        pais_origen = v_origen,
        codigo_importacion = v_codigo_imp,
        numero_contenedor = v_contenedor,
        codigo_folder_sunat = v_folder,
        color_contenedor = v_color,
        proveedor_exterior = CASE
          WHEN v_rol = 'ADMIN' AND NULLIF(TRIM(COALESCE(p_proveedor_exterior, '')), '') IS NOT NULL
            THEN TRIM(p_proveedor_exterior)
          ELSE proveedor_exterior
        END,
        numero_invoice_ci = CASE
          WHEN v_rol = 'ADMIN' THEN NULLIF(TRIM(COALESCE(p_numero_invoice_ci, '')), '')
          ELSE numero_invoice_ci
        END
    WHERE id = p_importacion_id
    RETURNING * INTO v_out;
  END IF;

  INSERT INTO public.auditoria_eventos (
    usuario_id, rol_ejecutor, almacen_contexto_id, modulo, accion,
    entidad_tabla, entidad_id, motivo, estado_anterior, estado_nuevo
  ) VALUES (
    v_uid, v_rol, v_out.almacen_destino_id, 'IMPORTACIONES',
    CASE WHEN p_importacion_id IS NULL THEN 'CREAR_IMPORTACION' ELSE 'EDITAR_IMPORTACION' END,
    'importaciones_transito', v_out.id,
    'Carpeta ' || v_out.codigo_carpeta || ' / Contenedor ' || COALESCE(v_out.numero_contenedor, '-'),
    CASE WHEN p_importacion_id IS NOT NULL THEN jsonb_build_object(
      'estado', v_prev.estado,
      'marca', v_prev.marca,
      'codigo_importacion', v_prev.codigo_importacion,
      'numero_contenedor', v_prev.numero_contenedor,
      'codigo_folder_sunat', v_prev.codigo_folder_sunat,
      'color_contenedor', v_prev.color_contenedor
    ) ELSE NULL END,
    jsonb_build_object(
      'estado', v_out.estado,
      'marca', v_out.marca,
      'codigo_importacion', v_out.codigo_importacion,
      'numero_contenedor', v_out.numero_contenedor,
      'codigo_folder_sunat', v_out.codigo_folder_sunat,
      'color_contenedor', v_out.color_contenedor
    )
  );

  RETURN jsonb_build_object(
    'id', v_out.id,
    'codigo_carpeta', v_out.codigo_carpeta,
    'marca', v_out.marca,
    'codigo_importacion', v_out.codigo_importacion,
    'numero_contenedor', v_out.numero_contenedor,
    'codigo_folder_sunat', v_out.codigo_folder_sunat,
    'color_contenedor', v_out.color_contenedor
  );
END;
$$;

-- Permisos de ejecucion
REVOKE ALL ON FUNCTION public.rpc_registrar_pago_cobranza(uuid, varchar, public.moneda_iso, numeric, varchar, varchar, date, varchar, varchar) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.rpc_registrar_pago_cobranza(uuid, varchar, public.moneda_iso, numeric, varchar, varchar, date, varchar, varchar) TO authenticated;

REVOKE ALL ON FUNCTION public.rpc_actualizar_estado_letra(uuid, varchar, varchar) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.rpc_actualizar_estado_letra(uuid, varchar, varchar) TO authenticated;

REVOKE ALL ON FUNCTION public.rpc_cerrar_caja(uuid, date, numeric, numeric, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.rpc_cerrar_caja(uuid, date, numeric, numeric, text) TO authenticated;

REVOKE ALL ON FUNCTION public.rpc_guardar_importacion(uuid, uuid, varchar, uuid, varchar, date, date, varchar, varchar, varchar, varchar, varchar, varchar, varchar, varchar, varchar, varchar) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.rpc_guardar_importacion(uuid, uuid, varchar, uuid, varchar, date, date, varchar, varchar, varchar, varchar, varchar, varchar, varchar, varchar, varchar, varchar) TO authenticated;
