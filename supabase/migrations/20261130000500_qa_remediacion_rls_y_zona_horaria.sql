-- ============================================================================
-- Migracion 20261130000500: Remediacion QA - Endurecimiento RLS, Proteccion de
-- Token Hash, Hora Lima (UTC-5), Herramientas Almacenero y Bucket Despachos
-- ============================================================================

-- 1. Funcion canonica de fecha operativa en America/Lima (UTC-5)
CREATE OR REPLACE FUNCTION public.fn_fecha_lima()
RETURNS date
LANGUAGE sql
STABLE
AS $$
  SELECT (now() AT TIME ZONE 'America/Lima')::date;
$$;

-- 2. Corregir RLS de aperturas_caja para usar fn_fecha_lima() en lugar de CURRENT_DATE (UTC)
DROP POLICY IF EXISTS rls_caja_staff_hoy ON public.aperturas_caja;
CREATE POLICY rls_caja_staff_hoy ON public.aperturas_caja FOR SELECT
  USING (
    public.fn_rol_actual() IN ('VENDEDOR', 'ALMACENERO')
    AND fecha = public.fn_fecha_lima()
  );

-- 3. Endurecer RLS de clientes, direcciones, contactos y bitacora
DROP POLICY IF EXISTS rls_clientes_portal_upd ON public.clientes;

DROP POLICY IF EXISTS rls_clientes_vendedor_ins ON public.clientes;
CREATE POLICY rls_clientes_vendedor_ins ON public.clientes FOR INSERT
  WITH CHECK (
    public.fn_rol_actual() = 'VENDEDOR'
    AND condicion_habitual = 'CONTADO'
    AND COALESCE(linea_credito_usd, 0) = 0
    AND COALESCE(deuda_actual_usd, 0) = 0
  );

DROP POLICY IF EXISTS rls_dir_cliente_portal ON public.direcciones_cliente;
CREATE POLICY rls_dir_cliente_portal_sel ON public.direcciones_cliente FOR SELECT
  USING (public.fn_rol_actual() = 'CLIENTE' AND cliente_id = public.fn_cliente_actual_id());
CREATE POLICY rls_dir_cliente_portal_ins ON public.direcciones_cliente FOR INSERT
  WITH CHECK (public.fn_rol_actual() = 'CLIENTE' AND cliente_id = public.fn_cliente_actual_id());

DROP POLICY IF EXISTS rls_cont_cliente_portal ON public.contactos_cliente;
CREATE POLICY rls_cont_cliente_portal_sel ON public.contactos_cliente FOR SELECT
  USING (public.fn_rol_actual() = 'CLIENTE' AND cliente_id = public.fn_cliente_actual_id());
CREATE POLICY rls_cont_cliente_portal_ins ON public.contactos_cliente FOR INSERT
  WITH CHECK (public.fn_rol_actual() = 'CLIENTE' AND cliente_id = public.fn_cliente_actual_id());

DROP POLICY IF EXISTS rls_bitacora_vendedor ON public.bitacora_clientes;
CREATE POLICY rls_bitacora_vendedor_sel ON public.bitacora_clientes FOR SELECT
  USING (public.fn_rol_actual() = 'VENDEDOR');
CREATE POLICY rls_bitacora_vendedor_ins ON public.bitacora_clientes FOR INSERT
  WITH CHECK (public.fn_rol_actual() = 'VENDEDOR');

-- 4. Proteger api_catalogo_token_hash en configuracion_operativa_empresa
REVOKE SELECT ON public.configuracion_operativa_empresa FROM authenticated;
GRANT SELECT (
  empresa_id,
  habilitar_borradores_ventas,
  habilitar_exportacion_fob,
  habilitar_api_catalogo_externo,
  api_catalogo_token_prefijo,
  aprobaciones_requeridas_pedido,
  usuarios_aprobacion_directa,
  caja_monto_minimo_pen,
  caja_monto_maximo_pen,
  actualizado_en,
  actualizado_por
) ON public.configuracion_operativa_empresa TO authenticated;

-- 5. Permitir a ALMACENERO ver pedidos SEPARADO en /almacen/herramientas para liberar reservas
DROP POLICY IF EXISTS rls_pedidos_almacenero ON public.pedidos;
CREATE POLICY rls_pedidos_almacenero ON public.pedidos FOR SELECT
  USING (
    public.fn_rol_actual() = 'ALMACENERO'
    AND almacen_id = ANY(public.fn_almacenes_autorizados())
    AND estado IN ('SEPARADO', 'APROBADO', 'FACTURADO', 'EN_DESPACHO', 'DESPACHADO_PARCIAL', 'ENTREGADO')
  );

-- 6. Impedir que rpc_limpiar_bandeja_por_estado oculte pedidos SEPARADO o APROBADO con stock reservado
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
  v_estados_seguros text[];
  v_limpiados integer := 0;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION '[NO_AUTENTICADO] Sesion no autenticada.' USING ERRCODE = 'P0001';
  END IF;

  IF v_rol <> 'ADMIN' THEN
    RAISE EXCEPTION '[NO_AUTORIZADO] Solo el rol ADMIN puede limpiar la bandeja de ventas.' USING ERRCODE = 'P0001';
  END IF;

  SELECT ARRAY(
    SELECT DISTINCT e
    FROM unnest(COALESCE(p_estados, '{}'::text[])) AS e
    WHERE e IN ('BORRADOR', 'PROFORMA', 'PENDIENTE_APROBACION', 'FACTURADO', 'ANULADO', 'RECHAZADO')
  ) INTO v_estados_seguros;

  IF v_estados_seguros IS NULL OR array_length(v_estados_seguros, 1) IS NULL OR array_length(v_estados_seguros, 1) = 0 THEN
    RAISE EXCEPTION '[VALIDACION_FALLIDA] Selecciona al menos un estado permitido para limpiar (no se permite ocultar SEPARADO ni APROBADO con reserva activa).' USING ERRCODE = 'P0001';
  END IF;

  UPDATE public.pedidos
  SET oculto_bandeja = true
  WHERE oculto_bandeja = false
    AND estado::text = ANY(v_estados_seguros)
    AND (p_almacen_id IS NULL OR almacen_id = p_almacen_id);

  GET DIAGNOSTICS v_limpiados = ROW_COUNT;

  INSERT INTO public.auditoria_eventos (
    usuario_id, rol_ejecutor, almacen_contexto_id, modulo, accion,
    entidad_tabla, motivo, estado_nuevo
  ) VALUES (
    v_uid, v_rol, p_almacen_id, 'VENTAS_BANDEJA', 'LIMPIAR_BANDEJA',
    'pedidos',
    'Limpieza selectiva de bandeja por estados (' || array_to_string(v_estados_seguros, ', ') || ')',
    jsonb_build_object('estados', v_estados_seguros, 'almacen_id', p_almacen_id, 'limpiados', v_limpiados)
  );

  RETURN jsonb_build_object(
    'limpiados', v_limpiados,
    'estados', v_estados_seguros
  );
END;
$$;

-- 7. Asegurar existencia del bucket evidencias-despacho en migraciones
INSERT INTO storage.buckets (id, name, public)
VALUES ('evidencias-despacho', 'evidencias-despacho', false)
ON CONFLICT (id) DO NOTHING;

-- 8. Corregir URL de imagen rota del producto 20200201 (demo)
UPDATE public.productos
SET url_foto = 'https://images.unsplash.com/photo-1581092160607-ee22621dd758?auto=format&fit=crop&w=800&q=80'
WHERE codigo = '20200201';
