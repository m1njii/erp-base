-- ============================================================================
-- Migración 000700: Triggers de Integridad, Funciones JWT, Vistas Seguras y RLS
-- ============================================================================

-- 1. Trigger de sincronización de perfil hacia auth.users.raw_app_meta_data
CREATE OR REPLACE FUNCTION public.fn_sync_app_metadata()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
BEGIN
  UPDATE auth.users
  SET raw_app_meta_data = COALESCE(raw_app_meta_data, '{}'::jsonb) || jsonb_build_object(
    'rol', NEW.rol::text,
    'cliente_id', NEW.cliente_id,
    'empresa_defecto_id', NEW.empresa_defecto_id,
    'almacen_defecto_id', NEW.almacen_defecto_id,
    'almacenes_autorizados', to_jsonb(COALESCE(NEW.almacenes_autorizados, '{}'::uuid[])),
    'activo', NEW.activo
  )
  WHERE id = NEW.id;
  RETURN NEW;
END;
$$;

CREATE TRIGGER trg_sync_perfiles_app_metadata
  AFTER INSERT OR UPDATE OF rol, cliente_id, empresa_defecto_id, almacen_defecto_id, almacenes_autorizados, activo
  ON public.perfiles_usuario
  FOR EACH ROW
  EXECUTE FUNCTION public.fn_sync_app_metadata();

-- 2. Trigger de inmutabilidad física (append-only) para Kardex y Auditoría
CREATE OR REPLACE FUNCTION public.fn_bloquear_mutacion_inmutable()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  RAISE EXCEPTION 'La tabla % es inmutable (append-only). Operacion % prohibida; genere un asiento compensatorio auditado.',
    TG_TABLE_NAME, TG_OP
    USING ERRCODE = 'P0001';
END;
$$;

CREATE TRIGGER trg_kardex_inmutable
  BEFORE UPDATE OR DELETE ON public.movimientos_kardex
  FOR EACH ROW
  EXECUTE FUNCTION public.fn_bloquear_mutacion_inmutable();

CREATE TRIGGER trg_auditoria_inmutable
  BEFORE UPDATE OR DELETE ON public.auditoria_eventos
  FOR EACH ROW
  EXECUTE FUNCTION public.fn_bloquear_mutacion_inmutable();

-- Trigger de actualizado_en
CREATE OR REPLACE FUNCTION public.fn_touch_actualizado_en()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  NEW.actualizado_en := now();
  RETURN NEW;
END;
$$;

CREATE TRIGGER trg_productos_touch BEFORE UPDATE ON public.productos
  FOR EACH ROW EXECUTE FUNCTION public.fn_touch_actualizado_en();
CREATE TRIGGER trg_precios_touch BEFORE UPDATE ON public.precios_producto
  FOR EACH ROW EXECUTE FUNCTION public.fn_touch_actualizado_en();
CREATE TRIGGER trg_stock_almacen_touch BEFORE UPDATE ON public.stock_almacen
  FOR EACH ROW EXECUTE FUNCTION public.fn_touch_actualizado_en();
CREATE TRIGGER trg_stock_zona_touch BEFORE UPDATE ON public.stock_zona
  FOR EACH ROW EXECUTE FUNCTION public.fn_touch_actualizado_en();
CREATE TRIGGER trg_pedidos_touch BEFORE UPDATE ON public.pedidos
  FOR EACH ROW EXECUTE FUNCTION public.fn_touch_actualizado_en();

-- 3. Funciones auxiliares de sesión para RLS (O(1) sobre JWT app_metadata)
CREATE OR REPLACE FUNCTION public.fn_rol_actual()
RETURNS public.rol_sistema
LANGUAGE sql
STABLE
AS $$
  SELECT COALESCE(
    NULLIF(auth.jwt() -> 'app_metadata' ->> 'rol', '')::public.rol_sistema,
    'CLIENTE'::public.rol_sistema
  );
$$;

CREATE OR REPLACE FUNCTION public.fn_cliente_actual_id()
RETURNS uuid
LANGUAGE sql
STABLE
AS $$
  SELECT NULLIF(auth.jwt() -> 'app_metadata' ->> 'cliente_id', '')::uuid;
$$;

CREATE OR REPLACE FUNCTION public.fn_almacen_defecto_id()
RETURNS uuid
LANGUAGE sql
STABLE
AS $$
  SELECT NULLIF(auth.jwt() -> 'app_metadata' ->> 'almacen_defecto_id', '')::uuid;
$$;

CREATE OR REPLACE FUNCTION public.fn_almacenes_autorizados()
RETURNS uuid[]
LANGUAGE sql
STABLE
AS $$
  SELECT COALESCE(
    ARRAY(
      SELECT jsonb_array_elements_text(
        COALESCE(auth.jwt() -> 'app_metadata' -> 'almacenes_autorizados', '[]'::jsonb)
      )
    )::uuid[],
    '{}'::uuid[]
  );
$$;

-- 4. Funciones protegidas de proyección de costos exclusivamente para ADMIN
CREATE OR REPLACE FUNCTION public.fn_admin_pedido_costo_total(p_pedido_id uuid)
RETURNS numeric(12,2)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_val numeric(12,2);
BEGIN
  IF public.fn_rol_actual() <> 'ADMIN' THEN
    RETURN NULL;
  END IF;
  SELECT costo_total_usd INTO v_val FROM public.pedidos WHERE id = p_pedido_id;
  RETURN v_val;
END;
$$;

CREATE OR REPLACE FUNCTION public.fn_admin_pedido_utilidad(p_pedido_id uuid)
RETURNS numeric(12,2)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_val numeric(12,2);
BEGIN
  IF public.fn_rol_actual() <> 'ADMIN' THEN
    RETURN NULL;
  END IF;
  SELECT utilidad_neta_usd INTO v_val FROM public.pedidos WHERE id = p_pedido_id;
  RETURN v_val;
END;
$$;

CREATE OR REPLACE FUNCTION public.fn_admin_pedido_margen(p_pedido_id uuid)
RETURNS numeric(6,2)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_val numeric(6,2);
BEGIN
  IF public.fn_rol_actual() <> 'ADMIN' THEN
    RETURN NULL;
  END IF;
  SELECT porcentaje_utilidad INTO v_val FROM public.pedidos WHERE id = p_pedido_id;
  RETURN v_val;
END;
$$;

CREATE OR REPLACE FUNCTION public.fn_admin_pedido_item_costo_u(p_item_id uuid)
RETURNS numeric(12,4)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_val numeric(12,4);
BEGIN
  IF public.fn_rol_actual() <> 'ADMIN' THEN
    RETURN NULL;
  END IF;
  SELECT costo_unitario_usd INTO v_val FROM public.pedido_items WHERE id = p_item_id;
  RETURN v_val;
END;
$$;

CREATE OR REPLACE FUNCTION public.fn_admin_pedido_item_costo_l(p_item_id uuid)
RETURNS numeric(12,2)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_val numeric(12,2);
BEGIN
  IF public.fn_rol_actual() <> 'ADMIN' THEN
    RETURN NULL;
  END IF;
  SELECT costo_linea_usd INTO v_val FROM public.pedido_items WHERE id = p_item_id;
  RETURN v_val;
END;
$$;

-- 5. Privilegios de tabla y columna (Blindaje Capa 1 contra SELECT *)
REVOKE ALL ON ALL TABLES IN SCHEMA public FROM anon, authenticated;

-- Tablas maestras y operativas sin columnas de costo secreto
GRANT SELECT, INSERT, UPDATE, DELETE ON
  public.empresas,
  public.locales_almacenes,
  public.zonas_almacen,
  public.tipos_cambio_diario,
  public.aperturas_caja,
  public.categorias,
  public.productos,
  public.listas_precios,
  public.precios_producto,
  public.stock_zona,
  public.clientes,
  public.direcciones_cliente,
  public.contactos_cliente,
  public.agencias_transporte,
  public.choferes_vehiculos,
  public.series_documentos,
  public.pedido_item_zonas,
  public.comprobantes,
  public.guias_remision,
  public.traslados_almacen,
  public.traslado_items,
  public.bitacora_clientes,
  public.auditoria_eventos
TO authenticated;

-- Tablas con columnas confidenciales: solo SELECT columna a columna (sin costos ni PIN)
GRANT SELECT (
  id, codigo_empleado, username, email_login, nombres_completos, rol,
  empresa_defecto_id, almacen_defecto_id, almacenes_autorizados, cliente_id,
  fecha_nacimiento, activo, ultimo_acceso_en, creado_en
) ON public.perfiles_usuario TO authenticated;

GRANT SELECT (
  id, almacen_id, producto_id, stock_fisico, stock_reservado,
  stock_disponible, stock_transito_entrante, actualizado_en
) ON public.stock_almacen TO authenticated;

GRANT SELECT (
  id, numero_pedido, empresa_id, almacen_id, cliente_id, vendedor_id, creado_por,
  origen_canal, tipo, estado, fecha_emision, fecha_despacho_programada,
  expira_separacion_en, condicion_venta, dias_vencimiento, modalidad_cobro_credito,
  lista_precio_id, moneda_facturacion, es_exportacion_fob, tc_tienda_aplicado,
  tc_sunat_aplicado, orden_compra_cliente, observaciones_despacho_pago,
  requiere_guia, punto_entrega_direccion, punto_entrega_ubigeo, receptor_nombre,
  receptor_dni, agencia_transporte_id, peso_total_kg, subtotal_usd, igv_usd,
  total_usd, subtotal_pen, igv_pen, total_pen, autorizado_condicion_por,
  autorizado_pedido_por, motivo_autorizacion_o_rechazo, idempotency_key, actualizado_en
) ON public.pedidos TO authenticated;

GRANT SELECT (
  id, pedido_id, numero_linea, producto_id, cantidad, pu_usd_con_igv,
  total_linea_usd, pu_pen_con_igv, total_linea_pen, peso_unitario_kg,
  peso_linea_kg, semaforo_precio
) ON public.pedido_items TO authenticated;

GRANT SELECT (
  id, comprobante_id, numero_linea, producto_id, codigo_producto, codigo_sunat,
  descripcion_impresa, unidad_medida, cantidad, valor_unitario_sin_igv,
  precio_unitario_con_igv, subtotal_linea, igv_linea, total_linea
) ON public.comprobante_items TO authenticated;

GRANT SELECT (
  id, correlativo_kardex, empresa_id, almacen_id, zona_id, producto_id,
  fecha_movimiento, tipo_movimiento, documento_tipo, documento_serie,
  documento_numero, referencia_operacion_id, detalle_operacion,
  cantidad_entrada, cantidad_salida, saldo_cantidad, precio_venta_usd,
  tc_sunat_aplicado, movimiento_origen_id, creado_por
) ON public.movimientos_kardex TO authenticated;

GRANT SELECT (
  id, empresa_id, codigo_carpeta, numero_invoice_ci, almacen_destino_id,
  fecha_embarque, fecha_arribo_estimada, estado, certificado_produce_nro,
  certificado_e4_nro, url_pdf_produce, items_viajando, creado_en
) ON public.importaciones_transito TO authenticated;

-- 6. Las 5 Vistas Seguras (security_invoker = true)
CREATE OR REPLACE VIEW public.v_stock_comercial
WITH (security_invoker = true) AS
SELECT
  sa.id,
  sa.almacen_id,
  sa.producto_id,
  sa.stock_fisico,
  sa.stock_reservado,
  sa.stock_disponible,
  sa.stock_transito_entrante,
  sa.actualizado_en
FROM public.stock_almacen sa
WHERE public.fn_rol_actual() <> 'CLIENTE';

CREATE OR REPLACE VIEW public.v_stock_portal_cliente
WITH (security_invoker = true) AS
SELECT
  sa.producto_id,
  SUM(GREATEST(0, sa.stock_disponible))::integer AS stock_disponible_total,
  CASE
    WHEN SUM(GREATEST(0, sa.stock_disponible)) >= 8 THEN 'DISPONIBLE'
    WHEN SUM(GREATEST(0, sa.stock_disponible)) > 0 THEN 'ULTIMAS_UNIDADES'
    ELSE 'POR_CONFIRMAR'
  END AS estado_disponibilidad,
  jsonb_agg(
    jsonb_build_object(
      'almacen_id', la.id,
      'nombre', la.nombre,
      'disponibilidad', CASE
        WHEN sa.stock_disponible >= 8 THEN 'DISPONIBLE'
        WHEN sa.stock_disponible > 0 THEN 'ULTIMAS_UNIDADES'
        ELSE 'POR_CONFIRMAR'
      END
    ) ORDER BY la.codigo_tienda
  ) AS sedes_disponibilidad
FROM public.stock_almacen sa
JOIN public.locales_almacenes la ON la.id = sa.almacen_id
WHERE la.activo = true
  AND la.visible_portal_cliente = true
GROUP BY sa.producto_id;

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
  p.actualizado_en
FROM public.pedidos p;

CREATE OR REPLACE VIEW public.v_pedido_items_operativos
WITH (security_invoker = true) AS
SELECT
  pi.id,
  pi.pedido_id,
  pi.numero_linea,
  pi.producto_id,
  pi.cantidad,
  pi.pu_usd_con_igv,
  pi.total_linea_usd,
  pi.pu_pen_con_igv,
  pi.total_linea_pen,
  pi.peso_unitario_kg,
  pi.peso_linea_kg,
  CASE WHEN public.fn_rol_actual() = 'ADMIN' THEN public.fn_admin_pedido_item_costo_u(pi.id) ELSE NULL END AS costo_unitario_usd,
  CASE WHEN public.fn_rol_actual() = 'ADMIN' THEN public.fn_admin_pedido_item_costo_l(pi.id) ELSE NULL END AS costo_linea_usd,
  pi.semaforo_precio
FROM public.pedido_items pi;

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
  it.creado_en
FROM public.importaciones_transito it;

GRANT SELECT ON
  public.v_stock_comercial,
  public.v_stock_portal_cliente,
  public.v_pedidos_operativos,
  public.v_pedido_items_operativos,
  public.v_importaciones_comercial
TO authenticated;

-- 7. Activación estricta de RLS en las 30 tablas
ALTER TABLE public.empresas ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.empresas FORCE ROW LEVEL SECURITY;
ALTER TABLE public.locales_almacenes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.locales_almacenes FORCE ROW LEVEL SECURITY;
ALTER TABLE public.zonas_almacen ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.zonas_almacen FORCE ROW LEVEL SECURITY;
ALTER TABLE public.perfiles_usuario ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.perfiles_usuario FORCE ROW LEVEL SECURITY;
ALTER TABLE public.tipos_cambio_diario ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.tipos_cambio_diario FORCE ROW LEVEL SECURITY;
ALTER TABLE public.aperturas_caja ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.aperturas_caja FORCE ROW LEVEL SECURITY;
ALTER TABLE public.categorias ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.categorias FORCE ROW LEVEL SECURITY;
ALTER TABLE public.productos ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.productos FORCE ROW LEVEL SECURITY;
ALTER TABLE public.listas_precios ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.listas_precios FORCE ROW LEVEL SECURITY;
ALTER TABLE public.precios_producto ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.precios_producto FORCE ROW LEVEL SECURITY;
ALTER TABLE public.stock_almacen ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.stock_almacen FORCE ROW LEVEL SECURITY;
ALTER TABLE public.stock_zona ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.stock_zona FORCE ROW LEVEL SECURITY;
ALTER TABLE public.movimientos_kardex ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.movimientos_kardex FORCE ROW LEVEL SECURITY;
ALTER TABLE public.clientes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.clientes FORCE ROW LEVEL SECURITY;
ALTER TABLE public.direcciones_cliente ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.direcciones_cliente FORCE ROW LEVEL SECURITY;
ALTER TABLE public.contactos_cliente ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.contactos_cliente FORCE ROW LEVEL SECURITY;
ALTER TABLE public.agencias_transporte ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.agencias_transporte FORCE ROW LEVEL SECURITY;
ALTER TABLE public.choferes_vehiculos ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.choferes_vehiculos FORCE ROW LEVEL SECURITY;
ALTER TABLE public.series_documentos ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.series_documentos FORCE ROW LEVEL SECURITY;
ALTER TABLE public.pedidos ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.pedidos FORCE ROW LEVEL SECURITY;
ALTER TABLE public.pedido_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.pedido_items FORCE ROW LEVEL SECURITY;
ALTER TABLE public.pedido_item_zonas ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.pedido_item_zonas FORCE ROW LEVEL SECURITY;
ALTER TABLE public.comprobantes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.comprobantes FORCE ROW LEVEL SECURITY;
ALTER TABLE public.comprobante_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.comprobante_items FORCE ROW LEVEL SECURITY;
ALTER TABLE public.guias_remision ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.guias_remision FORCE ROW LEVEL SECURITY;
ALTER TABLE public.traslados_almacen ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.traslados_almacen FORCE ROW LEVEL SECURITY;
ALTER TABLE public.traslado_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.traslado_items FORCE ROW LEVEL SECURITY;
ALTER TABLE public.bitacora_clientes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.bitacora_clientes FORCE ROW LEVEL SECURITY;
ALTER TABLE public.importaciones_transito ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.importaciones_transito FORCE ROW LEVEL SECURITY;
ALTER TABLE public.auditoria_eventos ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.auditoria_eventos FORCE ROW LEVEL SECURITY;

-- 8. Políticas RLS por Tabla

-- empresas
CREATE POLICY rls_empresas_admin ON public.empresas FOR ALL
  USING (public.fn_rol_actual() = 'ADMIN')
  WITH CHECK (public.fn_rol_actual() = 'ADMIN');
CREATE POLICY rls_empresas_lectura ON public.empresas FOR SELECT
  USING (activo = true);

-- locales_almacenes
CREATE POLICY rls_locales_admin ON public.locales_almacenes FOR ALL
  USING (public.fn_rol_actual() = 'ADMIN')
  WITH CHECK (public.fn_rol_actual() = 'ADMIN');
CREATE POLICY rls_locales_staff ON public.locales_almacenes FOR SELECT
  USING (public.fn_rol_actual() <> 'CLIENTE' AND activo = true);
CREATE POLICY rls_locales_cliente ON public.locales_almacenes FOR SELECT
  USING (public.fn_rol_actual() = 'CLIENTE' AND activo = true AND visible_portal_cliente = true);

-- zonas_almacen
CREATE POLICY rls_zonas_admin ON public.zonas_almacen FOR ALL
  USING (public.fn_rol_actual() = 'ADMIN')
  WITH CHECK (public.fn_rol_actual() = 'ADMIN');
CREATE POLICY rls_zonas_vendedor ON public.zonas_almacen FOR SELECT
  USING (public.fn_rol_actual() = 'VENDEDOR' AND activo = true);
CREATE POLICY rls_zonas_almacenero_select ON public.zonas_almacen FOR SELECT
  USING (public.fn_rol_actual() = 'ALMACENERO');
CREATE POLICY rls_zonas_almacenero_write ON public.zonas_almacen FOR INSERT
  WITH CHECK (public.fn_rol_actual() = 'ALMACENERO' AND almacen_id = ANY(public.fn_almacenes_autorizados()));
CREATE POLICY rls_zonas_almacenero_upd ON public.zonas_almacen FOR UPDATE
  USING (public.fn_rol_actual() = 'ALMACENERO' AND almacen_id = ANY(public.fn_almacenes_autorizados()))
  WITH CHECK (public.fn_rol_actual() = 'ALMACENERO' AND almacen_id = ANY(public.fn_almacenes_autorizados()));

-- perfiles_usuario
CREATE POLICY rls_perfiles_admin ON public.perfiles_usuario FOR ALL
  USING (public.fn_rol_actual() = 'ADMIN')
  WITH CHECK (public.fn_rol_actual() = 'ADMIN');
CREATE POLICY rls_perfiles_propio ON public.perfiles_usuario FOR SELECT
  USING (id = auth.uid());
CREATE POLICY rls_perfiles_staff_directorio ON public.perfiles_usuario FOR SELECT
  USING (public.fn_rol_actual() <> 'CLIENTE' AND rol <> 'CLIENTE' AND activo = true);

-- tipos_cambio_diario
CREATE POLICY rls_tc_admin ON public.tipos_cambio_diario FOR ALL
  USING (public.fn_rol_actual() = 'ADMIN')
  WITH CHECK (public.fn_rol_actual() = 'ADMIN');
CREATE POLICY rls_tc_staff ON public.tipos_cambio_diario FOR SELECT
  USING (public.fn_rol_actual() IN ('VENDEDOR', 'ALMACENERO', 'CAJA_CREDITOS'));
CREATE POLICY rls_tc_cliente ON public.tipos_cambio_diario FOR SELECT
  USING (public.fn_rol_actual() = 'CLIENTE' AND vigente = true);

-- aperturas_caja
CREATE POLICY rls_caja_admin ON public.aperturas_caja FOR ALL
  USING (public.fn_rol_actual() = 'ADMIN')
  WITH CHECK (public.fn_rol_actual() = 'ADMIN');
CREATE POLICY rls_caja_creditos ON public.aperturas_caja FOR SELECT
  USING (public.fn_rol_actual() = 'CAJA_CREDITOS');
CREATE POLICY rls_caja_staff_hoy ON public.aperturas_caja FOR SELECT
  USING (public.fn_rol_actual() IN ('VENDEDOR', 'ALMACENERO') AND fecha = CURRENT_DATE);

-- categorias
CREATE POLICY rls_categorias_admin ON public.categorias FOR ALL
  USING (public.fn_rol_actual() = 'ADMIN')
  WITH CHECK (public.fn_rol_actual() = 'ADMIN');
CREATE POLICY rls_categorias_lectura ON public.categorias FOR SELECT
  USING (activo = true);

-- productos
CREATE POLICY rls_productos_admin ON public.productos FOR ALL
  USING (public.fn_rol_actual() = 'ADMIN')
  WITH CHECK (public.fn_rol_actual() = 'ADMIN');
CREATE POLICY rls_productos_staff ON public.productos FOR SELECT
  USING (public.fn_rol_actual() IN ('VENDEDOR', 'ALMACENERO', 'CAJA_CREDITOS') AND activo = true);
CREATE POLICY rls_productos_almacenero_upd ON public.productos FOR UPDATE
  USING (public.fn_rol_actual() = 'ALMACENERO' AND activo = true)
  WITH CHECK (public.fn_rol_actual() = 'ALMACENERO');
CREATE POLICY rls_productos_cliente ON public.productos FOR SELECT
  USING (public.fn_rol_actual() = 'CLIENTE' AND activo = true AND publicado_portal = true);

-- listas_precios
CREATE POLICY rls_listas_admin ON public.listas_precios FOR ALL
  USING (public.fn_rol_actual() = 'ADMIN')
  WITH CHECK (public.fn_rol_actual() = 'ADMIN');
CREATE POLICY rls_listas_comercial ON public.listas_precios FOR SELECT
  USING (public.fn_rol_actual() IN ('VENDEDOR', 'CAJA_CREDITOS') AND activo = true);
CREATE POLICY rls_listas_cliente ON public.listas_precios FOR SELECT
  USING (
    public.fn_rol_actual() = 'CLIENTE'
    AND activo = true
    AND id = (SELECT c.lista_precio_id FROM public.clientes c WHERE c.id = public.fn_cliente_actual_id())
  );

-- precios_producto
CREATE POLICY rls_precios_admin ON public.precios_producto FOR ALL
  USING (public.fn_rol_actual() = 'ADMIN')
  WITH CHECK (public.fn_rol_actual() = 'ADMIN');
CREATE POLICY rls_precios_comercial ON public.precios_producto FOR SELECT
  USING (public.fn_rol_actual() IN ('VENDEDOR', 'CAJA_CREDITOS'));
CREATE POLICY rls_precios_cliente ON public.precios_producto FOR SELECT
  USING (
    public.fn_rol_actual() = 'CLIENTE'
    AND lista_precio_id = (SELECT c.lista_precio_id FROM public.clientes c WHERE c.id = public.fn_cliente_actual_id())
  );

-- stock_almacen
CREATE POLICY rls_stock_almacen_admin ON public.stock_almacen FOR ALL
  USING (public.fn_rol_actual() = 'ADMIN')
  WITH CHECK (public.fn_rol_actual() = 'ADMIN');
CREATE POLICY rls_stock_almacen_staff ON public.stock_almacen FOR SELECT
  USING (public.fn_rol_actual() IN ('VENDEDOR', 'ALMACENERO', 'CAJA_CREDITOS'));
CREATE POLICY rls_stock_almacen_cliente ON public.stock_almacen FOR SELECT
  USING (
    public.fn_rol_actual() = 'CLIENTE'
    AND EXISTS (
      SELECT 1 FROM public.locales_almacenes la
      WHERE la.id = almacen_id AND la.activo = true AND la.visible_portal_cliente = true
    )
  );

-- stock_zona
CREATE POLICY rls_stock_zona_admin ON public.stock_zona FOR ALL
  USING (public.fn_rol_actual() = 'ADMIN')
  WITH CHECK (public.fn_rol_actual() = 'ADMIN');
CREATE POLICY rls_stock_zona_lectura ON public.stock_zona FOR SELECT
  USING (public.fn_rol_actual() IN ('VENDEDOR', 'ALMACENERO'));

-- movimientos_kardex
CREATE POLICY rls_kardex_admin_caja ON public.movimientos_kardex FOR SELECT
  USING (public.fn_rol_actual() IN ('ADMIN', 'CAJA_CREDITOS'));
CREATE POLICY rls_kardex_almacenero ON public.movimientos_kardex FOR SELECT
  USING (public.fn_rol_actual() = 'ALMACENERO' AND almacen_id = ANY(public.fn_almacenes_autorizados()));

-- clientes
CREATE POLICY rls_clientes_admin ON public.clientes FOR ALL
  USING (public.fn_rol_actual() = 'ADMIN')
  WITH CHECK (public.fn_rol_actual() = 'ADMIN');
CREATE POLICY rls_clientes_staff_select ON public.clientes FOR SELECT
  USING (public.fn_rol_actual() IN ('VENDEDOR', 'ALMACENERO', 'CAJA_CREDITOS'));
CREATE POLICY rls_clientes_vendedor_ins ON public.clientes FOR INSERT
  WITH CHECK (public.fn_rol_actual() = 'VENDEDOR');
CREATE POLICY rls_clientes_caja_upd ON public.clientes FOR UPDATE
  USING (public.fn_rol_actual() = 'CAJA_CREDITOS')
  WITH CHECK (public.fn_rol_actual() = 'CAJA_CREDITOS');
CREATE POLICY rls_clientes_portal_select ON public.clientes FOR SELECT
  USING (public.fn_rol_actual() = 'CLIENTE' AND id = public.fn_cliente_actual_id());
CREATE POLICY rls_clientes_portal_upd ON public.clientes FOR UPDATE
  USING (public.fn_rol_actual() = 'CLIENTE' AND id = public.fn_cliente_actual_id())
  WITH CHECK (public.fn_rol_actual() = 'CLIENTE' AND id = public.fn_cliente_actual_id());

-- direcciones_cliente
CREATE POLICY rls_dir_cliente_admin ON public.direcciones_cliente FOR ALL
  USING (public.fn_rol_actual() = 'ADMIN')
  WITH CHECK (public.fn_rol_actual() = 'ADMIN');
CREATE POLICY rls_dir_cliente_staff ON public.direcciones_cliente FOR SELECT
  USING (public.fn_rol_actual() IN ('VENDEDOR', 'ALMACENERO', 'CAJA_CREDITOS'));
CREATE POLICY rls_dir_cliente_vendedor_ins ON public.direcciones_cliente FOR INSERT
  WITH CHECK (public.fn_rol_actual() = 'VENDEDOR');
CREATE POLICY rls_dir_cliente_portal ON public.direcciones_cliente FOR ALL
  USING (public.fn_rol_actual() = 'CLIENTE' AND cliente_id = public.fn_cliente_actual_id())
  WITH CHECK (public.fn_rol_actual() = 'CLIENTE' AND cliente_id = public.fn_cliente_actual_id());

-- contactos_cliente
CREATE POLICY rls_cont_cliente_admin ON public.contactos_cliente FOR ALL
  USING (public.fn_rol_actual() = 'ADMIN')
  WITH CHECK (public.fn_rol_actual() = 'ADMIN');
CREATE POLICY rls_cont_cliente_staff ON public.contactos_cliente FOR SELECT
  USING (public.fn_rol_actual() IN ('VENDEDOR', 'ALMACENERO', 'CAJA_CREDITOS'));
CREATE POLICY rls_cont_cliente_vendedor_ins ON public.contactos_cliente FOR INSERT
  WITH CHECK (public.fn_rol_actual() = 'VENDEDOR');
CREATE POLICY rls_cont_cliente_portal ON public.contactos_cliente FOR ALL
  USING (public.fn_rol_actual() = 'CLIENTE' AND cliente_id = public.fn_cliente_actual_id())
  WITH CHECK (public.fn_rol_actual() = 'CLIENTE' AND cliente_id = public.fn_cliente_actual_id());

-- agencias_transporte
CREATE POLICY rls_agencias_admin ON public.agencias_transporte FOR ALL
  USING (public.fn_rol_actual() = 'ADMIN')
  WITH CHECK (public.fn_rol_actual() = 'ADMIN');
CREATE POLICY rls_agencias_lectura ON public.agencias_transporte FOR SELECT
  USING (activo = true);
CREATE POLICY rls_agencias_vendedor_ins ON public.agencias_transporte FOR INSERT
  WITH CHECK (public.fn_rol_actual() = 'VENDEDOR');

-- choferes_vehiculos
CREATE POLICY rls_choferes_admin_almacen ON public.choferes_vehiculos FOR ALL
  USING (public.fn_rol_actual() IN ('ADMIN', 'ALMACENERO'))
  WITH CHECK (public.fn_rol_actual() IN ('ADMIN', 'ALMACENERO'));
CREATE POLICY rls_choferes_lectura ON public.choferes_vehiculos FOR SELECT
  USING (public.fn_rol_actual() IN ('VENDEDOR', 'CAJA_CREDITOS') AND activo = true);

-- series_documentos
CREATE POLICY rls_series_admin ON public.series_documentos FOR ALL
  USING (public.fn_rol_actual() = 'ADMIN')
  WITH CHECK (public.fn_rol_actual() = 'ADMIN');
CREATE POLICY rls_series_staff ON public.series_documentos FOR SELECT
  USING (public.fn_rol_actual() IN ('VENDEDOR', 'ALMACENERO', 'CAJA_CREDITOS') AND activo = true);

-- pedidos
CREATE POLICY rls_pedidos_admin ON public.pedidos FOR ALL
  USING (public.fn_rol_actual() = 'ADMIN')
  WITH CHECK (public.fn_rol_actual() = 'ADMIN');
CREATE POLICY rls_pedidos_vendedor ON public.pedidos FOR SELECT
  USING (
    public.fn_rol_actual() = 'VENDEDOR'
    AND (
      creado_por = auth.uid()
      OR vendedor_id = auth.uid()
      OR almacen_id = ANY(public.fn_almacenes_autorizados())
    )
  );
CREATE POLICY rls_pedidos_almacenero ON public.pedidos FOR SELECT
  USING (
    public.fn_rol_actual() = 'ALMACENERO'
    AND almacen_id = ANY(public.fn_almacenes_autorizados())
    AND estado IN ('APROBADO', 'FACTURADO', 'EN_DESPACHO', 'DESPACHADO_PARCIAL', 'ENTREGADO')
  );
CREATE POLICY rls_pedidos_caja ON public.pedidos FOR SELECT
  USING (
    public.fn_rol_actual() = 'CAJA_CREDITOS'
    AND almacen_id = ANY(public.fn_almacenes_autorizados())
  );
CREATE POLICY rls_pedidos_cliente ON public.pedidos FOR SELECT
  USING (public.fn_rol_actual() = 'CLIENTE' AND cliente_id = public.fn_cliente_actual_id());

-- pedido_items
CREATE POLICY rls_pedido_items_admin ON public.pedido_items FOR ALL
  USING (public.fn_rol_actual() = 'ADMIN')
  WITH CHECK (public.fn_rol_actual() = 'ADMIN');
CREATE POLICY rls_pedido_items_select ON public.pedido_items FOR SELECT
  USING (EXISTS (SELECT 1 FROM public.pedidos p WHERE p.id = pedido_id));

-- pedido_item_zonas
CREATE POLICY rls_pedido_zonas_admin ON public.pedido_item_zonas FOR ALL
  USING (public.fn_rol_actual() = 'ADMIN')
  WITH CHECK (public.fn_rol_actual() = 'ADMIN');
CREATE POLICY rls_pedido_zonas_staff ON public.pedido_item_zonas FOR SELECT
  USING (
    public.fn_rol_actual() IN ('VENDEDOR', 'ALMACENERO', 'CAJA_CREDITOS')
    AND EXISTS (
      SELECT 1 FROM public.pedido_items pi
      JOIN public.pedidos p ON p.id = pi.pedido_id
      WHERE pi.id = pedido_item_id
    )
  );

-- comprobantes
CREATE POLICY rls_comprobantes_admin ON public.comprobantes FOR ALL
  USING (public.fn_rol_actual() = 'ADMIN')
  WITH CHECK (public.fn_rol_actual() = 'ADMIN');
CREATE POLICY rls_comprobantes_caja ON public.comprobantes FOR SELECT
  USING (public.fn_rol_actual() = 'CAJA_CREDITOS');
CREATE POLICY rls_comprobantes_almacenero ON public.comprobantes FOR SELECT
  USING (public.fn_rol_actual() = 'ALMACENERO' AND almacen_id = ANY(public.fn_almacenes_autorizados()));
CREATE POLICY rls_comprobantes_vendedor ON public.comprobantes FOR SELECT
  USING (
    public.fn_rol_actual() = 'VENDEDOR'
    AND EXISTS (
      SELECT 1 FROM public.pedidos p
      WHERE p.id = pedido_id AND (p.vendedor_id = auth.uid() OR p.creado_por = auth.uid())
    )
  );
CREATE POLICY rls_comprobantes_cliente ON public.comprobantes FOR SELECT
  USING (public.fn_rol_actual() = 'CLIENTE' AND cliente_id = public.fn_cliente_actual_id());

-- comprobante_items
CREATE POLICY rls_comprobante_items_admin ON public.comprobante_items FOR ALL
  USING (public.fn_rol_actual() = 'ADMIN')
  WITH CHECK (public.fn_rol_actual() = 'ADMIN');
CREATE POLICY rls_comprobante_items_select ON public.comprobante_items FOR SELECT
  USING (EXISTS (SELECT 1 FROM public.comprobantes c WHERE c.id = comprobante_id));

-- guias_remision
CREATE POLICY rls_guias_admin ON public.guias_remision FOR ALL
  USING (public.fn_rol_actual() = 'ADMIN')
  WITH CHECK (public.fn_rol_actual() = 'ADMIN');
CREATE POLICY rls_guias_staff ON public.guias_remision FOR SELECT
  USING (
    public.fn_rol_actual() IN ('VENDEDOR', 'ALMACENERO', 'CAJA_CREDITOS')
    AND (almacen_origen_id = ANY(public.fn_almacenes_autorizados()) OR public.fn_rol_actual() = 'CAJA_CREDITOS')
  );
CREATE POLICY rls_guias_cliente ON public.guias_remision FOR SELECT
  USING (
    public.fn_rol_actual() = 'CLIENTE'
    AND (
      EXISTS (SELECT 1 FROM public.pedidos p WHERE p.id = pedido_id AND p.cliente_id = public.fn_cliente_actual_id())
      OR EXISTS (SELECT 1 FROM public.comprobantes c WHERE c.id = comprobante_id AND c.cliente_id = public.fn_cliente_actual_id())
    )
  );

-- traslados_almacen
CREATE POLICY rls_traslados_admin ON public.traslados_almacen FOR ALL
  USING (public.fn_rol_actual() = 'ADMIN')
  WITH CHECK (public.fn_rol_actual() = 'ADMIN');
CREATE POLICY rls_traslados_comercial ON public.traslados_almacen FOR SELECT
  USING (public.fn_rol_actual() IN ('VENDEDOR', 'CAJA_CREDITOS'));
CREATE POLICY rls_traslados_almacenero ON public.traslados_almacen FOR SELECT
  USING (
    public.fn_rol_actual() = 'ALMACENERO'
    AND (
      almacen_origen_id = ANY(public.fn_almacenes_autorizados())
      OR almacen_destino_id = ANY(public.fn_almacenes_autorizados())
    )
  );

-- traslado_items
CREATE POLICY rls_traslado_items_admin ON public.traslado_items FOR ALL
  USING (public.fn_rol_actual() = 'ADMIN')
  WITH CHECK (public.fn_rol_actual() = 'ADMIN');
CREATE POLICY rls_traslado_items_select ON public.traslado_items FOR SELECT
  USING (EXISTS (SELECT 1 FROM public.traslados_almacen ta WHERE ta.id = traslado_id));

-- bitacora_clientes
CREATE POLICY rls_bitacora_admin ON public.bitacora_clientes FOR ALL
  USING (public.fn_rol_actual() = 'ADMIN')
  WITH CHECK (public.fn_rol_actual() = 'ADMIN');
CREATE POLICY rls_bitacora_vendedor ON public.bitacora_clientes FOR ALL
  USING (public.fn_rol_actual() = 'VENDEDOR' AND vendedor_id = auth.uid())
  WITH CHECK (public.fn_rol_actual() = 'VENDEDOR' AND vendedor_id = auth.uid());
CREATE POLICY rls_bitacora_caja ON public.bitacora_clientes FOR SELECT
  USING (public.fn_rol_actual() = 'CAJA_CREDITOS');
CREATE POLICY rls_bitacora_caja_ins ON public.bitacora_clientes FOR INSERT
  WITH CHECK (public.fn_rol_actual() = 'CAJA_CREDITOS');

-- importaciones_transito
CREATE POLICY rls_importaciones_admin ON public.importaciones_transito FOR ALL
  USING (public.fn_rol_actual() = 'ADMIN')
  WITH CHECK (public.fn_rol_actual() = 'ADMIN');
CREATE POLICY rls_importaciones_staff ON public.importaciones_transito FOR SELECT
  USING (public.fn_rol_actual() IN ('VENDEDOR', 'ALMACENERO', 'CAJA_CREDITOS'));

-- auditoria_eventos
CREATE POLICY rls_auditoria_admin ON public.auditoria_eventos FOR SELECT
  USING (public.fn_rol_actual() = 'ADMIN');
CREATE POLICY rls_auditoria_caja ON public.auditoria_eventos FOR SELECT
  USING (
    public.fn_rol_actual() = 'CAJA_CREDITOS'
    AND modulo IN ('CAJA_TC', 'CREDITOS', 'FACTURACION')
  );
