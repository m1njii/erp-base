-- ============================================================================
-- Mejoras operativas y de seguridad:
-- C.  PIN de autorizacion propio por ADMIN en /configuracion
-- D1. Recepcion explicita de traslados EN_TRANSITO (rpc_recibir_traslado_sede)
-- D2. Reversion controlada de pagos en cobranzas (rpc_revertir_pago_cobranza)
-- D3. Rechazo explicito de pedidos PENDIENTE_APROBACION (rpc_rechazar_pedido)
-- D4. Cuadre de adelanto_usd de pedidos en rpc_cerrar_caja
-- D5. Gestion de PIN de usuarios por ADMIN (rpc_admin_actualizar_pin_usuario)
-- ============================================================================

-- 1. RPC para que cada ADMIN defina o actualice su propio PIN de autorizacion
CREATE OR REPLACE FUNCTION public.rpc_actualizar_mi_pin_autorizacion(
  p_pin_nuevo varchar
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_rol public.rol_sistema := public.fn_rol_actual();
  v_pin text := trim(COALESCE(p_pin_nuevo, ''));
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION '[NO_AUTENTICADO] Sesion no autenticada.' USING ERRCODE = 'P0001';
  END IF;

  IF v_rol <> 'ADMIN' THEN
    RAISE EXCEPTION '[NO_AUTORIZADO] Solo usuarios ADMIN pueden definir su PIN de autorizacion.' USING ERRCODE = 'P0001';
  END IF;

  IF v_pin !~ '^[0-9]{4,8}$' THEN
    RAISE EXCEPTION '[VALIDACION_FALLIDA] El PIN debe tener entre 4 y 8 digitos numericos.' USING ERRCODE = 'P0001';
  END IF;

  UPDATE public.perfiles_usuario
  SET pin_autorizacion_hash = extensions.crypt(v_pin, extensions.gen_salt('bf'))
  WHERE id = v_uid;

  INSERT INTO public.auditoria_eventos (
    usuario_id, rol_ejecutor, modulo, accion,
    entidad_tabla, entidad_id, motivo
  ) VALUES (
    v_uid, v_rol, 'SEGURIDAD', 'ACTUALIZAR_PIN_PROPIO',
    'perfiles_usuario', v_uid, 'Actualizacion de PIN de autorizacion desde Configuracion'
  );

  RETURN jsonb_build_object('ok', true, 'usuario_id', v_uid);
END;
$$;

REVOKE ALL ON FUNCTION public.rpc_actualizar_mi_pin_autorizacion(varchar) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.rpc_actualizar_mi_pin_autorizacion(varchar) TO authenticated;

-- 2. RPC para que ADMIN asigne/rote el PIN de cualquier usuario
CREATE OR REPLACE FUNCTION public.rpc_admin_actualizar_pin_usuario(
  p_usuario_id uuid,
  p_pin_nuevo varchar
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_rol public.rol_sistema := public.fn_rol_actual();
  v_pin text := trim(COALESCE(p_pin_nuevo, ''));
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION '[NO_AUTENTICADO] Sesion no autenticada.' USING ERRCODE = 'P0001';
  END IF;

  IF v_rol <> 'ADMIN' THEN
    RAISE EXCEPTION '[NO_AUTORIZADO] Solo ADMIN puede actualizar el PIN de usuarios.' USING ERRCODE = 'P0001';
  END IF;

  IF v_pin !~ '^[0-9]{4,8}$' THEN
    RAISE EXCEPTION '[VALIDACION_FALLIDA] El PIN debe tener entre 4 y 8 digitos numericos.' USING ERRCODE = 'P0001';
  END IF;

  UPDATE public.perfiles_usuario
  SET pin_autorizacion_hash = extensions.crypt(v_pin, extensions.gen_salt('bf'))
  WHERE id = p_usuario_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION '[NO_ENCONTRADO] Usuario no encontrado.' USING ERRCODE = 'P0001';
  END IF;

  INSERT INTO public.auditoria_eventos (
    usuario_id, rol_ejecutor, modulo, accion,
    entidad_tabla, entidad_id, motivo
  ) VALUES (
    v_uid, v_rol, 'USUARIOS', 'ACTUALIZAR_PIN_USUARIO',
    'perfiles_usuario', p_usuario_id, 'Actualizacion de PIN de autorizacion de usuario'
  );

  RETURN jsonb_build_object('ok', true, 'usuario_id', p_usuario_id);
END;
$$;

REVOKE ALL ON FUNCTION public.rpc_admin_actualizar_pin_usuario(uuid, varchar) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.rpc_admin_actualizar_pin_usuario(uuid, varchar) TO authenticated;

-- 3. D1: Recepcion explicita de traslados EN_TRANSITO entre sedes
CREATE OR REPLACE FUNCTION public.rpc_recibir_traslado_sede(
  p_traslado_id uuid,
  p_observacion text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_rol public.rol_sistema := public.fn_rol_actual();
  v_traslado public.traslados_almacen%ROWTYPE;
  v_rec record;
  v_zona_dest uuid;
  v_zona_defecto_dest uuid;
  v_stock_orig public.stock_almacen%ROWTYPE;
  v_stock_dest public.stock_almacen%ROWTYPE;
  v_nuevo_fisico integer;
  v_tc_sunat numeric(8,4);
  v_items_recibidos integer := 0;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION '[NO_AUTENTICADO] Sesion no autenticada.' USING ERRCODE = 'P0001';
  END IF;

  IF v_rol NOT IN ('ADMIN', 'ALMACENERO') THEN
    RAISE EXCEPTION '[NO_AUTORIZADO] Solo ADMIN o ALMACENERO pueden recepcionar traslados.' USING ERRCODE = 'P0001';
  END IF;

  SELECT * INTO v_traslado
  FROM public.traslados_almacen
  WHERE id = p_traslado_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION '[NO_ENCONTRADO] Traslado no encontrado.' USING ERRCODE = 'P0001';
  END IF;

  IF v_traslado.estado <> 'EN_TRANSITO' THEN
    RAISE EXCEPTION '[CONFLICTO_CONCURRENCIA] El traslado #% ya esta en estado %.', v_traslado.numero_traslado, v_traslado.estado USING ERRCODE = 'P0001';
  END IF;

  IF v_rol <> 'ADMIN' AND NOT (v_traslado.almacen_destino_id = ANY(public.fn_almacenes_autorizados())) THEN
    RAISE EXCEPTION '[NO_AUTORIZADO] No tienes permisos en la sede destino para recibir este traslado.' USING ERRCODE = 'P0001';
  END IF;

  SELECT id INTO v_zona_defecto_dest
  FROM public.zonas_almacen
  WHERE almacen_id = v_traslado.almacen_destino_id AND es_zona_defecto = true
  LIMIT 1;

  SELECT tc_sunat_venta INTO v_tc_sunat
  FROM public.tipos_cambio_diario
  WHERE empresa_id = v_traslado.empresa_id AND vigente = true
  ORDER BY fecha DESC
  LIMIT 1;
  v_tc_sunat := COALESCE(v_tc_sunat, 3.5100);

  FOR v_rec IN
    SELECT * FROM public.traslado_items
    WHERE traslado_id = p_traslado_id
    ORDER BY producto_id ASC
  LOOP
    v_zona_dest := COALESCE(v_rec.zona_destino_id, v_zona_defecto_dest);
    IF v_zona_dest IS NULL THEN
      RAISE EXCEPTION '[VALIDACION_FALLIDA] La sede destino no tiene zona por defecto configurada.' USING ERRCODE = 'P0001';
    END IF;

    SELECT * INTO v_stock_orig
    FROM public.stock_almacen
    WHERE almacen_id = v_traslado.almacen_origen_id AND producto_id = v_rec.producto_id;

    INSERT INTO public.stock_almacen (
      almacen_id, producto_id, stock_fisico, stock_reservado,
      costo_promedio_usd, costo_promedio_pen
    ) VALUES (
      v_traslado.almacen_destino_id, v_rec.producto_id, 0, 0,
      COALESCE(v_stock_orig.costo_promedio_usd, 0),
      COALESCE(v_stock_orig.costo_promedio_pen, 0)
    )
    ON CONFLICT (almacen_id, producto_id) DO NOTHING;

    SELECT * INTO v_stock_dest
    FROM public.stock_almacen
    WHERE almacen_id = v_traslado.almacen_destino_id AND producto_id = v_rec.producto_id
    FOR UPDATE;

    v_nuevo_fisico := v_stock_dest.stock_fisico + (v_rec.cantidad_enviada - v_rec.cantidad_recibida);
    UPDATE public.stock_almacen
    SET stock_fisico = v_nuevo_fisico
    WHERE id = v_stock_dest.id;

    INSERT INTO public.stock_zona (almacen_id, zona_id, producto_id, cantidad_fisica, cantidad_reservada)
    VALUES (
      v_traslado.almacen_destino_id, v_zona_dest, v_rec.producto_id,
      (v_rec.cantidad_enviada - v_rec.cantidad_recibida), 0
    )
    ON CONFLICT (zona_id, producto_id)
    DO UPDATE SET cantidad_fisica = public.stock_zona.cantidad_fisica + (v_rec.cantidad_enviada - v_rec.cantidad_recibida);

    UPDATE public.traslado_items
    SET cantidad_recibida = cantidad_enviada,
        zona_destino_id = v_zona_dest
    WHERE id = v_rec.id;

    INSERT INTO public.movimientos_kardex (
      empresa_id, almacen_id, zona_id, producto_id, tipo_movimiento,
      documento_tipo, documento_numero, referencia_operacion_id, detalle_operacion,
      cantidad_entrada, cantidad_salida, saldo_cantidad,
      costo_unitario_usd, tc_sunat_aplicado, creado_por
    ) VALUES (
      v_traslado.empresa_id, v_traslado.almacen_destino_id, v_zona_dest, v_rec.producto_id,
      'INGRESO_TRASLADO', 'TRASLADO', 'TR-' || v_traslado.numero_traslado::text, p_traslado_id,
      COALESCE(NULLIF(trim(COALESCE(p_observacion, '')), ''), 'Recepcion confirmada de traslado #' || v_traslado.numero_traslado::text),
      (v_rec.cantidad_enviada - v_rec.cantidad_recibida), 0, v_nuevo_fisico,
      COALESCE(v_stock_dest.costo_promedio_usd, 0), v_tc_sunat, v_uid
    );

    v_items_recibidos := v_items_recibidos + 1;
  END LOOP;

  UPDATE public.traslados_almacen
  SET estado = 'RECIBIDO',
      recibido_por = v_uid,
      recibido_en = now(),
      motivo = CASE
        WHEN NULLIF(trim(COALESCE(p_observacion, '')), '') IS NOT NULL
          THEN LEFT(motivo || ' | Recepcion: ' || trim(p_observacion), 250)
        ELSE motivo
      END
  WHERE id = p_traslado_id;

  INSERT INTO public.auditoria_eventos (
    usuario_id, rol_ejecutor, almacen_contexto_id, modulo, accion,
    entidad_tabla, entidad_id, motivo, estado_anterior, estado_nuevo
  ) VALUES (
    v_uid, v_rol, v_traslado.almacen_destino_id, 'ALMACEN_TRASLADOS', 'RECIBIR_TRASLADO_SEDE',
    'traslados_almacen', p_traslado_id,
    COALESCE(NULLIF(trim(COALESCE(p_observacion, '')), ''), 'Recepcion fisica de traslado #' || v_traslado.numero_traslado::text),
    jsonb_build_object('estado', v_traslado.estado),
    jsonb_build_object('estado', 'RECIBIDO', 'items_recibidos', v_items_recibidos)
  );

  RETURN jsonb_build_object(
    'traslado_id', p_traslado_id,
    'numero_traslado', v_traslado.numero_traslado,
    'estado', 'RECIBIDO',
    'items_recibidos', v_items_recibidos
  );
END;
$$;

REVOKE ALL ON FUNCTION public.rpc_recibir_traslado_sede(uuid, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.rpc_recibir_traslado_sede(uuid, text) TO authenticated;

-- 4. D2: Reversion de pagos en cobranzas (sin DELETE fisico, con auditoria)
ALTER TABLE public.pagos_cobranzas
  ADD COLUMN IF NOT EXISTS anulado boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS anulado_en timestamptz,
  ADD COLUMN IF NOT EXISTS anulado_por uuid REFERENCES public.perfiles_usuario(id) ON DELETE RESTRICT,
  ADD COLUMN IF NOT EXISTS motivo_anulacion varchar(250);

CREATE OR REPLACE FUNCTION public.rpc_revertir_pago_cobranza(
  p_pago_id uuid,
  p_motivo varchar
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
  v_comp public.comprobantes%ROWTYPE;
  v_cli public.clientes%ROWTYPE;
  v_motivo text := trim(COALESCE(p_motivo, ''));
  v_saldo_nuevo numeric(12,2);
  v_deuda_nueva numeric(12,2);
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION '[NO_AUTENTICADO] Sesion no autenticada.' USING ERRCODE = 'P0001';
  END IF;

  IF v_rol NOT IN ('ADMIN', 'CAJA_CREDITOS') THEN
    RAISE EXCEPTION '[NO_AUTORIZADO] Solo ADMIN o CAJA_CREDITOS pueden revertir pagos.' USING ERRCODE = 'P0001';
  END IF;

  IF length(v_motivo) < 3 THEN
    RAISE EXCEPTION '[VALIDACION_FALLIDA] Debes indicar un motivo de reversion (minimo 3 caracteres).' USING ERRCODE = 'P0001';
  END IF;

  SELECT * INTO v_pago
  FROM public.pagos_cobranzas
  WHERE id = p_pago_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION '[NO_ENCONTRADO] Pago de cobranza no encontrado.' USING ERRCODE = 'P0001';
  END IF;

  IF v_rol <> 'ADMIN' AND NOT (v_pago.almacen_id = ANY(public.fn_almacenes_autorizados())) THEN
    RAISE EXCEPTION '[NO_AUTORIZADO] No tienes permisos en la sede del pago.' USING ERRCODE = 'P0001';
  END IF;

  IF COALESCE(v_pago.anulado, false) THEN
    RAISE EXCEPTION '[CONFLICTO_CONCURRENCIA] Este pago ya fue revertido anteriormente.' USING ERRCODE = 'P0001';
  END IF;

  SELECT * INTO v_comp
  FROM public.comprobantes
  WHERE id = v_pago.comprobante_id
  FOR UPDATE;

  SELECT * INTO v_cli
  FROM public.clientes
  WHERE id = v_pago.cliente_id
  FOR UPDATE;

  UPDATE public.pagos_cobranzas
  SET anulado = true,
      anulado_en = now(),
      anulado_por = v_uid,
      motivo_anulacion = LEFT(v_motivo, 250)
  WHERE id = p_pago_id;

  v_saldo_nuevo := LEAST(v_comp.total_usd, ROUND(v_comp.saldo_pendiente_usd + v_pago.monto_usd_equivalente, 2));
  v_deuda_nueva := ROUND(v_cli.deuda_actual_usd + v_pago.monto_usd_equivalente, 2);

  UPDATE public.comprobantes
  SET saldo_pendiente_usd = v_saldo_nuevo
  WHERE id = v_comp.id;

  UPDATE public.clientes
  SET deuda_actual_usd = v_deuda_nueva
  WHERE id = v_cli.id;

  INSERT INTO public.auditoria_eventos (
    usuario_id, rol_ejecutor, almacen_contexto_id, modulo, accion,
    entidad_tabla, entidad_id, motivo, estado_anterior, estado_nuevo
  ) VALUES (
    v_uid, v_rol, v_pago.almacen_id, 'COBRANZAS', 'REVERTIR_PAGO_COBRANZA',
    'pagos_cobranzas', p_pago_id, LEFT(v_motivo, 250),
    jsonb_build_object('anulado', false, 'saldo_pendiente_usd', v_comp.saldo_pendiente_usd, 'deuda_actual_usd', v_cli.deuda_actual_usd),
    jsonb_build_object('anulado', true, 'saldo_pendiente_usd', v_saldo_nuevo, 'deuda_actual_usd', v_deuda_nueva)
  );

  RETURN jsonb_build_object(
    'pago_id', p_pago_id,
    'comprobante_id', v_comp.id,
    'saldo_pendiente_usd', v_saldo_nuevo,
    'deuda_actual_usd', v_deuda_nueva
  );
END;
$$;

REVOKE ALL ON FUNCTION public.rpc_revertir_pago_cobranza(uuid, varchar) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.rpc_revertir_pago_cobranza(uuid, varchar) TO authenticated;

-- 5. D3: Rechazo explicito de pedidos PENDIENTE_APROBACION
ALTER TABLE public.pedidos
  ADD COLUMN IF NOT EXISTS motivo_rechazo varchar(300);

CREATE OR REPLACE FUNCTION public.rpc_rechazar_pedido(
  p_pedido_id uuid,
  p_motivo varchar
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_rol public.rol_sistema := public.fn_rol_actual();
  v_pedido public.pedidos%ROWTYPE;
  v_motivo text := trim(COALESCE(p_motivo, ''));
  v_rec_prod record;
  v_rec_zona record;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION '[NO_AUTENTICADO] Sesion no autenticada.' USING ERRCODE = 'P0001';
  END IF;

  IF v_rol NOT IN ('ADMIN', 'CAJA_CREDITOS') THEN
    RAISE EXCEPTION '[NO_AUTORIZADO] Solo ADMIN o CAJA_CREDITOS pueden rechazar pedidos pendientes.' USING ERRCODE = 'P0001';
  END IF;

  IF length(v_motivo) < 3 THEN
    RAISE EXCEPTION '[VALIDACION_FALLIDA] Debes indicar un motivo de rechazo (minimo 3 caracteres).' USING ERRCODE = 'P0001';
  END IF;

  SELECT * INTO v_pedido
  FROM public.pedidos
  WHERE id = p_pedido_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION '[NO_ENCONTRADO] Pedido no encontrado.' USING ERRCODE = 'P0001';
  END IF;

  IF v_rol <> 'ADMIN' AND NOT (v_pedido.almacen_id = ANY(public.fn_almacenes_autorizados())) THEN
    RAISE EXCEPTION '[NO_AUTORIZADO] No tienes permisos en la sede del pedido.' USING ERRCODE = 'P0001';
  END IF;

  IF v_pedido.estado <> 'PENDIENTE_APROBACION' THEN
    RAISE EXCEPTION '[CONFLICTO_CONCURRENCIA] Solo pedidos PENDIENTE_APROBACION pueden rechazarse (estado actual: %).', v_pedido.estado USING ERRCODE = 'P0001';
  END IF;

  -- Liberar cualquier reserva previa si existiera
  FOR v_rec_prod IN
    SELECT pi.producto_id, SUM(piz.cantidad_asignada)::integer AS qty_total
    FROM public.pedido_items pi
    JOIN public.pedido_item_zonas piz ON piz.pedido_item_id = pi.id
    WHERE pi.pedido_id = p_pedido_id
    GROUP BY pi.producto_id
  LOOP
    UPDATE public.stock_almacen
    SET stock_reservado = GREATEST(0, stock_reservado - v_rec_prod.qty_total)
    WHERE almacen_id = v_pedido.almacen_id AND producto_id = v_rec_prod.producto_id;
  END LOOP;

  FOR v_rec_zona IN
    SELECT piz.zona_id, pi.producto_id, SUM(piz.cantidad_asignada)::integer AS qty_zona
    FROM public.pedido_item_zonas piz
    JOIN public.pedido_items pi ON pi.id = piz.pedido_item_id
    WHERE pi.pedido_id = p_pedido_id
    GROUP BY piz.zona_id, pi.producto_id
  LOOP
    UPDATE public.stock_zona
    SET cantidad_reservada = GREATEST(0, cantidad_reservada - v_rec_zona.qty_zona)
    WHERE almacen_id = v_pedido.almacen_id
      AND zona_id = v_rec_zona.zona_id
      AND producto_id = v_rec_zona.producto_id;
  END LOOP;

  DELETE FROM public.pedido_item_zonas
  WHERE pedido_item_id IN (SELECT id FROM public.pedido_items WHERE pedido_id = p_pedido_id);

  UPDATE public.pedidos
  SET estado = 'RECHAZADO',
      motivo_rechazo = LEFT(v_motivo, 300)
  WHERE id = p_pedido_id;

  INSERT INTO public.auditoria_eventos (
    usuario_id, rol_ejecutor, almacen_contexto_id, modulo, accion,
    entidad_tabla, entidad_id, motivo, estado_anterior, estado_nuevo
  ) VALUES (
    v_uid, v_rol, v_pedido.almacen_id, 'VENTAS_PEDIDOS', 'RECHAZAR_PEDIDO',
    'pedidos', p_pedido_id, LEFT(v_motivo, 300),
    jsonb_build_object('estado', v_pedido.estado),
    jsonb_build_object('estado', 'RECHAZADO', 'motivo_rechazo', LEFT(v_motivo, 300))
  );

  RETURN jsonb_build_object(
    'pedido_id', p_pedido_id,
    'estado', 'RECHAZADO'
  );
END;
$$;

REVOKE ALL ON FUNCTION public.rpc_rechazar_pedido(uuid, varchar) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.rpc_rechazar_pedido(uuid, varchar) TO authenticated;

-- 6. D4: Cuadre de adelanto_usd en cierre de caja + exclusion de pagos_cobranzas anulados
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
    AND (creado_en AT TIME ZONE 'America/Lima')::date = p_fecha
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
