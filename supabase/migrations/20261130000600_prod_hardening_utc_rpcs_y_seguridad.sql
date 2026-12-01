-- ============================================================================
-- Migracion 20261130000600: Endurecimiento de Produccion - Hora Lima en RPCs
-- de Facturacion/Anulacion, Seguridad de Almacen Autorizado y Costos
-- ============================================================================

-- 1. rpc_facturar_pedido con fn_fecha_lima() y validacion de almacen autorizado
CREATE OR REPLACE FUNCTION public.rpc_facturar_pedido(
  p_pedido_id uuid,
  p_tipo_comprobante public.tipo_comprobante,
  p_serie_comprobante_id uuid,
  p_emitir_guia boolean DEFAULT false,
  p_serie_guia_id uuid DEFAULT NULL,
  p_datos_transporte jsonb DEFAULT NULL,
  p_idempotency_key uuid DEFAULT NULL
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
  v_almacen public.locales_almacenes%ROWTYPE;
  v_serie_comp public.series_documentos%ROWTYPE;
  v_serie_guia public.series_documentos%ROWTYPE;
  v_correlativo_comp integer;
  v_correlativo_guia integer;
  v_comprobante_id uuid;
  v_guia_id uuid;
  v_caja_abierta boolean;
  v_rec_prod record;
  v_rec_zona record;
  v_rec_item record;
  v_saldo_actual integer;
  v_valor_u_sin_igv numeric(14,6);
  v_sub_linea numeric(12,2);
  v_igv_linea numeric(12,2);
  v_tot_linea numeric(12,2);
  v_comp_existente public.comprobantes%ROWTYPE;
  v_mov_sep_id uuid;
  v_hoy_lima date := public.fn_fecha_lima();
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION '[NO_AUTENTICADO] Sesion no autenticada.' USING ERRCODE = 'P0001';
  END IF;

  IF v_rol NOT IN ('ADMIN', 'CAJA_CREDITOS') THEN
    RAISE EXCEPTION '[NO_AUTORIZADO] Solo ADMIN o CAJA_CREDITOS pueden emitir comprobantes fiscales.' USING ERRCODE = 'P0001';
  END IF;

  IF p_emitir_guia AND p_serie_guia_id IS NULL THEN
    RAISE EXCEPTION '[VALIDACION_FALLIDA] Debe indicar la serie de guia de remision.' USING ERRCODE = 'P0001';
  END IF;

  SELECT * INTO v_comp_existente
  FROM public.comprobantes
  WHERE pedido_id = p_pedido_id AND estado_tributario <> 'ANULADO'
  LIMIT 1;
  IF FOUND THEN
    RETURN jsonb_build_object(
      'comprobante_id', v_comp_existente.id,
      'numero_formateado', v_comp_existente.numero_formateado,
      'pedido_id', p_pedido_id,
      'idempotente', true
    );
  END IF;

  SELECT * INTO v_pedido FROM public.pedidos WHERE id = p_pedido_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION '[VALIDACION_FALLIDA] Pedido no encontrado.' USING ERRCODE = 'P0001';
  END IF;

  IF v_rol <> 'ADMIN' AND NOT (v_pedido.almacen_id = ANY(public.fn_almacenes_autorizados())) THEN
    RAISE EXCEPTION '[NO_AUTORIZADO] No tiene autorizacion para facturar en esta sede.' USING ERRCODE = 'P0001';
  END IF;

  IF v_pedido.estado <> 'APROBADO' THEN
    RAISE EXCEPTION '[CONFLICTO_CONCURRENCIA] El pedido debe estar APROBADO para facturar (actual: %).', v_pedido.estado USING ERRCODE = 'P0001';
  END IF;

  SELECT EXISTS (
    SELECT 1 FROM public.aperturas_caja
    WHERE almacen_id = v_pedido.almacen_id
      AND fecha = v_hoy_lima
      AND estado = 'ABIERTA'
  ) INTO v_caja_abierta;

  IF NOT v_caja_abierta THEN
    RAISE EXCEPTION '[CAJA_O_TC_NO_APERTURADO] La caja inicial del dia para la tienda no se encuentra abierta.' USING ERRCODE = 'P0001';
  END IF;

  SELECT * INTO v_almacen FROM public.locales_almacenes WHERE id = v_pedido.almacen_id;

  IF p_emitir_guia AND p_serie_guia_id < p_serie_comprobante_id THEN
    SELECT * INTO v_serie_guia FROM public.series_documentos WHERE id = p_serie_guia_id FOR UPDATE;
    SELECT * INTO v_serie_comp FROM public.series_documentos WHERE id = p_serie_comprobante_id FOR UPDATE;
  ELSE
    SELECT * INTO v_serie_comp FROM public.series_documentos WHERE id = p_serie_comprobante_id FOR UPDATE;
    IF p_emitir_guia THEN
      SELECT * INTO v_serie_guia FROM public.series_documentos WHERE id = p_serie_guia_id FOR UPDATE;
    END IF;
  END IF;

  IF v_serie_comp.id IS NULL OR NOT v_serie_comp.activo THEN
    RAISE EXCEPTION '[VALIDACION_FALLIDA] Serie de comprobante invalida o inactiva.' USING ERRCODE = 'P0001';
  END IF;

  v_correlativo_comp := v_serie_comp.ultimo_correlativo + 1;
  UPDATE public.series_documentos SET ultimo_correlativo = v_correlativo_comp WHERE id = v_serie_comp.id;

  FOR v_rec_prod IN
    SELECT pi.producto_id, SUM(pi.cantidad)::integer AS qty_total
    FROM public.pedido_items pi
    WHERE pi.pedido_id = p_pedido_id
    GROUP BY pi.producto_id
    ORDER BY pi.producto_id ASC
  LOOP
    SELECT stock_fisico INTO v_saldo_actual
    FROM public.stock_almacen
    WHERE almacen_id = v_pedido.almacen_id AND producto_id = v_rec_prod.producto_id
    FOR UPDATE;

    IF NOT FOUND OR v_saldo_actual < v_rec_prod.qty_total THEN
      RAISE EXCEPTION '[STOCK_INSUFICIENTE_ZONA] Stock fisico insuficiente para facturar.' USING ERRCODE = 'P0001';
    END IF;

    SELECT mk.id INTO v_mov_sep_id
    FROM public.movimientos_kardex mk
    WHERE mk.referencia_operacion_id = p_pedido_id
      AND mk.producto_id = v_rec_prod.producto_id
      AND mk.tipo_movimiento = 'SALIDA_SEPARACION'
      AND NOT EXISTS (
        SELECT 1 FROM public.movimientos_kardex mk2
        WHERE mk2.movimiento_origen_id = mk.id
          AND mk2.tipo_movimiento = 'INGRESO_LIBERACION_SEPARACION'
      )
    ORDER BY mk.correlativo_kardex DESC
    LIMIT 1;

    IF v_mov_sep_id IS NOT NULL THEN
      INSERT INTO public.movimientos_kardex (
        empresa_id, almacen_id, zona_id, producto_id, tipo_movimiento,
        documento_tipo, documento_numero, referencia_operacion_id, detalle_operacion,
        cantidad_entrada, cantidad_salida, saldo_cantidad,
        costo_unitario_usd, tc_sunat_aplicado, movimiento_origen_id, creado_por
      )
      SELECT
        mk.empresa_id, mk.almacen_id, mk.zona_id, mk.producto_id, 'INGRESO_LIBERACION_SEPARACION',
        'CIERRE_SEPARACION', v_pedido.numero_pedido::text, p_pedido_id,
        'Cierre de separacion por facturacion Pedido #' || v_pedido.numero_pedido::text,
        v_rec_prod.qty_total, 0, v_saldo_actual,
        mk.costo_unitario_usd, v_pedido.tc_sunat_aplicado, mk.id, v_uid
      FROM public.movimientos_kardex mk
      WHERE mk.id = v_mov_sep_id;
    END IF;

    UPDATE public.stock_almacen
    SET
      stock_fisico = stock_fisico - v_rec_prod.qty_total,
      stock_reservado = GREATEST(0, stock_reservado - v_rec_prod.qty_total)
    WHERE almacen_id = v_pedido.almacen_id AND producto_id = v_rec_prod.producto_id;
  END LOOP;

  FOR v_rec_zona IN
    SELECT piz.zona_id, pi.producto_id, SUM(piz.cantidad_asignada)::integer AS qty_zona
    FROM public.pedido_item_zonas piz
    JOIN public.pedido_items pi ON pi.id = piz.pedido_item_id
    WHERE pi.pedido_id = p_pedido_id
    GROUP BY piz.zona_id, pi.producto_id
    ORDER BY pi.producto_id ASC, piz.zona_id ASC
  LOOP
    UPDATE public.stock_zona
    SET
      cantidad_fisica = cantidad_fisica - v_rec_zona.qty_zona,
      cantidad_reservada = GREATEST(0, cantidad_reservada - v_rec_zona.qty_zona)
    WHERE almacen_id = v_pedido.almacen_id
      AND zona_id = v_rec_zona.zona_id
      AND producto_id = v_rec_zona.producto_id;
  END LOOP;

  INSERT INTO public.comprobantes (
    empresa_id, almacen_id, pedido_id, cliente_id, tipo, serie_id, serie, correlativo,
    fecha_vencimiento, moneda, condicion_venta, tc_tienda, tc_sunat_venta,
    subtotal_usd, igv_usd, total_usd, subtotal_pen, igv_pen, total_pen,
    saldo_pendiente_usd, estado_tributario, emitido_por
  ) VALUES (
    v_pedido.empresa_id, v_pedido.almacen_id, p_pedido_id, v_pedido.cliente_id,
    p_tipo_comprobante, v_serie_comp.id, v_serie_comp.serie, v_correlativo_comp,
    v_hoy_lima + (v_pedido.dias_vencimiento || ' days')::interval,
    v_pedido.moneda_facturacion, v_pedido.condicion_venta,
    v_pedido.tc_tienda_aplicado, v_pedido.tc_sunat_aplicado,
    v_pedido.subtotal_usd, v_pedido.igv_usd, v_pedido.total_usd,
    v_pedido.subtotal_pen, v_pedido.igv_pen, v_pedido.total_pen,
    CASE WHEN v_pedido.condicion_venta = 'CREDITO' THEN v_pedido.total_usd ELSE 0.00 END,
    'PENDIENTE', v_uid
  )
  RETURNING id INTO v_comprobante_id;

  IF v_pedido.condicion_venta = 'CREDITO' THEN
    UPDATE public.clientes
    SET deuda_actual_usd = deuda_actual_usd + v_pedido.total_usd
    WHERE id = v_pedido.cliente_id;
  END IF;

  FOR v_rec_item IN
    SELECT pi.*, p.codigo AS codigo_producto, p.codigo_sunat, p.descripcion, p.unidad_medida_sunat,
           sa.stock_fisico AS saldo_post_venta,
           (SELECT piz.zona_id FROM public.pedido_item_zonas piz WHERE piz.pedido_item_id = pi.id LIMIT 1) AS zona_principal_id
    FROM public.pedido_items pi
    JOIN public.productos p ON p.id = pi.producto_id
    JOIN public.stock_almacen sa ON sa.almacen_id = v_pedido.almacen_id AND sa.producto_id = pi.producto_id
    WHERE pi.pedido_id = p_pedido_id
    ORDER BY pi.numero_linea ASC
  LOOP
    IF v_pedido.moneda_facturacion = 'PEN' THEN
      v_tot_linea := v_rec_item.total_linea_pen;
      v_valor_u_sin_igv := CASE WHEN v_pedido.es_exportacion_fob THEN v_rec_item.pu_pen_con_igv ELSE ROUND(v_rec_item.pu_pen_con_igv / 1.18, 6) END;
    ELSE
      v_tot_linea := v_rec_item.total_linea_usd;
      v_valor_u_sin_igv := CASE WHEN v_pedido.es_exportacion_fob THEN v_rec_item.pu_usd_con_igv ELSE ROUND(v_rec_item.pu_usd_con_igv / 1.18, 6) END;
    END IF;

    v_sub_linea := CASE WHEN v_pedido.es_exportacion_fob THEN v_tot_linea ELSE ROUND(v_tot_linea / 1.18, 2) END;
    v_igv_linea := v_tot_linea - v_sub_linea;

    INSERT INTO public.comprobante_items (
      comprobante_id, numero_linea, producto_id, codigo_producto, codigo_sunat,
      descripcion_impresa, unidad_medida, cantidad, valor_unitario_sin_igv,
      precio_unitario_con_igv, subtotal_linea, igv_linea, total_linea,
      costo_unitario_usd_congelado
    ) VALUES (
      v_comprobante_id, v_rec_item.numero_linea, v_rec_item.producto_id,
      v_rec_item.codigo_producto, v_rec_item.codigo_sunat, v_rec_item.descripcion,
      v_rec_item.unidad_medida_sunat, v_rec_item.cantidad, v_valor_u_sin_igv,
      CASE WHEN v_pedido.moneda_facturacion = 'PEN' THEN v_rec_item.pu_pen_con_igv ELSE v_rec_item.pu_usd_con_igv END,
      v_sub_linea, v_igv_linea, v_tot_linea, v_rec_item.costo_unitario_usd
    );

    INSERT INTO public.movimientos_kardex (
      empresa_id, almacen_id, zona_id, producto_id, tipo_movimiento,
      documento_tipo, documento_serie, documento_numero, referencia_operacion_id,
      detalle_operacion, cantidad_entrada, cantidad_salida, saldo_cantidad,
      costo_unitario_usd, precio_venta_usd, tc_sunat_aplicado, creado_por
    ) VALUES (
      v_pedido.empresa_id, v_pedido.almacen_id, v_rec_item.zona_principal_id,
      v_rec_item.producto_id, 'SALIDA_VENTA', p_tipo_comprobante::text,
      v_serie_comp.serie, v_correlativo_comp::text, v_comprobante_id,
      'Venta segun Pedido #' || v_pedido.numero_pedido::text,
      0, v_rec_item.cantidad, v_rec_item.saldo_post_venta,
      v_rec_item.costo_unitario_usd, v_rec_item.pu_usd_con_igv,
      v_pedido.tc_sunat_aplicado, v_uid
    );
  END LOOP;

  IF p_emitir_guia THEN
    v_correlativo_guia := v_serie_guia.ultimo_correlativo + 1;
    UPDATE public.series_documentos SET ultimo_correlativo = v_correlativo_guia WHERE id = v_serie_guia.id;

    INSERT INTO public.guias_remision (
      empresa_id, almacen_origen_id, pedido_id, comprobante_id,
      serie_id, serie, correlativo, es_electronica, motivo_traslado_sunat,
      modalidad_transporte, fecha_inicio_traslado,
      punto_partida_direccion, punto_partida_ubigeo,
      punto_llegada_direccion, punto_llegada_ubigeo,
      peso_bruto_total_kg, numero_bultos, agencia_transporte_id,
      chofer_vehiculo_id, receptor_nombre, receptor_dni, emitido_por
    ) VALUES (
      v_pedido.empresa_id, v_pedido.almacen_id, p_pedido_id, v_comprobante_id,
      v_serie_guia.id, v_serie_guia.serie, v_correlativo_guia, v_serie_guia.es_electronica,
      '01', COALESCE(p_datos_transporte ->> 'modalidad_transporte', '01'),
      COALESCE((p_datos_transporte ->> 'fecha_inicio_traslado')::date, v_hoy_lima),
      v_almacen.direccion, v_almacen.ubigeo,
      COALESCE(v_pedido.punto_entrega_direccion, v_almacen.direccion),
      COALESCE(v_pedido.punto_entrega_ubigeo, v_almacen.ubigeo),
      GREATEST(0.100, v_pedido.peso_total_kg),
      GREATEST(1, COALESCE((p_datos_transporte ->> 'numero_bultos')::integer, 1)),
      v_pedido.agencia_transporte_id,
      NULLIF(p_datos_transporte ->> 'chofer_vehiculo_id', '')::uuid,
      v_pedido.receptor_nombre, v_pedido.receptor_dni, v_uid
    )
    RETURNING id INTO v_guia_id;
  END IF;

  UPDATE public.pedidos SET estado = 'FACTURADO' WHERE id = p_pedido_id;

  INSERT INTO public.auditoria_eventos (
    usuario_id, rol_ejecutor, almacen_contexto_id, modulo, accion,
    entidad_tabla, entidad_id, motivo, estado_anterior, estado_nuevo
  ) VALUES (
    v_uid, v_rol, v_pedido.almacen_id, 'FACTURACION', 'FACTURAR_PEDIDO',
    'comprobantes', v_comprobante_id, 'Facturacion de Pedido #' || v_pedido.numero_pedido::text,
    jsonb_build_object('pedido_estado', v_pedido.estado),
    jsonb_build_object('comprobante', v_serie_comp.serie || '-' || v_correlativo_comp::text, 'guia_id', v_guia_id)
  );

  RETURN jsonb_build_object(
    'comprobante_id', v_comprobante_id,
    'numero_formateado', v_serie_comp.serie || '-' || v_correlativo_comp::text,
    'guia_id', v_guia_id,
    'pedido_id', p_pedido_id
  );
END;
$$;

-- 2. rpc_anular_comprobante_o_emitir_nc con fn_fecha_lima() y validacion de almacen autorizado
CREATE OR REPLACE FUNCTION public.rpc_anular_comprobante_o_emitir_nc(
  p_comprobante_id uuid,
  p_modo varchar,
  p_serie_nc_id uuid DEFAULT NULL,
  p_motivo varchar DEFAULT ''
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
  v_serie_nc public.series_documentos%ROWTYPE;
  v_nc_id uuid;
  v_correlativo_nc integer;
  v_zona_defecto_id uuid;
  v_rec_item record;
  v_rec_zona record;
  v_mov_origen_id uuid;
  v_saldo_post integer;
  v_tiene_pedido_zonas boolean := false;
  v_hoy_lima date := public.fn_fecha_lima();
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION '[NO_AUTENTICADO] Sesion no autenticada.' USING ERRCODE = 'P0001';
  END IF;

  IF v_rol NOT IN ('ADMIN', 'CAJA_CREDITOS') THEN
    RAISE EXCEPTION '[NO_AUTORIZADO] Solo ADMIN o CAJA_CREDITOS pueden anular comprobantes o emitir Notas de Credito.' USING ERRCODE = 'P0001';
  END IF;

  IF p_modo NOT IN ('ANULACION_DIRECTA', 'NOTA_CREDITO_TOTAL') THEN
    RAISE EXCEPTION '[VALIDACION_FALLIDA] Modo de anulacion invalido: %', p_modo USING ERRCODE = 'P0001';
  END IF;

  IF length(trim(COALESCE(p_motivo, ''))) < 10 THEN
    RAISE EXCEPTION '[VALIDACION_FALLIDA] El motivo de anulacion o nota de credito debe tener al menos 10 caracteres.' USING ERRCODE = 'P0001';
  END IF;

  SELECT * INTO v_comp FROM public.comprobantes WHERE id = p_comprobante_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION '[VALIDACION_FALLIDA] Comprobante no encontrado.' USING ERRCODE = 'P0001';
  END IF;

  IF v_rol <> 'ADMIN' AND NOT (v_comp.almacen_id = ANY(public.fn_almacenes_autorizados())) THEN
    RAISE EXCEPTION '[NO_AUTORIZADO] No tiene autorizacion para anular comprobantes de esta sede.' USING ERRCODE = 'P0001';
  END IF;

  IF v_comp.estado_tributario = 'ANULADO' THEN
    RAISE EXCEPTION '[CONFLICTO_CONCURRENCIA] El comprobante ya fue anulado.' USING ERRCODE = 'P0001';
  END IF;

  SELECT id INTO v_zona_defecto_id
  FROM public.zonas_almacen
  WHERE almacen_id = v_comp.almacen_id AND es_zona_defecto = true
  LIMIT 1;

  IF p_modo = 'NOTA_CREDITO_TOTAL' THEN
    IF p_serie_nc_id IS NULL THEN
      RAISE EXCEPTION '[VALIDACION_FALLIDA] Debe seleccionar la serie de Nota de Credito.' USING ERRCODE = 'P0001';
    END IF;
    SELECT * INTO v_serie_nc FROM public.series_documentos WHERE id = p_serie_nc_id FOR UPDATE;
    v_correlativo_nc := v_serie_nc.ultimo_correlativo + 1;
    UPDATE public.series_documentos SET ultimo_correlativo = v_correlativo_nc WHERE id = v_serie_nc.id;

    INSERT INTO public.comprobantes (
      empresa_id, almacen_id, pedido_id, cliente_id, tipo,
      serie_id, serie, correlativo, fecha_vencimiento, moneda,
      condicion_venta, tc_tienda, tc_sunat_venta,
      subtotal_usd, igv_usd, total_usd,
      subtotal_pen, igv_pen, total_pen,
      saldo_pendiente_usd, comprobante_afectado_id, motivo_nota_o_anulacion,
      estado_tributario, emitido_por
    ) VALUES (
      v_comp.empresa_id, v_comp.almacen_id, v_comp.pedido_id, v_comp.cliente_id, 'NOTA_CREDITO',
      v_serie_nc.id, v_serie_nc.serie, v_correlativo_nc, v_hoy_lima, v_comp.moneda,
      v_comp.condicion_venta, v_comp.tc_tienda, v_comp.tc_sunat_venta,
      v_comp.subtotal_usd, v_comp.igv_usd, v_comp.total_usd,
      v_comp.subtotal_pen, v_comp.igv_pen, v_comp.total_pen,
      0.00, v_comp.id, p_motivo, 'PENDIENTE', v_uid
    )
    RETURNING id INTO v_nc_id;
  END IF;

  UPDATE public.comprobantes
  SET
    estado_tributario = 'ANULADO',
    motivo_nota_o_anulacion = p_motivo,
    anulado_por = v_uid,
    anulado_en = now(),
    saldo_pendiente_usd = 0.00
  WHERE id = p_comprobante_id;

  IF v_comp.saldo_pendiente_usd > 0 THEN
    UPDATE public.clientes
    SET deuda_actual_usd = GREATEST(0, deuda_actual_usd - v_comp.saldo_pendiente_usd)
    WHERE id = v_comp.cliente_id;
  END IF;

  FOR v_rec_item IN
    SELECT ci.*
    FROM public.comprobante_items ci
    WHERE ci.comprobante_id = p_comprobante_id
    ORDER BY ci.producto_id ASC, ci.numero_linea ASC
  LOOP
    UPDATE public.stock_almacen
    SET stock_fisico = stock_fisico + v_rec_item.cantidad
    WHERE almacen_id = v_comp.almacen_id AND producto_id = v_rec_item.producto_id
    RETURNING stock_fisico INTO v_saldo_post;

    v_tiene_pedido_zonas := false;
    IF v_comp.pedido_id IS NOT NULL THEN
      FOR v_rec_zona IN
        SELECT piz.zona_id, piz.cantidad_asignada
        FROM public.pedido_item_zonas piz
        JOIN public.pedido_items pi ON pi.id = piz.pedido_item_id
        WHERE pi.pedido_id = v_comp.pedido_id
          AND pi.producto_id = v_rec_item.producto_id
          AND pi.numero_linea = v_rec_item.numero_linea
        ORDER BY piz.zona_id ASC
      LOOP
        v_tiene_pedido_zonas := true;
        INSERT INTO public.stock_zona (almacen_id, zona_id, producto_id, cantidad_fisica, cantidad_reservada)
        VALUES (v_comp.almacen_id, v_rec_zona.zona_id, v_rec_item.producto_id, v_rec_zona.cantidad_asignada, 0)
        ON CONFLICT (zona_id, producto_id)
        DO UPDATE SET cantidad_fisica = public.stock_zona.cantidad_fisica + v_rec_zona.cantidad_asignada;
      END LOOP;
    END IF;

    IF NOT v_tiene_pedido_zonas THEN
      INSERT INTO public.stock_zona (almacen_id, zona_id, producto_id, cantidad_fisica, cantidad_reservada)
      VALUES (v_comp.almacen_id, v_zona_defecto_id, v_rec_item.producto_id, v_rec_item.cantidad, 0)
      ON CONFLICT (zona_id, producto_id)
      DO UPDATE SET cantidad_fisica = public.stock_zona.cantidad_fisica + v_rec_item.cantidad;
    END IF;

    SELECT id INTO v_mov_origen_id
    FROM public.movimientos_kardex
    WHERE referencia_operacion_id = p_comprobante_id AND producto_id = v_rec_item.producto_id
    ORDER BY correlativo_kardex ASC
    LIMIT 1;

    INSERT INTO public.movimientos_kardex (
      empresa_id, almacen_id, zona_id, producto_id, tipo_movimiento,
      documento_tipo, documento_serie, documento_numero, referencia_operacion_id,
      detalle_operacion, cantidad_entrada, cantidad_salida, saldo_cantidad,
      costo_unitario_usd, precio_venta_usd, tc_sunat_aplicado, movimiento_origen_id, creado_por
    ) VALUES (
      v_comp.empresa_id, v_comp.almacen_id, v_zona_defecto_id, v_rec_item.producto_id,
      CASE WHEN p_modo = 'NOTA_CREDITO_TOTAL' THEN 'INGRESO_DEVOLUCION_NC'::public.tipo_movimiento_kardex ELSE 'REVERSION_ANULACION'::public.tipo_movimiento_kardex END,
      CASE WHEN p_modo = 'NOTA_CREDITO_TOTAL' THEN 'NOTA_CREDITO' ELSE v_comp.tipo::text END,
      COALESCE(v_serie_nc.serie, v_comp.serie),
      COALESCE(v_correlativo_nc::text, v_comp.correlativo::text),
      COALESCE(v_nc_id, p_comprobante_id),
      'Reversion ' || v_comp.numero_formateado || ': ' || p_motivo,
      v_rec_item.cantidad, 0, v_saldo_post,
      v_rec_item.costo_unitario_usd_congelado, v_rec_item.precio_unitario_con_igv,
      v_comp.tc_sunat_venta, v_mov_origen_id, v_uid
    );
  END LOOP;

  IF v_comp.pedido_id IS NOT NULL THEN
    UPDATE public.pedidos SET estado = 'ANULADO', motivo_autorizacion_o_rechazo = p_motivo WHERE id = v_comp.pedido_id;
  END IF;

  INSERT INTO public.auditoria_eventos (
    usuario_id, rol_ejecutor, almacen_contexto_id, modulo, accion,
    entidad_tabla, entidad_id, motivo, estado_anterior, estado_nuevo
  ) VALUES (
    v_uid, v_rol, v_comp.almacen_id, 'FACTURACION', 'ANULAR_COMPROBANTE',
    'comprobantes', p_comprobante_id, p_motivo,
    jsonb_build_object('estado_tributario', v_comp.estado_tributario),
    jsonb_build_object('estado_tributario', 'ANULADO', 'modo', p_modo, 'nota_credito_id', v_nc_id)
  );

  RETURN jsonb_build_object(
    'comprobante_anulado_id', p_comprobante_id,
    'nota_credito_id', v_nc_id,
    'modo', p_modo
  );
END;
$$;

-- 3. rpc_movimiento_almacen_zonas: impedir que ALMACENERO inyecte costo_unitario_usd
CREATE OR REPLACE FUNCTION public.rpc_movimiento_almacen_zonas(
  p_tipo_operacion varchar,
  p_empresa_id uuid,
  p_almacen_origen_id uuid,
  p_almacen_destino_id uuid DEFAULT NULL,
  p_motivo varchar DEFAULT '',
  p_documento_soporte varchar DEFAULT '',
  p_items jsonb DEFAULT '[]'::jsonb
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_rol public.rol_sistema := public.fn_rol_actual();
  v_ref_id uuid := gen_random_uuid();
  v_tc_sunat numeric(8,4);
  v_tc_tienda numeric(8,4);
  v_zona_defecto_dest uuid;
  v_rec record;
  v_movimientos_gen integer := 0;
  v_stock_actual public.stock_almacen%ROWTYPE;
  v_zona_actual public.stock_zona%ROWTYPE;
  v_nuevo_fisico integer;
  v_nuevo_costo_usd numeric(12,4);
  v_costo_item numeric(12,4);
  v_traslado_id uuid;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION '[NO_AUTENTICADO] Sesion no autenticada.' USING ERRCODE = 'P0001';
  END IF;

  IF v_rol NOT IN ('ADMIN', 'ALMACENERO') THEN
    RAISE EXCEPTION '[NO_AUTORIZADO] Solo ADMIN o ALMACENERO pueden ejecutar movimientos de almacen.' USING ERRCODE = 'P0001';
  END IF;

  IF v_rol = 'ALMACENERO' AND NOT (p_almacen_origen_id = ANY(public.fn_almacenes_autorizados())) THEN
    RAISE EXCEPTION '[NO_AUTORIZADO] Almacen no autorizado para este usuario.' USING ERRCODE = 'P0001';
  END IF;

  IF p_tipo_operacion NOT IN (
    'NOTA_INGRESO', 'AJUSTE_INGRESO', 'AJUSTE_SALIDA',
    'TRASLADO_INTERNO_ZONA', 'TRASLADO_SALIDA_SEDE', 'TRASLADO_RECEPCION_SEDE'
  ) THEN
    RAISE EXCEPTION '[VALIDACION_FALLIDA] Tipo de operacion de almacen invalido: %', p_tipo_operacion USING ERRCODE = 'P0001';
  END IF;

  IF jsonb_typeof(p_items) <> 'array' OR jsonb_array_length(p_items) = 0 THEN
    RAISE EXCEPTION '[VALIDACION_FALLIDA] Debe incluir al menos un item en el movimiento.' USING ERRCODE = 'P0001';
  END IF;

  SELECT tc_sunat_venta, tc_tienda_venta INTO v_tc_sunat, v_tc_tienda
  FROM public.tipos_cambio_diario
  WHERE empresa_id = p_empresa_id AND vigente = true
  ORDER BY fecha DESC, creado_en DESC
  LIMIT 1;
  v_tc_sunat := COALESCE(v_tc_sunat, 3.5100);
  v_tc_tienda := COALESCE(v_tc_tienda, 3.5100);

  IF p_almacen_destino_id IS NOT NULL THEN
    SELECT id INTO v_zona_defecto_dest
    FROM public.zonas_almacen
    WHERE almacen_id = p_almacen_destino_id AND es_zona_defecto = true
    LIMIT 1;
  END IF;

  IF p_tipo_operacion IN ('TRASLADO_SALIDA_SEDE', 'TRASLADO_RECEPCION_SEDE') THEN
    IF p_almacen_destino_id IS NULL THEN
      RAISE EXCEPTION '[VALIDACION_FALLIDA] Almacen destino obligatorio para traslados entre sedes.' USING ERRCODE = 'P0001';
    END IF;
    INSERT INTO public.traslados_almacen (
      empresa_id, almacen_origen_id, almacen_destino_id,
      es_traslado_interno_zonas, estado, motivo, solicitado_por,
      despachado_por, despachado_en,
      recibido_por, recibido_en
    ) VALUES (
      p_empresa_id, p_almacen_origen_id, p_almacen_destino_id,
      false,
      CASE WHEN p_tipo_operacion = 'TRASLADO_RECEPCION_SEDE' THEN 'RECIBIDO'::public.estado_traslado ELSE 'EN_TRANSITO'::public.estado_traslado END,
      COALESCE(NULLIF(trim(p_motivo), ''), p_tipo_operacion),
      v_uid, v_uid, now(),
      CASE WHEN p_tipo_operacion = 'TRASLADO_RECEPCION_SEDE' THEN v_uid ELSE NULL END,
      CASE WHEN p_tipo_operacion = 'TRASLADO_RECEPCION_SEDE' THEN now() ELSE NULL END
    )
    RETURNING id INTO v_traslado_id;
    v_ref_id := v_traslado_id;
  END IF;

  FOR v_rec IN
    SELECT
      (elem ->> 'producto_id')::uuid AS producto_id,
      (elem ->> 'zona_origen_id')::uuid AS zona_origen_id,
      COALESCE((elem ->> 'zona_destino_id')::uuid, v_zona_defecto_dest) AS zona_destino_id,
      (elem ->> 'cantidad')::integer AS cantidad,
      CASE
        WHEN v_rol = 'ADMIN' THEN COALESCE((elem ->> 'costo_unitario_usd')::numeric(12,4), 0)
        ELSE 0
      END AS costo_unitario_usd
    FROM jsonb_array_elements(p_items) AS elem
    ORDER BY (elem ->> 'producto_id')::uuid ASC,
             COALESCE((elem ->> 'zona_origen_id')::uuid, '00000000-0000-0000-0000-000000000000'::uuid) ASC
  LOOP
    IF v_rec.cantidad <= 0 THEN
      RAISE EXCEPTION '[VALIDACION_FALLIDA] Cantidad debe ser mayor a cero.' USING ERRCODE = 'P0001';
    END IF;

    IF p_tipo_operacion = 'TRASLADO_INTERNO_ZONA' THEN
      IF v_rec.zona_origen_id IS NULL OR v_rec.zona_destino_id IS NULL OR v_rec.zona_origen_id = v_rec.zona_destino_id THEN
        RAISE EXCEPTION '[VALIDACION_FALLIDA] Zonas origen y destino deben ser distintas.' USING ERRCODE = 'P0001';
      END IF;

      IF v_rec.zona_origen_id < v_rec.zona_destino_id THEN
        SELECT * INTO v_zona_actual FROM public.stock_zona WHERE zona_id = v_rec.zona_origen_id AND producto_id = v_rec.producto_id FOR UPDATE;
        PERFORM 1 FROM public.stock_zona WHERE zona_id = v_rec.zona_destino_id AND producto_id = v_rec.producto_id FOR UPDATE;
      ELSE
        PERFORM 1 FROM public.stock_zona WHERE zona_id = v_rec.zona_destino_id AND producto_id = v_rec.producto_id FOR UPDATE;
        SELECT * INTO v_zona_actual FROM public.stock_zona WHERE zona_id = v_rec.zona_origen_id AND producto_id = v_rec.producto_id FOR UPDATE;
      END IF;

      IF NOT FOUND OR v_zona_actual.cantidad_disponible < v_rec.cantidad THEN
        RAISE EXCEPTION '[STOCK_INSUFICIENTE_ZONA] Stock disponible insuficiente en zona origen.' USING ERRCODE = 'P0001';
      END IF;

      UPDATE public.stock_zona
      SET cantidad_fisica = cantidad_fisica - v_rec.cantidad
      WHERE zona_id = v_rec.zona_origen_id AND producto_id = v_rec.producto_id;

      INSERT INTO public.stock_zona (almacen_id, zona_id, producto_id, cantidad_fisica, cantidad_reservada)
      VALUES (p_almacen_origen_id, v_rec.zona_destino_id, v_rec.producto_id, v_rec.cantidad, 0)
      ON CONFLICT (zona_id, producto_id)
      DO UPDATE SET cantidad_fisica = public.stock_zona.cantidad_fisica + v_rec.cantidad;

      INSERT INTO public.auditoria_eventos (
        usuario_id, rol_ejecutor, almacen_contexto_id, modulo, accion,
        entidad_tabla, entidad_id, motivo, estado_nuevo
      ) VALUES (
        v_uid, v_rol, p_almacen_origen_id, 'ALMACEN', 'TRASLADO_INTERNO_ZONA',
        'stock_zona', v_rec.producto_id, p_motivo,
        jsonb_build_object('zona_origen_id', v_rec.zona_origen_id, 'zona_destino_id', v_rec.zona_destino_id, 'cantidad', v_rec.cantidad)
      );

    ELSIF p_tipo_operacion IN ('NOTA_INGRESO', 'AJUSTE_INGRESO') THEN
      INSERT INTO public.stock_almacen (almacen_id, producto_id, stock_fisico, stock_reservado, costo_promedio_usd, costo_promedio_pen)
      VALUES (p_almacen_origen_id, v_rec.producto_id, 0, 0, v_rec.costo_unitario_usd, ROUND(v_rec.costo_unitario_usd * v_tc_tienda, 4))
      ON CONFLICT (almacen_id, producto_id) DO NOTHING;

      SELECT * INTO v_stock_actual
      FROM public.stock_almacen
      WHERE almacen_id = p_almacen_origen_id AND producto_id = v_rec.producto_id
      FOR UPDATE;

      v_nuevo_fisico := v_stock_actual.stock_fisico + v_rec.cantidad;
      v_costo_item := CASE WHEN v_rec.costo_unitario_usd > 0 THEN v_rec.costo_unitario_usd ELSE v_stock_actual.costo_promedio_usd END;
      IF p_tipo_operacion = 'NOTA_INGRESO' AND v_rec.costo_unitario_usd > 0 AND v_nuevo_fisico > 0 THEN
        v_nuevo_costo_usd := ROUND(
          ((v_stock_actual.stock_fisico * v_stock_actual.costo_promedio_usd) + (v_rec.cantidad * v_rec.costo_unitario_usd)) / v_nuevo_fisico,
          4
        );
      ELSE
        v_nuevo_costo_usd := v_stock_actual.costo_promedio_usd;
      END IF;

      UPDATE public.stock_almacen
      SET
        stock_fisico = v_nuevo_fisico,
        costo_promedio_usd = v_nuevo_costo_usd,
        costo_promedio_pen = ROUND(v_nuevo_costo_usd * v_tc_tienda, 4)
      WHERE id = v_stock_actual.id;

      INSERT INTO public.stock_zona (almacen_id, zona_id, producto_id, cantidad_fisica, cantidad_reservada)
      VALUES (p_almacen_origen_id, v_rec.zona_origen_id, v_rec.producto_id, v_rec.cantidad, 0)
      ON CONFLICT (zona_id, producto_id)
      DO UPDATE SET cantidad_fisica = public.stock_zona.cantidad_fisica + v_rec.cantidad;

      INSERT INTO public.movimientos_kardex (
        empresa_id, almacen_id, zona_id, producto_id, tipo_movimiento,
        documento_tipo, documento_numero, referencia_operacion_id, detalle_operacion,
        cantidad_entrada, cantidad_salida, saldo_cantidad,
        costo_unitario_usd, tc_sunat_aplicado, creado_por
      ) VALUES (
        p_empresa_id, p_almacen_origen_id, v_rec.zona_origen_id, v_rec.producto_id,
        CASE WHEN p_tipo_operacion = 'NOTA_INGRESO' THEN 'INGRESO_COMPRA'::public.tipo_movimiento_kardex ELSE 'INGRESO_AJUSTE'::public.tipo_movimiento_kardex END,
        p_tipo_operacion, COALESCE(NULLIF(trim(p_documento_soporte), ''), 'S/N'), v_ref_id,
        COALESCE(NULLIF(trim(p_motivo), ''), p_tipo_operacion),
        v_rec.cantidad, 0, v_nuevo_fisico, v_costo_item, v_tc_sunat, v_uid
      );
      v_movimientos_gen := v_movimientos_gen + 1;

    ELSIF p_tipo_operacion IN ('AJUSTE_SALIDA', 'TRASLADO_SALIDA_SEDE', 'TRASLADO_RECEPCION_SEDE') THEN
      SELECT * INTO v_stock_actual
      FROM public.stock_almacen
      WHERE almacen_id = p_almacen_origen_id AND producto_id = v_rec.producto_id
      FOR UPDATE;

      IF NOT FOUND OR v_stock_actual.stock_disponible < v_rec.cantidad THEN
        RAISE EXCEPTION '[STOCK_INSUFICIENTE_ZONA] Stock disponible insuficiente en almacen origen.' USING ERRCODE = 'P0001';
      END IF;

      SELECT * INTO v_zona_actual
      FROM public.stock_zona
      WHERE almacen_id = p_almacen_origen_id AND zona_id = v_rec.zona_origen_id AND producto_id = v_rec.producto_id
      FOR UPDATE;

      IF NOT FOUND OR v_zona_actual.cantidad_disponible < v_rec.cantidad THEN
        RAISE EXCEPTION '[STOCK_INSUFICIENTE_ZONA] Stock disponible insuficiente en zona origen.' USING ERRCODE = 'P0001';
      END IF;

      v_nuevo_fisico := v_stock_actual.stock_fisico - v_rec.cantidad;

      UPDATE public.stock_almacen
      SET stock_fisico = v_nuevo_fisico
      WHERE id = v_stock_actual.id;

      UPDATE public.stock_zona
      SET cantidad_fisica = cantidad_fisica - v_rec.cantidad
      WHERE id = v_zona_actual.id;

      INSERT INTO public.movimientos_kardex (
        empresa_id, almacen_id, zona_id, producto_id, tipo_movimiento,
        documento_tipo, documento_numero, referencia_operacion_id, detalle_operacion,
        cantidad_entrada, cantidad_salida, saldo_cantidad,
        costo_unitario_usd, tc_sunat_aplicado, creado_por
      ) VALUES (
        p_empresa_id, p_almacen_origen_id, v_rec.zona_origen_id, v_rec.producto_id,
        CASE WHEN p_tipo_operacion = 'AJUSTE_SALIDA' THEN 'SALIDA_AJUSTE'::public.tipo_movimiento_kardex ELSE 'SALIDA_TRASLADO'::public.tipo_movimiento_kardex END,
        p_tipo_operacion, COALESCE(NULLIF(trim(p_documento_soporte), ''), 'S/N'), v_ref_id,
        COALESCE(NULLIF(trim(p_motivo), ''), p_tipo_operacion),
        0, v_rec.cantidad, v_nuevo_fisico, v_stock_actual.costo_promedio_usd, v_tc_sunat, v_uid
      );
      v_movimientos_gen := v_movimientos_gen + 1;

      IF p_tipo_operacion IN ('TRASLADO_SALIDA_SEDE', 'TRASLADO_RECEPCION_SEDE') THEN
        INSERT INTO public.traslado_items (
          traslado_id, producto_id, zona_origen_id, zona_destino_id,
          cantidad_enviada, cantidad_recibida
        ) VALUES (
          v_traslado_id, v_rec.producto_id, v_rec.zona_origen_id, v_rec.zona_destino_id,
          v_rec.cantidad,
          CASE WHEN p_tipo_operacion = 'TRASLADO_RECEPCION_SEDE' THEN v_rec.cantidad ELSE 0 END
        );

        IF p_tipo_operacion = 'TRASLADO_RECEPCION_SEDE' THEN
          INSERT INTO public.stock_almacen (almacen_id, producto_id, stock_fisico, stock_reservado, costo_promedio_usd, costo_promedio_pen)
          VALUES (p_almacen_destino_id, v_rec.producto_id, 0, 0, v_stock_actual.costo_promedio_usd, v_stock_actual.costo_promedio_pen)
          ON CONFLICT (almacen_id, producto_id) DO NOTHING;

          SELECT * INTO v_stock_actual
          FROM public.stock_almacen
          WHERE almacen_id = p_almacen_destino_id AND producto_id = v_rec.producto_id
          FOR UPDATE;

          v_nuevo_fisico := v_stock_actual.stock_fisico + v_rec.cantidad;
          UPDATE public.stock_almacen
          SET stock_fisico = v_nuevo_fisico
          WHERE id = v_stock_actual.id;

          INSERT INTO public.stock_zona (almacen_id, zona_id, producto_id, cantidad_fisica, cantidad_reservada)
          VALUES (p_almacen_destino_id, v_rec.zona_destino_id, v_rec.producto_id, v_rec.cantidad, 0)
          ON CONFLICT (zona_id, producto_id)
          DO UPDATE SET cantidad_fisica = public.stock_zona.cantidad_fisica + v_rec.cantidad;

          INSERT INTO public.movimientos_kardex (
            empresa_id, almacen_id, zona_id, producto_id, tipo_movimiento,
            documento_tipo, documento_numero, referencia_operacion_id, detalle_operacion,
            cantidad_entrada, cantidad_salida, saldo_cantidad,
            costo_unitario_usd, tc_sunat_aplicado, creado_por
          ) VALUES (
            p_empresa_id, p_almacen_destino_id, v_rec.zona_destino_id, v_rec.producto_id,
            'INGRESO_TRASLADO', 'TRASLADO', COALESCE(NULLIF(trim(p_documento_soporte), ''), 'S/N'), v_ref_id,
            COALESCE(NULLIF(trim(p_motivo), ''), 'Recepcion de traslado entre sedes'),
            v_rec.cantidad, 0, v_nuevo_fisico, v_stock_actual.costo_promedio_usd, v_tc_sunat, v_uid
          );
          v_movimientos_gen := v_movimientos_gen + 1;
        END IF;
      END IF;
    END IF;
  END LOOP;

  RETURN jsonb_build_object(
    'referencia_id', v_ref_id,
    'tipo_operacion', p_tipo_operacion,
    'movimientos_generados', v_movimientos_gen
  );
END;
$$;
