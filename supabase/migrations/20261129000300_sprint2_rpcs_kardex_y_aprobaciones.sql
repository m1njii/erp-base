-- ============================================================================
-- Migracion 20261129000300: Sprint 2 - RPCs transaccionales con Kardex de
-- separaciones, Feature Flags y aprobacion multi-usuario configurable
-- ============================================================================

-- 1. rpc_guardar_o_separar_pedido
CREATE OR REPLACE FUNCTION public.rpc_guardar_o_separar_pedido(
  p_pedido_id uuid DEFAULT NULL,
  p_cabecera jsonb DEFAULT '{}'::jsonb,
  p_items jsonb DEFAULT '[]'::jsonb,
  p_accion varchar DEFAULT 'GUARDAR_BORRADOR',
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
  v_pedido_existente public.pedidos%ROWTYPE;
  v_empresa_id uuid;
  v_almacen_id uuid;
  v_cliente_id uuid;
  v_vendedor_id uuid;
  v_lista_precio_id uuid;
  v_origen_canal varchar(20);
  v_tipo public.tipo_pedido;
  v_estado_nuevo public.estado_pedido;
  v_condicion public.condicion_pago;
  v_moneda public.moneda_iso;
  v_es_fob boolean;
  v_hab_borradores boolean := false;
  v_hab_fob boolean := false;
  v_tc_tienda numeric(8,4);
  v_tc_sunat numeric(8,4);
  v_pedido_out_id uuid;
  v_numero_pedido bigint;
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
  v_rec_lock record;
  v_stock_disp integer;
  v_mov_orig_id uuid;
  v_primera_zona_id uuid;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION '[NO_AUTENTICADO] Sesion no autenticada.' USING ERRCODE = 'P0001';
  END IF;

  IF v_rol = 'ALMACENERO' THEN
    RAISE EXCEPTION '[NO_AUTORIZADO] El rol ALMACENERO no genera pedidos comerciales.' USING ERRCODE = 'P0001';
  END IF;

  IF p_accion NOT IN ('GUARDAR_BORRADOR', 'GENERAR_PROFORMA', 'GENERAR_SEPARACION', 'ENVIAR_APROBACION') THEN
    RAISE EXCEPTION '[VALIDACION_FALLIDA] Accion invalida: %', p_accion USING ERRCODE = 'P0001';
  END IF;

  IF jsonb_typeof(p_items) <> 'array' OR jsonb_array_length(p_items) = 0 THEN
    RAISE EXCEPTION '[VALIDACION_FALLIDA] El pedido debe contener al menos un item.' USING ERRCODE = 'P0001';
  END IF;

  -- Idempotencia
  IF p_idempotency_key IS NOT NULL THEN
    SELECT id, numero_pedido, estado, total_usd, total_pen
    INTO v_pedido_existente
    FROM public.pedidos
    WHERE idempotency_key = p_idempotency_key;

    IF FOUND THEN
      RETURN jsonb_build_object(
        'pedido_id', v_pedido_existente.id,
        'numero_pedido', v_pedido_existente.numero_pedido,
        'estado', v_pedido_existente.estado,
        'total_usd', v_pedido_existente.total_usd,
        'total_pen', v_pedido_existente.total_pen,
        'idempotente', true
      );
    END IF;
  END IF;

  v_empresa_id := (p_cabecera ->> 'empresa_id')::uuid;
  v_almacen_id := (p_cabecera ->> 'almacen_id')::uuid;

  IF v_rol = 'CLIENTE' THEN
    v_cliente_id := public.fn_cliente_actual_id();
    v_origen_canal := 'PORTAL_CLIENTE';
    IF p_accion NOT IN ('GENERAR_PROFORMA', 'ENVIAR_APROBACION') THEN
      RAISE EXCEPTION '[NO_AUTORIZADO] El portal cliente solo permite generar proformas o solicitudes de pedido.' USING ERRCODE = 'P0001';
    END IF;
    SELECT c.lista_precio_id, c.vendedor_asignado_id
    INTO v_lista_precio_id, v_vendedor_id
    FROM public.clientes c
    WHERE c.id = v_cliente_id;
  ELSE
    v_cliente_id := (p_cabecera ->> 'cliente_id')::uuid;
    v_origen_canal := 'INTERNO';
    v_vendedor_id := COALESCE((p_cabecera ->> 'vendedor_id')::uuid, v_uid);
    SELECT COALESCE((p_cabecera ->> 'lista_precio_id')::uuid, c.lista_precio_id)
    INTO v_lista_precio_id
    FROM public.clientes c
    WHERE c.id = v_cliente_id;
  END IF;

  IF v_empresa_id IS NULL OR v_almacen_id IS NULL OR v_cliente_id IS NULL OR v_lista_precio_id IS NULL THEN
    RAISE EXCEPTION '[VALIDACION_FALLIDA] Cabecera incompleta (empresa, almacen, cliente o lista de precios).' USING ERRCODE = 'P0001';
  END IF;

  -- Validar Feature Flags operativos por empresa
  SELECT
    COALESCE(habilitar_borradores_ventas, false),
    COALESCE(habilitar_exportacion_fob, false)
  INTO v_hab_borradores, v_hab_fob
  FROM public.configuracion_operativa_empresa
  WHERE empresa_id = v_empresa_id;

  v_hab_borradores := COALESCE(v_hab_borradores, false);
  v_hab_fob := COALESCE(v_hab_fob, false);
  v_es_fob := COALESCE((p_cabecera ->> 'es_exportacion_fob')::boolean, false);

  IF p_accion = 'GUARDAR_BORRADOR' AND NOT v_hab_borradores THEN
    RAISE EXCEPTION '[NO_AUTORIZADO] La creacion de borradores en ventas esta desactivada en Configuracion.' USING ERRCODE = 'P0001';
  END IF;

  IF v_es_fob AND NOT v_hab_fob THEN
    RAISE EXCEPTION '[NO_AUTORIZADO] La exportacion FOB esta desactivada en Configuracion.' USING ERRCODE = 'P0001';
  END IF;

  -- Obtener T.C. vigente
  SELECT tc_tienda_venta, tc_sunat_venta
  INTO v_tc_tienda, v_tc_sunat
  FROM public.tipos_cambio_diario
  WHERE empresa_id = v_empresa_id
    AND (almacen_id = v_almacen_id OR almacen_id IS NULL)
    AND vigente = true
  ORDER BY fecha DESC, (almacen_id IS NULL) ASC, creado_en DESC
  LIMIT 1;

  IF v_tc_tienda IS NULL THEN
    RAISE EXCEPTION '[CAJA_O_TC_NO_APERTURADO] No existe Tipo de Cambio vigente para la empresa/tienda.' USING ERRCODE = 'P0001';
  END IF;

  v_condicion := COALESCE((p_cabecera ->> 'condicion_venta')::public.condicion_pago, 'CONTADO');
  v_moneda := COALESCE((p_cabecera ->> 'moneda_facturacion')::public.moneda_iso, 'USD');

  v_tipo := CASE p_accion
    WHEN 'GENERAR_PROFORMA' THEN 'PROFORMA'::public.tipo_pedido
    WHEN 'GENERAR_SEPARACION' THEN 'SEPARACION'::public.tipo_pedido
    ELSE 'PEDIDO'::public.tipo_pedido
  END;

  v_estado_nuevo := CASE p_accion
    WHEN 'GUARDAR_BORRADOR' THEN 'BORRADOR'::public.estado_pedido
    WHEN 'GENERAR_PROFORMA' THEN 'PROFORMA'::public.estado_pedido
    WHEN 'GENERAR_SEPARACION' THEN 'SEPARADO'::public.estado_pedido
    WHEN 'ENVIAR_APROBACION' THEN 'PENDIENTE_APROBACION'::public.estado_pedido
  END;

  -- Si edita pedido existente: bloquear, revertir reserva previa + Kardex si era SEPARADO, y limpiar aprobaciones parciales
  IF p_pedido_id IS NOT NULL THEN
    SELECT * INTO v_pedido_existente
    FROM public.pedidos
    WHERE id = p_pedido_id
    FOR UPDATE;

    IF NOT FOUND THEN
      RAISE EXCEPTION '[VALIDACION_FALLIDA] Pedido no encontrado.' USING ERRCODE = 'P0001';
    END IF;

    IF v_rol = 'CLIENTE' AND v_pedido_existente.cliente_id <> v_cliente_id THEN
      RAISE EXCEPTION '[NO_AUTORIZADO] No puede modificar pedidos de otro cliente.' USING ERRCODE = 'P0001';
    END IF;

    IF v_pedido_existente.estado NOT IN ('BORRADOR', 'PROFORMA', 'SEPARADO', 'PENDIENTE_APROBACION') THEN
      RAISE EXCEPTION '[CONFLICTO_CONCURRENCIA] El pedido en estado % ya no puede modificarse.', v_pedido_existente.estado USING ERRCODE = 'P0001';
    END IF;

    IF v_pedido_existente.estado = 'SEPARADO' THEN
      FOR v_rec_lock IN
        SELECT
          pi.producto_id,
          SUM(pi.cantidad)::integer AS qty_prod,
          MAX(pi.costo_unitario_usd) AS costo_u,
          (SELECT piz.zona_id FROM public.pedido_item_zonas piz WHERE piz.pedido_item_id = (ARRAY_AGG(pi.id ORDER BY pi.numero_linea ASC))[1] LIMIT 1) AS zona_id
        FROM public.pedido_items pi
        WHERE pi.pedido_id = p_pedido_id
        GROUP BY pi.producto_id
        ORDER BY pi.producto_id ASC
      LOOP
        UPDATE public.stock_almacen
        SET stock_reservado = GREATEST(0, stock_reservado - v_rec_lock.qty_prod)
        WHERE almacen_id = v_pedido_existente.almacen_id
          AND producto_id = v_rec_lock.producto_id
        RETURNING stock_disponible INTO v_stock_disp;

        SELECT id INTO v_mov_orig_id
        FROM public.movimientos_kardex
        WHERE referencia_operacion_id = p_pedido_id
          AND producto_id = v_rec_lock.producto_id
          AND tipo_movimiento = 'SALIDA_SEPARACION'
        ORDER BY correlativo_kardex DESC
        LIMIT 1;

        IF v_mov_orig_id IS NOT NULL THEN
          INSERT INTO public.movimientos_kardex (
            empresa_id, almacen_id, zona_id, producto_id, tipo_movimiento,
            documento_tipo, documento_numero, referencia_operacion_id, detalle_operacion,
            cantidad_entrada, cantidad_salida, saldo_cantidad,
            costo_unitario_usd, tc_sunat_aplicado, movimiento_origen_id, creado_por
          ) VALUES (
            v_pedido_existente.empresa_id, v_pedido_existente.almacen_id, v_rec_lock.zona_id,
            v_rec_lock.producto_id, 'INGRESO_LIBERACION_SEPARACION',
            'LIBERACION_SEPARACION', v_pedido_existente.numero_pedido::text, p_pedido_id,
            'Ajuste por edicion de separacion Pedido #' || v_pedido_existente.numero_pedido::text,
            v_rec_lock.qty_prod, 0, COALESCE(v_stock_disp, 0),
            COALESCE(v_rec_lock.costo_u, 0), v_tc_sunat, v_mov_orig_id, v_uid
          );
        END IF;
      END LOOP;

      FOR v_rec_lock IN
        SELECT piz.zona_id, pi.producto_id, SUM(piz.cantidad_asignada)::integer AS qty_zona
        FROM public.pedido_item_zonas piz
        JOIN public.pedido_items pi ON pi.id = piz.pedido_item_id
        WHERE pi.pedido_id = p_pedido_id
        GROUP BY piz.zona_id, pi.producto_id
        ORDER BY pi.producto_id ASC, piz.zona_id ASC
      LOOP
        UPDATE public.stock_zona
        SET cantidad_reservada = GREATEST(0, cantidad_reservada - v_rec_lock.qty_zona)
        WHERE almacen_id = v_pedido_existente.almacen_id
          AND zona_id = v_rec_lock.zona_id
          AND producto_id = v_rec_lock.producto_id;
      END LOOP;
    END IF;

    DELETE FROM public.pedido_aprobaciones WHERE pedido_id = p_pedido_id;
    DELETE FROM public.pedido_items WHERE pedido_id = p_pedido_id;
    v_pedido_out_id := p_pedido_id;
    v_numero_pedido := v_pedido_existente.numero_pedido;
  ELSE
    INSERT INTO public.pedidos (
      empresa_id, almacen_id, cliente_id, vendedor_id, creado_por,
      origen_canal, tipo, estado, condicion_venta, dias_vencimiento,
      modalidad_cobro_credito, lista_precio_id, moneda_facturacion,
      es_exportacion_fob, tc_tienda_aplicado, tc_sunat_aplicado,
      orden_compra_cliente, observaciones_despacho_pago, requiere_guia,
      punto_entrega_direccion, punto_entrega_ubigeo, receptor_nombre,
      receptor_dni, agencia_transporte_id, fecha_despacho_programada,
      expira_separacion_en, idempotency_key
    ) VALUES (
      v_empresa_id, v_almacen_id, v_cliente_id, v_vendedor_id, v_uid,
      v_origen_canal, v_tipo, v_estado_nuevo, v_condicion,
      COALESCE((p_cabecera ->> 'dias_vencimiento')::smallint, 0),
      p_cabecera ->> 'modalidad_cobro_credito',
      v_lista_precio_id, v_moneda, v_es_fob, v_tc_tienda, v_tc_sunat,
      p_cabecera ->> 'orden_compra_cliente',
      p_cabecera ->> 'observaciones_despacho_pago',
      COALESCE((p_cabecera ->> 'requiere_guia')::boolean, true),
      p_cabecera ->> 'punto_entrega_direccion',
      NULLIF(p_cabecera ->> 'punto_entrega_ubigeo', ''),
      p_cabecera ->> 'receptor_nombre',
      p_cabecera ->> 'receptor_dni',
      NULLIF(p_cabecera ->> 'agencia_transporte_id', '')::uuid,
      NULLIF(p_cabecera ->> 'fecha_despacho_programada', '')::date,
      CASE WHEN p_accion = 'GENERAR_SEPARACION' THEN now() + interval '48 hours' ELSE NULL END,
      p_idempotency_key
    )
    RETURNING id, numero_pedido INTO v_pedido_out_id, v_numero_pedido;
  END IF;

  -- Si es SEPARACION, bloquear y validar disponibilidad en orden canonico
  IF p_accion = 'GENERAR_SEPARACION' THEN
    FOR v_rec_lock IN
      WITH lineas AS (
        SELECT
          (elem ->> 'producto_id')::uuid AS producto_id,
          (elem ->> 'cantidad')::integer AS cantidad
        FROM jsonb_array_elements(p_items) AS elem
      ),
      agregado_prod AS (
        SELECT producto_id, SUM(cantidad)::integer AS qty_total
        FROM lineas
        GROUP BY producto_id
        ORDER BY producto_id ASC
      )
      SELECT ap.producto_id, ap.qty_total, sa.id AS stock_almacen_id, sa.stock_disponible
      FROM agregado_prod ap
      LEFT JOIN public.stock_almacen sa
        ON sa.almacen_id = v_almacen_id AND sa.producto_id = ap.producto_id
      ORDER BY ap.producto_id ASC
    LOOP
      IF v_rec_lock.stock_almacen_id IS NULL THEN
        RAISE EXCEPTION '[STOCK_INSUFICIENTE_ZONA] Producto % sin stock en tienda.', v_rec_lock.producto_id USING ERRCODE = 'P0001';
      END IF;

      SELECT stock_disponible INTO v_stock_disp
      FROM public.stock_almacen
      WHERE id = v_rec_lock.stock_almacen_id
      FOR UPDATE;

      IF v_stock_disp < v_rec_lock.qty_total THEN
        RAISE EXCEPTION '[STOCK_INSUFICIENTE_ZONA] Stock disponible insuficiente (%) para separar % unidades.', v_stock_disp, v_rec_lock.qty_total USING ERRCODE = 'P0001';
      END IF;

      UPDATE public.stock_almacen
      SET stock_reservado = stock_reservado + v_rec_lock.qty_total
      WHERE id = v_rec_lock.stock_almacen_id;
    END LOOP;

    FOR v_rec_lock IN
      WITH zonas_req AS (
        SELECT
          (elem ->> 'producto_id')::uuid AS producto_id,
          (z ->> 'zona_id')::uuid AS zona_id,
          SUM((z ->> 'cantidad_asignada')::integer)::integer AS qty_zona
        FROM jsonb_array_elements(p_items) AS elem,
             jsonb_array_elements(COALESCE(elem -> 'zonas', '[]'::jsonb)) AS z
        GROUP BY (elem ->> 'producto_id')::uuid, (z ->> 'zona_id')::uuid
      )
      SELECT zr.producto_id, zr.zona_id, zr.qty_zona, sz.id AS stock_zona_id
      FROM zonas_req zr
      LEFT JOIN public.stock_zona sz
        ON sz.almacen_id = v_almacen_id AND sz.producto_id = zr.producto_id AND sz.zona_id = zr.zona_id
      ORDER BY zr.producto_id ASC, zr.zona_id ASC
    LOOP
      IF v_rec_lock.stock_zona_id IS NULL THEN
        RAISE EXCEPTION '[STOCK_INSUFICIENTE_ZONA] La zona seleccionada no tiene inventario registrado.' USING ERRCODE = 'P0001';
      END IF;

      SELECT cantidad_disponible INTO v_stock_disp
      FROM public.stock_zona
      WHERE id = v_rec_lock.stock_zona_id
      FOR UPDATE;

      IF v_stock_disp < v_rec_lock.qty_zona THEN
        RAISE EXCEPTION '[STOCK_INSUFICIENTE_ZONA] Stock insuficiente en zona (% disponible vs % requerido).', v_stock_disp, v_rec_lock.qty_zona USING ERRCODE = 'P0001';
      END IF;

      UPDATE public.stock_zona
      SET cantidad_reservada = cantidad_reservada + v_rec_lock.qty_zona
      WHERE id = v_rec_lock.stock_zona_id;
    END LOOP;
  END IF;

  -- Insertar items y zonas calculando totales exactos
  FOR v_item IN SELECT * FROM jsonb_array_elements(p_items)
  LOOP
    v_idx := v_idx + 1;
    v_prod_id := (v_item ->> 'producto_id')::uuid;
    v_cantidad := (v_item ->> 'cantidad')::integer;

    IF v_cantidad <= 0 THEN
      RAISE EXCEPTION '[VALIDACION_FALLIDA] La cantidad debe ser mayor a cero.' USING ERRCODE = 'P0001';
    END IF;

    SELECT peso_kg INTO v_peso_u FROM public.productos WHERE id = v_prod_id AND activo = true;
    IF NOT FOUND THEN
      RAISE EXCEPTION '[VALIDACION_FALLIDA] Producto invalido o inactivo.' USING ERRCODE = 'P0001';
    END IF;

    SELECT COALESCE(costo_promedio_usd, 0), COALESCE(stock_disponible, 0)
    INTO v_costo_u, v_stock_disp
    FROM public.stock_almacen
    WHERE almacen_id = v_almacen_id AND producto_id = v_prod_id;
    v_costo_u := COALESCE(v_costo_u, 0);
    v_stock_disp := COALESCE(v_stock_disp, 0);

    SELECT precio_usd_con_igv, precio_minimo_usd_con_igv
    INTO v_precio_lista, v_precio_minimo
    FROM public.precios_producto
    WHERE empresa_id = v_empresa_id
      AND producto_id = v_prod_id
      AND lista_precio_id = v_lista_precio_id;

    v_precio_lista := COALESCE(v_precio_lista, 0);
    v_precio_minimo := COALESCE(v_precio_minimo, v_precio_lista);

    IF v_rol = 'CLIENTE' THEN
      v_pu_usd := v_precio_lista;
    ELSE
      v_pu_usd := COALESCE((v_item ->> 'pu_usd_con_igv')::numeric(12,4), v_precio_lista);
    END IF;

    v_pu_pen := ROUND(v_pu_usd * v_tc_tienda, 2);
    v_tot_usd := ROUND(v_cantidad * v_pu_usd, 2);
    v_tot_pen := ROUND(v_cantidad * v_pu_pen, 2);
    v_peso_l := ROUND(v_cantidad * v_peso_u, 3);
    v_costo_l := ROUND(v_cantidad * v_costo_u, 2);

    IF v_pu_usd >= v_precio_lista THEN
      v_semaforo := 'OPTIMO';
    ELSIF v_pu_usd >= v_precio_minimo THEN
      v_semaforo := 'MINIMO';
    ELSE
      v_semaforo := 'REQUIERE_AUTORIZACION';
    END IF;

    INSERT INTO public.pedido_items (
      pedido_id, numero_linea, producto_id, cantidad,
      pu_usd_con_igv, total_linea_usd, pu_pen_con_igv, total_linea_pen,
      peso_unitario_kg, peso_linea_kg, costo_unitario_usd, costo_linea_usd,
      semaforo_precio
    ) VALUES (
      v_pedido_out_id, v_idx, v_prod_id, v_cantidad,
      v_pu_usd, v_tot_usd, v_pu_pen, v_tot_pen,
      v_peso_u, v_peso_l, v_costo_u, v_costo_l,
      v_semaforo
    )
    RETURNING id INTO v_item_id;

    v_suma_zonas := 0;
    v_primera_zona_id := NULL;
    IF v_item ? 'zonas' AND jsonb_typeof(v_item -> 'zonas') = 'array' THEN
      FOR v_zona IN SELECT * FROM jsonb_array_elements(v_item -> 'zonas')
      LOOP
        IF COALESCE((v_zona ->> 'cantidad_asignada')::integer, 0) > 0 THEN
          IF v_primera_zona_id IS NULL THEN
            v_primera_zona_id := (v_zona ->> 'zona_id')::uuid;
          END IF;
          INSERT INTO public.pedido_item_zonas (pedido_item_id, zona_id, cantidad_asignada)
          VALUES (v_item_id, (v_zona ->> 'zona_id')::uuid, (v_zona ->> 'cantidad_asignada')::integer);
          v_suma_zonas := v_suma_zonas + (v_zona ->> 'cantidad_asignada')::integer;
        END IF;
      END LOOP;
    END IF;

    IF p_accion = 'GENERAR_SEPARACION' AND v_suma_zonas <> v_cantidad THEN
      RAISE EXCEPTION '[VALIDACION_FALLIDA] Para separar stock debe asignar zonas que sumen exactamente % unidades (asignado: %).', v_cantidad, v_suma_zonas USING ERRCODE = 'P0001';
    END IF;

    IF p_accion = 'GENERAR_SEPARACION' THEN
      INSERT INTO public.movimientos_kardex (
        empresa_id, almacen_id, zona_id, producto_id, tipo_movimiento,
        documento_tipo, documento_numero, referencia_operacion_id, detalle_operacion,
        cantidad_entrada, cantidad_salida, saldo_cantidad,
        costo_unitario_usd, precio_venta_usd, tc_sunat_aplicado, creado_por
      ) VALUES (
        v_empresa_id, v_almacen_id, v_primera_zona_id, v_prod_id, 'SALIDA_SEPARACION',
        'SEPARACION', v_numero_pedido::text, v_pedido_out_id,
        'Separacion de mercaderia Pedido #' || v_numero_pedido::text,
        0, v_cantidad, v_stock_disp,
        v_costo_u, v_pu_usd, v_tc_sunat, v_uid
      );
    END IF;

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
    almacen_id = v_almacen_id,
    cliente_id = v_cliente_id,
    vendedor_id = v_vendedor_id,
    tipo = v_tipo,
    estado = v_estado_nuevo,
    condicion_venta = v_condicion,
    dias_vencimiento = COALESCE((p_cabecera ->> 'dias_vencimiento')::smallint, dias_vencimiento),
    modalidad_cobro_credito = COALESCE(p_cabecera ->> 'modalidad_cobro_credito', modalidad_cobro_credito),
    lista_precio_id = v_lista_precio_id,
    moneda_facturacion = v_moneda,
    es_exportacion_fob = v_es_fob,
    tc_tienda_aplicado = v_tc_tienda,
    tc_sunat_aplicado = v_tc_sunat,
    orden_compra_cliente = COALESCE(p_cabecera ->> 'orden_compra_cliente', orden_compra_cliente),
    observaciones_despacho_pago = COALESCE(p_cabecera ->> 'observaciones_despacho_pago', observaciones_despacho_pago),
    requiere_guia = COALESCE((p_cabecera ->> 'requiere_guia')::boolean, requiere_guia),
    punto_entrega_direccion = COALESCE(p_cabecera ->> 'punto_entrega_direccion', punto_entrega_direccion),
    punto_entrega_ubigeo = COALESCE(NULLIF(p_cabecera ->> 'punto_entrega_ubigeo', ''), punto_entrega_ubigeo),
    receptor_nombre = COALESCE(p_cabecera ->> 'receptor_nombre', receptor_nombre),
    receptor_dni = COALESCE(p_cabecera ->> 'receptor_dni', receptor_dni),
    agencia_transporte_id = COALESCE(NULLIF(p_cabecera ->> 'agencia_transporte_id', '')::uuid, agencia_transporte_id),
    fecha_despacho_programada = COALESCE(NULLIF(p_cabecera ->> 'fecha_despacho_programada', '')::date, fecha_despacho_programada),
    expira_separacion_en = CASE WHEN p_accion = 'GENERAR_SEPARACION' THEN now() + interval '48 hours' ELSE NULL END,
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
  WHERE id = v_pedido_out_id
  RETURNING numero_pedido INTO v_numero_pedido;

  RETURN jsonb_build_object(
    'pedido_id', v_pedido_out_id,
    'numero_pedido', v_numero_pedido,
    'estado', v_estado_nuevo,
    'total_usd', v_total_usd,
    'total_pen', v_total_pen,
    'idempotente', false
  );
END;
$$;

-- 2. rpc_aprobar_pedido (soporte multi-aprobacion y aprobacion directa inmediata)
CREATE OR REPLACE FUNCTION public.rpc_aprobar_pedido(
  p_pedido_id uuid,
  p_autorizar_excepcion boolean DEFAULT false,
  p_motivo_autorizacion varchar DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_rol public.rol_sistema := public.fn_rol_actual();
  v_usuario_nombre varchar(150);
  v_pedido public.pedidos%ROWTYPE;
  v_cliente public.clientes%ROWTYPE;
  v_req_aut_precio boolean := false;
  v_aprob_req integer := 1;
  v_usuarios_directos uuid[] := '{}'::uuid[];
  v_es_directa boolean := false;
  v_conteo_aprobaciones integer := 0;
  v_estado_final public.estado_pedido;
  v_rec_prod record;
  v_rec_item record;
  v_rec_zona record;
  v_stock_disp integer;
  v_restante integer;
  v_tomar integer;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION '[NO_AUTENTICADO] Sesion no autenticada.' USING ERRCODE = 'P0001';
  END IF;

  IF v_rol NOT IN ('ADMIN', 'CAJA_CREDITOS', 'VENDEDOR') THEN
    RAISE EXCEPTION '[NO_AUTORIZADO] Rol sin permisos para aprobar pedidos.' USING ERRCODE = 'P0001';
  END IF;

  SELECT nombres_completos INTO v_usuario_nombre
  FROM public.perfiles_usuario
  WHERE id = v_uid;
  v_usuario_nombre := COALESCE(v_usuario_nombre, 'Usuario ERP');

  SELECT * INTO v_pedido FROM public.pedidos WHERE id = p_pedido_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION '[VALIDACION_FALLIDA] Pedido no encontrado.' USING ERRCODE = 'P0001';
  END IF;

  IF v_pedido.estado NOT IN ('BORRADOR', 'SEPARADO', 'PENDIENTE_APROBACION') THEN
    RAISE EXCEPTION '[CONFLICTO_CONCURRENCIA] El pedido en estado % no puede aprobarse.', v_pedido.estado USING ERRCODE = 'P0001';
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.pedido_aprobaciones
    WHERE pedido_id = p_pedido_id AND usuario_id = v_uid
  ) THEN
    RAISE EXCEPTION '[CONFLICTO_CONCURRENCIA] Usted ya registro su aprobacion para este pedido. Se requiere aprobacion de otro usuario.' USING ERRCODE = 'P0001';
  END IF;

  SELECT * INTO v_cliente FROM public.clientes WHERE id = v_pedido.cliente_id FOR UPDATE;

  SELECT EXISTS (
    SELECT 1 FROM public.pedido_items
    WHERE pedido_id = p_pedido_id AND semaforo_precio = 'REQUIERE_AUTORIZACION'
  ) INTO v_req_aut_precio;

  IF v_req_aut_precio AND v_rol NOT IN ('ADMIN', 'CAJA_CREDITOS') THEN
    RAISE EXCEPTION '[NO_AUTORIZADO] Pedido contiene precios debajo del minimo y requiere aprobacion de ADMIN o CAJA_CREDITOS.' USING ERRCODE = 'P0001';
  END IF;

  IF v_pedido.condicion_venta = 'CREDITO' THEN
    IF v_cliente.es_moroso OR v_cliente.bloqueado_venta
       OR (v_cliente.deuda_actual_usd + v_pedido.total_usd) > v_cliente.linea_credito_usd THEN
      IF NOT (v_rol IN ('ADMIN', 'CAJA_CREDITOS') AND p_autorizar_excepcion = true) THEN
        RAISE EXCEPTION '[CLIENTE_MOROSO_REQUIERE_AUTORIZACION] Cliente moroso o linea de credito excedida. Requiere autorizacion de CAJA_CREDITOS o ADMIN.' USING ERRCODE = 'P0001';
      END IF;
    END IF;
  END IF;

  SELECT
    COALESCE(aprobaciones_requeridas_pedido, 1),
    COALESCE(usuarios_aprobacion_directa, '{}'::uuid[])
  INTO v_aprob_req, v_usuarios_directos
  FROM public.configuracion_operativa_empresa
  WHERE empresa_id = v_pedido.empresa_id;

  v_aprob_req := GREATEST(1, COALESCE(v_aprob_req, 1));
  v_usuarios_directos := COALESCE(v_usuarios_directos, '{}'::uuid[]);
  v_es_directa := (v_uid = ANY(v_usuarios_directos));

  INSERT INTO public.pedido_aprobaciones (
    pedido_id, usuario_id, usuario_nombre, rol_aprobador,
    es_aprobacion_directa, autorizo_excepcion, motivo
  ) VALUES (
    p_pedido_id, v_uid, v_usuario_nombre, v_rol,
    v_es_directa, p_autorizar_excepcion, NULLIF(trim(p_motivo_autorizacion), '')
  );

  SELECT COUNT(*)::integer INTO v_conteo_aprobaciones
  FROM public.pedido_aprobaciones
  WHERE pedido_id = p_pedido_id;

  IF v_es_directa OR v_conteo_aprobaciones >= v_aprob_req THEN
    v_estado_final := 'APROBADO';

    IF v_pedido.estado <> 'SEPARADO' THEN
      FOR v_rec_prod IN
        SELECT pi.producto_id, SUM(pi.cantidad)::integer AS qty_total
        FROM public.pedido_items pi
        WHERE pi.pedido_id = p_pedido_id
        GROUP BY pi.producto_id
        ORDER BY pi.producto_id ASC
      LOOP
        SELECT stock_disponible INTO v_stock_disp
        FROM public.stock_almacen
        WHERE almacen_id = v_pedido.almacen_id AND producto_id = v_rec_prod.producto_id
        FOR UPDATE;

        IF NOT FOUND OR v_stock_disp < v_rec_prod.qty_total THEN
          RAISE EXCEPTION '[STOCK_INSUFICIENTE_ZONA] Stock insuficiente en almacen para producto %.', v_rec_prod.producto_id USING ERRCODE = 'P0001';
        END IF;

        UPDATE public.stock_almacen
        SET stock_reservado = stock_reservado + v_rec_prod.qty_total
        WHERE almacen_id = v_pedido.almacen_id AND producto_id = v_rec_prod.producto_id;
      END LOOP;

      FOR v_rec_item IN
        SELECT pi.id AS pedido_item_id, pi.producto_id, pi.cantidad,
               COALESCE((SELECT SUM(piz.cantidad_asignada) FROM public.pedido_item_zonas piz WHERE piz.pedido_item_id = pi.id), 0)::integer AS ya_asignado
        FROM public.pedido_items pi
        WHERE pi.pedido_id = p_pedido_id
        ORDER BY pi.producto_id ASC, pi.numero_linea ASC
      LOOP
        IF v_rec_item.ya_asignado = 0 THEN
          v_restante := v_rec_item.cantidad;
          FOR v_rec_zona IN
            SELECT sz.id, sz.zona_id, sz.cantidad_disponible
            FROM public.stock_zona sz
            JOIN public.zonas_almacen za ON za.id = sz.zona_id
            WHERE sz.almacen_id = v_pedido.almacen_id
              AND sz.producto_id = v_rec_item.producto_id
              AND sz.cantidad_disponible > 0
            ORDER BY za.es_zona_defecto DESC, sz.cantidad_disponible DESC, sz.zona_id ASC
            FOR UPDATE OF sz
          LOOP
            EXIT WHEN v_restante <= 0;
            v_tomar := LEAST(v_restante, v_rec_zona.cantidad_disponible);
            INSERT INTO public.pedido_item_zonas (pedido_item_id, zona_id, cantidad_asignada)
            VALUES (v_rec_item.pedido_item_id, v_rec_zona.zona_id, v_tomar);
            v_restante := v_restante - v_tomar;
          END LOOP;

          IF v_restante > 0 THEN
            RAISE EXCEPTION '[STOCK_INSUFICIENTE_ZONA] No hay suficiente stock disponible en zonas para el producto %.', v_rec_item.producto_id USING ERRCODE = 'P0001';
          END IF;
        ELSIF v_rec_item.ya_asignado <> v_rec_item.cantidad THEN
          RAISE EXCEPTION '[VALIDACION_FALLIDA] Las zonas asignadas en la linea no coinciden con la cantidad solicitada.' USING ERRCODE = 'P0001';
        END IF;
      END LOOP;

      FOR v_rec_zona IN
        SELECT piz.zona_id, pi.producto_id, SUM(piz.cantidad_asignada)::integer AS qty_zona
        FROM public.pedido_item_zonas piz
        JOIN public.pedido_items pi ON pi.id = piz.pedido_item_id
        WHERE pi.pedido_id = p_pedido_id
        GROUP BY piz.zona_id, pi.producto_id
        ORDER BY pi.producto_id ASC, piz.zona_id ASC
      LOOP
        SELECT cantidad_disponible INTO v_stock_disp
        FROM public.stock_zona
        WHERE almacen_id = v_pedido.almacen_id
          AND zona_id = v_rec_zona.zona_id
          AND producto_id = v_rec_zona.producto_id
        FOR UPDATE;

        IF NOT FOUND OR v_stock_disp < v_rec_zona.qty_zona THEN
          RAISE EXCEPTION '[STOCK_INSUFICIENTE_ZONA] Stock insuficiente en zona asignada.' USING ERRCODE = 'P0001';
        END IF;

        UPDATE public.stock_zona
        SET cantidad_reservada = cantidad_reservada + v_rec_zona.qty_zona
        WHERE almacen_id = v_pedido.almacen_id
          AND zona_id = v_rec_zona.zona_id
          AND producto_id = v_rec_zona.producto_id;
      END LOOP;
    END IF;

    UPDATE public.pedidos
    SET
      estado = 'APROBADO',
      autorizado_pedido_por = v_uid,
      autorizado_condicion_por = CASE WHEN p_autorizar_excepcion THEN v_uid ELSE autorizado_condicion_por END,
      motivo_autorizacion_o_rechazo = COALESCE(NULLIF(trim(p_motivo_autorizacion), ''), motivo_autorizacion_o_rechazo),
      expira_separacion_en = COALESCE(expira_separacion_en, now() + interval '48 hours')
    WHERE id = p_pedido_id;

    INSERT INTO public.auditoria_eventos (
      usuario_id, rol_ejecutor, almacen_contexto_id, modulo, accion,
      entidad_tabla, entidad_id, motivo, estado_anterior, estado_nuevo
    ) VALUES (
      v_uid, v_rol, v_pedido.almacen_id, 'VENTAS',
      CASE WHEN p_autorizar_excepcion THEN 'AUTORIZAR_MOROSO' ELSE 'APROBAR_PEDIDO' END,
      'pedidos', p_pedido_id, p_motivo_autorizacion,
      jsonb_build_object('estado', v_pedido.estado),
      jsonb_build_object(
        'estado', 'APROBADO',
        'excepcion_credito', p_autorizar_excepcion,
        'aprobacion_directa', v_es_directa,
        'aprobaciones_actuales', v_conteo_aprobaciones,
        'aprobaciones_requeridas', v_aprob_req
      )
    );
  ELSE
    v_estado_final := CASE
      WHEN v_pedido.estado = 'SEPARADO' THEN 'SEPARADO'::public.estado_pedido
      ELSE 'PENDIENTE_APROBACION'::public.estado_pedido
    END;

    UPDATE public.pedidos
    SET
      estado = v_estado_final,
      autorizado_condicion_por = CASE WHEN p_autorizar_excepcion THEN v_uid ELSE autorizado_condicion_por END,
      motivo_autorizacion_o_rechazo = COALESCE(NULLIF(trim(p_motivo_autorizacion), ''), motivo_autorizacion_o_rechazo)
    WHERE id = p_pedido_id;

    INSERT INTO public.auditoria_eventos (
      usuario_id, rol_ejecutor, almacen_contexto_id, modulo, accion,
      entidad_tabla, entidad_id, motivo, estado_anterior, estado_nuevo
    ) VALUES (
      v_uid, v_rol, v_pedido.almacen_id, 'VENTAS', 'APROBACION_PARCIAL_PEDIDO',
      'pedidos', p_pedido_id, p_motivo_autorizacion,
      jsonb_build_object('estado', v_pedido.estado),
      jsonb_build_object(
        'estado', v_estado_final,
        'aprobaciones_actuales', v_conteo_aprobaciones,
        'aprobaciones_requeridas', v_aprob_req
      )
    );
  END IF;

  RETURN jsonb_build_object(
    'pedido_id', p_pedido_id,
    'numero_pedido', v_pedido.numero_pedido,
    'estado', v_estado_final,
    'aprobaciones_actuales', v_conteo_aprobaciones,
    'aprobaciones_requeridas', v_aprob_req,
    'confirmacion_inmediata', v_es_directa
  );
END;
$$;

-- 3. rpc_facturar_pedido (cierre contable de separacion en Kardex antes de SALIDA_VENTA)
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

  IF v_pedido.estado <> 'APROBADO' THEN
    RAISE EXCEPTION '[CONFLICTO_CONCURRENCIA] El pedido debe estar APROBADO para facturar (actual: %).', v_pedido.estado USING ERRCODE = 'P0001';
  END IF;

  SELECT EXISTS (
    SELECT 1 FROM public.aperturas_caja
    WHERE almacen_id = v_pedido.almacen_id
      AND fecha = CURRENT_DATE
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

    -- Si existio separacion en Kardex no compensada, emitir cierre contable antes de la salida definitiva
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
    CURRENT_DATE + (v_pedido.dias_vencimiento || ' days')::interval,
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
      COALESCE((p_datos_transporte ->> 'fecha_inicio_traslado')::date, CURRENT_DATE),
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

-- 4. rpc_liberar_pedido (asiento compensatorio en Kardex si existio separacion)
CREATE OR REPLACE FUNCTION public.rpc_liberar_pedido(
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
  v_rec_prod record;
  v_rec_zona record;
  v_unidades_liberadas integer := 0;
  v_stock_disp integer;
  v_mov_sep_id uuid;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION '[NO_AUTENTICADO] Sesion no autenticada.' USING ERRCODE = 'P0001';
  END IF;

  IF v_rol NOT IN ('ADMIN', 'ALMACENERO', 'CAJA_CREDITOS') THEN
    RAISE EXCEPTION '[NO_AUTORIZADO] Rol sin permisos para liberar pedidos.' USING ERRCODE = 'P0001';
  END IF;

  IF length(trim(COALESCE(p_motivo, ''))) < 5 THEN
    RAISE EXCEPTION '[VALIDACION_FALLIDA] Debe indicar un motivo valido para liberar el pedido.' USING ERRCODE = 'P0001';
  END IF;

  SELECT * INTO v_pedido FROM public.pedidos WHERE id = p_pedido_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION '[VALIDACION_FALLIDA] Pedido no encontrado.' USING ERRCODE = 'P0001';
  END IF;

  IF v_pedido.estado NOT IN ('SEPARADO', 'APROBADO') THEN
    RAISE EXCEPTION '[CONFLICTO_CONCURRENCIA] Solo pedidos SEPARADO o APROBADO pueden liberarse (estado actual: %).', v_pedido.estado USING ERRCODE = 'P0001';
  END IF;

  FOR v_rec_prod IN
    SELECT
      pi.producto_id,
      SUM(pi.cantidad)::integer AS qty_prod,
      MAX(pi.costo_unitario_usd) AS costo_u,
      (SELECT piz.zona_id FROM public.pedido_item_zonas piz WHERE piz.pedido_item_id = (ARRAY_AGG(pi.id ORDER BY pi.numero_linea ASC))[1] LIMIT 1) AS zona_id
    FROM public.pedido_items pi
    WHERE pi.pedido_id = p_pedido_id
    GROUP BY pi.producto_id
    ORDER BY pi.producto_id ASC
  LOOP
    UPDATE public.stock_almacen
    SET stock_reservado = GREATEST(0, stock_reservado - v_rec_prod.qty_prod)
    WHERE almacen_id = v_pedido.almacen_id AND producto_id = v_rec_prod.producto_id
    RETURNING stock_disponible INTO v_stock_disp;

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
      ) VALUES (
        v_pedido.empresa_id, v_pedido.almacen_id, v_rec_prod.zona_id,
        v_rec_prod.producto_id, 'INGRESO_LIBERACION_SEPARACION',
        'LIBERACION_SEPARACION', v_pedido.numero_pedido::text, p_pedido_id,
        'Liberacion de separacion Pedido #' || v_pedido.numero_pedido::text || ': ' || p_motivo,
        v_rec_prod.qty_prod, 0, COALESCE(v_stock_disp, 0),
        COALESCE(v_rec_prod.costo_u, 0), v_pedido.tc_sunat_aplicado, v_mov_sep_id, v_uid
      );
    END IF;

    v_unidades_liberadas := v_unidades_liberadas + v_rec_prod.qty_prod;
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
    SET cantidad_reservada = GREATEST(0, cantidad_reservada - v_rec_zona.qty_zona)
    WHERE almacen_id = v_pedido.almacen_id
      AND zona_id = v_rec_zona.zona_id
      AND producto_id = v_rec_zona.producto_id;
  END LOOP;

  UPDATE public.pedidos
  SET estado = 'LIBERADO', motivo_autorizacion_o_rechazo = p_motivo
  WHERE id = p_pedido_id;

  INSERT INTO public.auditoria_eventos (
    usuario_id, rol_ejecutor, almacen_contexto_id, modulo, accion,
    entidad_tabla, entidad_id, motivo, estado_anterior, estado_nuevo
  ) VALUES (
    v_uid, v_rol, v_pedido.almacen_id, 'ALMACEN', 'LIBERAR_PEDIDO',
    'pedidos', p_pedido_id, p_motivo,
    jsonb_build_object('estado', v_pedido.estado),
    jsonb_build_object('estado', 'LIBERADO', 'unidades_liberadas', v_unidades_liberadas)
  );

  RETURN jsonb_build_object(
    'pedido_id', p_pedido_id,
    'unidades_liberadas', v_unidades_liberadas,
    'estado', 'LIBERADO'
  );
END;
$$;
