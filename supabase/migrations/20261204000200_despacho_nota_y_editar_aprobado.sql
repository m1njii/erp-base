-- ============================================================================
-- 1. Programacion de ruta en pedidos (nota_ruta + registro de salida a ruta)
-- 2. Edicion de pedido APROBADO y no facturado solo por ADMIN (atomicamente)
-- ============================================================================

ALTER TABLE public.pedidos
  ADD COLUMN IF NOT EXISTS nota_ruta varchar(300),
  ADD COLUMN IF NOT EXISTS despachado_ruta_en timestamptz,
  ADD COLUMN IF NOT EXISTS despachado_ruta_por uuid REFERENCES public.perfiles_usuario(id) ON DELETE SET NULL;

-- RPC para que ALMACENERO o ADMIN registre la salida fisica a ruta
CREATE OR REPLACE FUNCTION public.rpc_marcar_pedido_en_ruta(
  p_pedido_id uuid,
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
  v_pedido public.pedidos%ROWTYPE;
  v_ahora timestamptz := now();
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION '[NO_AUTENTICADO] Sesion no autenticada.' USING ERRCODE = 'P0001';
  END IF;

  IF v_rol NOT IN ('ADMIN', 'ALMACENERO') THEN
    RAISE EXCEPTION '[NO_AUTORIZADO] Solo ADMIN o ALMACENERO pueden registrar salida a ruta.' USING ERRCODE = 'P0001';
  END IF;

  SELECT * INTO v_pedido FROM public.pedidos WHERE id = p_pedido_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION '[NO_ENCONTRADO] Pedido no encontrado.' USING ERRCODE = 'P0001';
  END IF;

  IF v_rol <> 'ADMIN' AND NOT (v_pedido.almacen_id = ANY(public.fn_almacenes_autorizados())) THEN
    RAISE EXCEPTION '[NO_AUTORIZADO] No tienes permisos en la sede del pedido.' USING ERRCODE = 'P0001';
  END IF;

  IF v_pedido.estado NOT IN ('APROBADO', 'FACTURADO', 'EN_DESPACHO', 'DESPACHADO_PARCIAL') THEN
    RAISE EXCEPTION '[REGLA_NEGOCIO] El pedido en estado % no esta habilitado para salida a ruta.', v_pedido.estado USING ERRCODE = 'P0001';
  END IF;

  UPDATE public.pedidos
  SET despachado_ruta_en = v_ahora,
      despachado_ruta_por = v_uid
  WHERE id = p_pedido_id;

  INSERT INTO public.auditoria_eventos (
    usuario_id, rol_ejecutor, almacen_contexto_id, modulo, accion,
    entidad_tabla, entidad_id, motivo, estado_anterior, estado_nuevo
  ) VALUES (
    v_uid, v_rol, v_pedido.almacen_id, 'ALMACEN_DESPACHOS', 'MARCAR_SALIDA_RUTA',
    'pedidos', p_pedido_id,
    COALESCE(NULLIF(trim(COALESCE(p_observacion, '')), ''), 'Salida a ruta registrada para Pedido #' || v_pedido.numero_pedido::text),
    jsonb_build_object('despachado_ruta_en', v_pedido.despachado_ruta_en),
    jsonb_build_object('despachado_ruta_en', v_ahora, 'fecha_despacho_programada', v_pedido.fecha_despacho_programada)
  );

  RETURN jsonb_build_object(
    'pedido_id', p_pedido_id,
    'despachado_ruta_en', v_ahora
  );
END;
$$;

REVOKE ALL ON FUNCTION public.rpc_marcar_pedido_en_ruta(uuid, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.rpc_marcar_pedido_en_ruta(uuid, text) TO authenticated;

-- RPC exclusiva de ADMIN para editar un pedido APROBADO (no facturado) re-reservando stock
CREATE OR REPLACE FUNCTION public.rpc_editar_pedido_aprobado_admin(
  p_pedido_id uuid,
  p_cabecera jsonb DEFAULT '{}'::jsonb,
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
  v_pedido public.pedidos%ROWTYPE;
  v_condicion public.condicion_pago;
  v_moneda public.moneda_iso;
  v_es_fob boolean;
  v_tipo_transporte varchar(10);
  v_tc_tienda numeric(8,4);
  v_tc_sunat numeric(8,4);
  v_rec_prod record;
  v_rec_zona record;
  v_item jsonb;
  v_zona jsonb;
  v_idx smallint := 0;
  v_item_id uuid;
  v_prod_id uuid;
  v_cantidad integer;
  v_pu_usd numeric(12,4);
  v_pu_pen numeric(12,2);
  v_tot_usd numeric(12,2);
  v_tot_pen numeric(12,2);
  v_peso_u numeric(10,3);
  v_peso_l numeric(12,3);
  v_costo_u numeric(12,4);
  v_costo_l numeric(12,2);
  v_precio_lista numeric(12,4);
  v_precio_minimo numeric(12,4);
  v_semaforo varchar(25);
  v_suma_zonas integer;
  v_stock_disp integer;
  v_zona_disp integer;
  v_subtotal_usd numeric(12,2) := 0;
  v_igv_usd numeric(12,2) := 0;
  v_total_usd numeric(12,2) := 0;
  v_subtotal_pen numeric(12,2) := 0;
  v_igv_pen numeric(12,2) := 0;
  v_total_pen numeric(12,2) := 0;
  v_costo_total_usd numeric(12,2) := 0;
  v_utilidad_neta_usd numeric(12,2) := 0;
  v_porcentaje_utilidad numeric(6,2) := 0;
  v_peso_total numeric(12,3) := 0;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION '[NO_AUTENTICADO] Sesion no autenticada.' USING ERRCODE = 'P0001';
  END IF;

  IF v_rol <> 'ADMIN' THEN
    RAISE EXCEPTION '[NO_AUTORIZADO] Solo ADMIN puede editar un pedido ya aprobado.' USING ERRCODE = 'P0001';
  END IF;

  IF jsonb_typeof(p_items) <> 'array' OR jsonb_array_length(p_items) = 0 THEN
    RAISE EXCEPTION '[VALIDACION_FALLIDA] El pedido debe contener al menos un item.' USING ERRCODE = 'P0001';
  END IF;

  SELECT * INTO v_pedido FROM public.pedidos WHERE id = p_pedido_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION '[NO_ENCONTRADO] Pedido no encontrado.' USING ERRCODE = 'P0001';
  END IF;

  IF v_pedido.estado <> 'APROBADO' THEN
    RAISE EXCEPTION '[CONFLICTO_CONCURRENCIA] Solo pedidos en estado APROBADO y sin facturar pueden editarse con esta accion (actual: %).', v_pedido.estado USING ERRCODE = 'P0001';
  END IF;

  -- 1. Liberar reservas actuales del pedido aprobado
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
  DELETE FROM public.pedido_items WHERE pedido_id = p_pedido_id;

  -- 2. Re-insertar items y volver a reservar stock
  v_condicion := COALESCE((p_cabecera ->> 'condicion_venta')::public.condicion_pago, v_pedido.condicion_venta);
  v_moneda := COALESCE((p_cabecera ->> 'moneda_facturacion')::public.moneda_iso, v_pedido.moneda_facturacion);
  v_es_fob := COALESCE((p_cabecera ->> 'es_exportacion_fob')::boolean, v_pedido.es_exportacion_fob);
  v_tipo_transporte := UPPER(COALESCE(NULLIF(trim(p_cabecera ->> 'tipo_transporte'), ''), v_pedido.tipo_transporte, 'PRIVADO'));
  v_tc_tienda := v_pedido.tc_tienda_aplicado;
  v_tc_sunat := v_pedido.tc_sunat_aplicado;

  FOR v_item IN SELECT * FROM jsonb_array_elements(p_items)
  LOOP
    v_idx := v_idx + 1;
    v_prod_id := (v_item ->> 'producto_id')::uuid;
    v_cantidad := (v_item ->> 'cantidad')::integer;
    v_pu_usd := (v_item ->> 'pu_usd_con_igv')::numeric(12,4);

    IF v_cantidad <= 0 OR v_pu_usd < 0 THEN
      RAISE EXCEPTION '[VALIDACION_FALLIDA] Cantidad y precio deben ser validos.' USING ERRCODE = 'P0001';
    END IF;

    SELECT peso_kg INTO v_peso_u FROM public.productos WHERE id = v_prod_id;
    SELECT costo_promedio_usd, stock_disponible INTO v_costo_u, v_stock_disp
    FROM public.stock_almacen
    WHERE almacen_id = v_pedido.almacen_id AND producto_id = v_prod_id
    FOR UPDATE;

    IF NOT FOUND OR v_stock_disp < v_cantidad THEN
      RAISE EXCEPTION '[STOCK_INSUFICIENTE_ZONA] Stock disponible insuficiente en almacen para uno de los productos editados.' USING ERRCODE = 'P0001';
    END IF;

    SELECT precio_usd_con_igv, precio_minimo_usd_con_igv
    INTO v_precio_lista, v_precio_minimo
    FROM public.precios_producto
    WHERE empresa_id = v_pedido.empresa_id
      AND producto_id = v_prod_id
      AND lista_precio_id = v_pedido.lista_precio_id;

    v_precio_lista := COALESCE(v_precio_lista, v_pu_usd);
    v_precio_minimo := COALESCE(v_precio_minimo, v_pu_usd);
    v_semaforo := CASE
      WHEN v_pu_usd >= v_precio_lista THEN 'VERDE'
      WHEN v_pu_usd >= v_precio_minimo THEN 'AMARILLO'
      ELSE 'REQUIERE_AUTORIZACION'
    END;

    v_pu_pen := ROUND(v_pu_usd * v_tc_tienda, 2);
    v_tot_usd := ROUND(v_pu_usd * v_cantidad, 2);
    v_tot_pen := ROUND(v_pu_pen * v_cantidad, 2);
    v_peso_l := ROUND(COALESCE(v_peso_u, 0) * v_cantidad, 3);
    v_costo_l := ROUND(COALESCE(v_costo_u, 0) * v_cantidad, 2);

    INSERT INTO public.pedido_items (
      pedido_id, numero_linea, producto_id, cantidad,
      precio_lista_usd_con_igv, precio_minimo_usd_con_igv,
      pu_usd_con_igv, pu_pen_con_igv, total_linea_usd, total_linea_pen,
      costo_unitario_usd, semaforo_precio, peso_linea_kg
    ) VALUES (
      p_pedido_id, v_idx, v_prod_id, v_cantidad,
      v_precio_lista, v_precio_minimo,
      v_pu_usd, v_pu_pen, v_tot_usd, v_tot_pen,
      COALESCE(v_costo_u, 0), v_semaforo, v_peso_l
    )
    RETURNING id INTO v_item_id;

    v_suma_zonas := 0;
    FOR v_zona IN SELECT * FROM jsonb_array_elements(COALESCE(v_item -> 'zonas', '[]'::jsonb))
    LOOP
      v_zona_disp := 0;
      SELECT cantidad_disponible INTO v_zona_disp
      FROM public.stock_zona
      WHERE almacen_id = v_pedido.almacen_id
        AND zona_id = (v_zona ->> 'zona_id')::uuid
        AND producto_id = v_prod_id
      FOR UPDATE;

      IF NOT FOUND OR v_zona_disp < (v_zona ->> 'cantidad_asignada')::integer THEN
        RAISE EXCEPTION '[STOCK_INSUFICIENTE_ZONA] Stock insuficiente en la zona seleccionada.' USING ERRCODE = 'P0001';
      END IF;

      UPDATE public.stock_zona
      SET cantidad_reservada = cantidad_reservada + (v_zona ->> 'cantidad_asignada')::integer
      WHERE almacen_id = v_pedido.almacen_id
        AND zona_id = (v_zona ->> 'zona_id')::uuid
        AND producto_id = v_prod_id;

      INSERT INTO public.pedido_item_zonas (pedido_item_id, zona_id, cantidad_asignada)
      VALUES (v_item_id, (v_zona ->> 'zona_id')::uuid, (v_zona ->> 'cantidad_asignada')::integer);

      v_suma_zonas := v_suma_zonas + (v_zona ->> 'cantidad_asignada')::integer;
    END LOOP;

    IF v_suma_zonas <> v_cantidad THEN
      RAISE EXCEPTION '[VALIDACION_FALLIDA] La suma por zonas (%) debe coincidir con la cantidad (%) en la linea %.', v_suma_zonas, v_cantidad, v_idx USING ERRCODE = 'P0001';
    END IF;

    UPDATE public.stock_almacen
    SET stock_reservado = stock_reservado + v_cantidad
    WHERE almacen_id = v_pedido.almacen_id AND producto_id = v_prod_id;

    v_total_usd := v_total_usd + v_tot_usd;
    v_total_pen := v_total_pen + v_tot_pen;
    v_costo_total_usd := v_costo_total_usd + v_costo_l;
    v_peso_total := v_peso_total + v_peso_l;
  END LOOP;

  IF v_es_fob THEN
    v_subtotal_usd := v_total_usd;
    v_igv_usd := 0.00;
    v_subtotal_pen := v_total_pen;
    v_igv_pen := 0.00;
  ELSE
    v_subtotal_usd := ROUND(v_total_usd / 1.18, 2);
    v_igv_usd := v_total_usd - v_subtotal_usd;
    v_subtotal_pen := ROUND(v_total_pen / 1.18, 2);
    v_igv_pen := v_total_pen - v_subtotal_pen;
  END IF;

  v_utilidad_neta_usd := v_subtotal_usd - v_costo_total_usd;
  v_porcentaje_utilidad := COALESCE(ROUND((v_utilidad_neta_usd / NULLIF(v_subtotal_usd, 0)) * 100, 2), 0.00);

  UPDATE public.pedidos
  SET
    condicion_venta = v_condicion,
    dias_vencimiento = COALESCE((p_cabecera ->> 'dias_vencimiento')::smallint, dias_vencimiento),
    modalidad_cobro_credito = COALESCE(p_cabecera ->> 'modalidad_cobro_credito', modalidad_cobro_credito),
    moneda_facturacion = v_moneda,
    es_exportacion_fob = v_es_fob,
    orden_compra_cliente = COALESCE(p_cabecera ->> 'orden_compra_cliente', orden_compra_cliente),
    observaciones_despacho_pago = COALESCE(p_cabecera ->> 'observaciones_despacho_pago', observaciones_despacho_pago),
    requiere_guia = COALESCE((p_cabecera ->> 'requiere_guia')::boolean, requiere_guia),
    punto_entrega_direccion = COALESCE(p_cabecera ->> 'punto_entrega_direccion', punto_entrega_direccion),
    punto_entrega_ubigeo = COALESCE(NULLIF(p_cabecera ->> 'punto_entrega_ubigeo', ''), punto_entrega_ubigeo),
    receptor_nombre = COALESCE(p_cabecera ->> 'receptor_nombre', receptor_nombre),
    receptor_dni = COALESCE(p_cabecera ->> 'receptor_dni', receptor_dni),
    agencia_transporte_id = COALESCE(NULLIF(p_cabecera ->> 'agencia_transporte_id', '')::uuid, agencia_transporte_id),
    fecha_despacho_programada = COALESCE(NULLIF(p_cabecera ->> 'fecha_despacho_programada', '')::date, fecha_despacho_programada),
    nota_ruta = COALESCE(NULLIF(trim(COALESCE(p_cabecera ->> 'nota_ruta', '')), ''), nota_ruta),
    tipo_transporte = v_tipo_transporte,
    peso_total_kg = v_peso_total,
    subtotal_usd = v_subtotal_usd,
    igv_usd = v_igv_usd,
    total_usd = v_total_usd,
    subtotal_pen = v_subtotal_pen,
    igv_pen = v_igv_pen,
    total_pen = v_total_pen,
    costo_total_usd = v_costo_total_usd,
    utilidad_neta_usd = v_utilidad_neta_usd,
    porcentaje_utilidad = v_porcentaje_utilidad
  WHERE id = p_pedido_id;

  INSERT INTO public.auditoria_eventos (
    usuario_id, rol_ejecutor, almacen_contexto_id, modulo, accion,
    entidad_tabla, entidad_id, motivo, estado_anterior, estado_nuevo
  ) VALUES (
    v_uid, v_rol, v_pedido.almacen_id, 'VENTAS_PEDIDOS', 'EDITAR_PEDIDO_APROBADO',
    'pedidos', p_pedido_id,
    'Edicion administrativa de pedido aprobado #' || v_pedido.numero_pedido::text,
    jsonb_build_object('total_usd', v_pedido.total_usd, 'total_pen', v_pedido.total_pen),
    jsonb_build_object('total_usd', v_total_usd, 'total_pen', v_total_pen)
  );

  RETURN jsonb_build_object(
    'pedido_id', p_pedido_id,
    'numero_pedido', v_pedido.numero_pedido,
    'estado', 'APROBADO',
    'total_usd', v_total_usd,
    'total_pen', v_total_pen,
    'idempotente', false
  );
END;
$$;

REVOKE ALL ON FUNCTION public.rpc_editar_pedido_aprobado_admin(uuid, jsonb, jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.rpc_editar_pedido_aprobado_admin(uuid, jsonb, jsonb) TO authenticated;
