-- ============================================================================
-- Migracion 20261130000200: Sprint A - Tipo de Transporte en Pedidos y
-- Fotos Unificadas de Entrega en Guias de Remision
-- ============================================================================

-- 1. Agregar tipo_transporte (PRIVADO por defecto, PUBLICO solo por ADMIN)
ALTER TABLE public.pedidos
  ADD COLUMN IF NOT EXISTS tipo_transporte varchar(10) NOT NULL DEFAULT 'PRIVADO'
    CHECK (tipo_transporte IN ('PRIVADO', 'PUBLICO'));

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
  actualizado_en, adelanto_usd, tipo_transporte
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
  p.tipo_transporte
FROM public.pedidos p;

-- 2. Actualizar rpc_guardar_o_separar_pedido para persistir tipo_transporte
-- (PRIVADO por defecto; PUBLICO solo ADMIN) y permitir editar pedidos pre-aprobacion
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
  v_tipo_transporte varchar(10);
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

  v_tipo_transporte := UPPER(COALESCE(NULLIF(TRIM(p_cabecera ->> 'tipo_transporte'), ''), 'PRIVADO'));
  IF v_tipo_transporte NOT IN ('PRIVADO', 'PUBLICO') THEN
    RAISE EXCEPTION '[VALIDACION_FALLIDA] Tipo de transporte invalido: %', v_tipo_transporte USING ERRCODE = 'P0001';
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

    IF v_pedido_existente.estado NOT IN ('BORRADOR', 'PROFORMA', 'SEPARADO', 'PENDIENTE_APROBACION', 'RECHAZADO') THEN
      RAISE EXCEPTION '[CONFLICTO_CONCURRENCIA] El pedido en estado % ya no puede modificarse.', v_pedido_existente.estado USING ERRCODE = 'P0001';
    END IF;

    IF v_rol <> 'ADMIN' AND v_tipo_transporte = 'PUBLICO' AND COALESCE(v_pedido_existente.tipo_transporte, 'PRIVADO') <> 'PUBLICO' THEN
      RAISE EXCEPTION '[NO_AUTORIZADO] Solo el rol ADMIN puede cambiar el tipo de transporte a PUBLICO.' USING ERRCODE = 'P0001';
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
    IF v_rol <> 'ADMIN' AND v_tipo_transporte = 'PUBLICO' THEN
      RAISE EXCEPTION '[NO_AUTORIZADO] Solo el rol ADMIN puede asignar tipo de transporte PUBLICO.' USING ERRCODE = 'P0001';
    END IF;

    INSERT INTO public.pedidos (
      empresa_id, almacen_id, cliente_id, vendedor_id, creado_por,
      origen_canal, tipo, estado, condicion_venta, dias_vencimiento,
      modalidad_cobro_credito, lista_precio_id, moneda_facturacion,
      es_exportacion_fob, tc_tienda_aplicado, tc_sunat_aplicado,
      orden_compra_cliente, observaciones_despacho_pago, requiere_guia,
      punto_entrega_direccion, punto_entrega_ubigeo, receptor_nombre,
      receptor_dni, agencia_transporte_id, fecha_despacho_programada,
      expira_separacion_en, idempotency_key, tipo_transporte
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
      p_idempotency_key,
      v_tipo_transporte
    )
    RETURNING id, numero_pedido INTO v_pedido_out_id, v_numero_pedido;
  END IF;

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
    tipo_transporte = v_tipo_transporte,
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

-- 3. Fotos de mercaderia entregada en tienda para guias_remision
ALTER TABLE public.guias_remision
  ADD COLUMN IF NOT EXISTS fotos_entrega_urls jsonb NOT NULL DEFAULT '[]'::jsonb;
