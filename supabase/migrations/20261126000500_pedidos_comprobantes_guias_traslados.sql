-- ============================================================================
-- Migración 000500: Bloque C2 - Pedidos, Comprobantes, Traslados y Guías
-- ============================================================================

-- 20. pedidos
CREATE TABLE public.pedidos (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  numero_pedido bigint GENERATED ALWAYS AS IDENTITY (START WITH 920000) UNIQUE,
  empresa_id uuid NOT NULL REFERENCES public.empresas(id) ON DELETE RESTRICT,
  almacen_id uuid NOT NULL REFERENCES public.locales_almacenes(id) ON DELETE RESTRICT,
  cliente_id uuid NOT NULL REFERENCES public.clientes(id) ON DELETE RESTRICT,
  vendedor_id uuid REFERENCES public.perfiles_usuario(id) ON DELETE RESTRICT,
  creado_por uuid NOT NULL REFERENCES public.perfiles_usuario(id) ON DELETE RESTRICT,
  origen_canal varchar(20) NOT NULL DEFAULT 'INTERNO' CHECK (origen_canal IN ('INTERNO', 'PORTAL_CLIENTE')),
  tipo public.tipo_pedido NOT NULL DEFAULT 'PEDIDO',
  estado public.estado_pedido NOT NULL DEFAULT 'BORRADOR',
  fecha_emision timestamptz NOT NULL DEFAULT now(),
  fecha_despacho_programada date,
  expira_separacion_en timestamptz,
  condicion_venta public.condicion_pago NOT NULL DEFAULT 'CONTADO',
  dias_vencimiento smallint NOT NULL DEFAULT 0 CHECK (dias_vencimiento >= 0),
  modalidad_cobro_credito varchar(40),
  lista_precio_id uuid NOT NULL REFERENCES public.listas_precios(id) ON DELETE RESTRICT,
  moneda_facturacion public.moneda_iso NOT NULL DEFAULT 'USD',
  es_exportacion_fob boolean NOT NULL DEFAULT false,
  tc_tienda_aplicado numeric(8,4) NOT NULL CHECK (tc_tienda_aplicado > 0),
  tc_sunat_aplicado numeric(8,4) NOT NULL CHECK (tc_sunat_aplicado > 0),
  orden_compra_cliente varchar(50),
  observaciones_despacho_pago text,
  requiere_guia boolean NOT NULL DEFAULT true,
  punto_entrega_direccion varchar(300),
  punto_entrega_ubigeo char(6),
  receptor_nombre varchar(150),
  receptor_dni varchar(12),
  agencia_transporte_id uuid REFERENCES public.agencias_transporte(id) ON DELETE RESTRICT,
  peso_total_kg numeric(12,3) NOT NULL DEFAULT 0.000,
  subtotal_usd numeric(12,2) NOT NULL DEFAULT 0.00,
  igv_usd numeric(12,2) NOT NULL DEFAULT 0.00,
  total_usd numeric(12,2) NOT NULL DEFAULT 0.00,
  subtotal_pen numeric(12,2) NOT NULL DEFAULT 0.00,
  igv_pen numeric(12,2) NOT NULL DEFAULT 0.00,
  total_pen numeric(12,2) NOT NULL DEFAULT 0.00,
  costo_total_usd numeric(12,2) NOT NULL DEFAULT 0.00,
  utilidad_neta_usd numeric(12,2) NOT NULL DEFAULT 0.00,
  porcentaje_utilidad numeric(6,2) NOT NULL DEFAULT 0.00,
  autorizado_condicion_por uuid REFERENCES public.perfiles_usuario(id) ON DELETE RESTRICT,
  autorizado_pedido_por uuid REFERENCES public.perfiles_usuario(id) ON DELETE RESTRICT,
  motivo_autorizacion_o_rechazo varchar(250),
  idempotency_key uuid UNIQUE,
  actualizado_en timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT chk_pedido_cuadre_usd CHECK (subtotal_usd + igv_usd = total_usd),
  CONSTRAINT chk_pedido_cuadre_pen CHECK (subtotal_pen + igv_pen = total_pen)
);

-- 21. pedido_items
CREATE TABLE public.pedido_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  pedido_id uuid NOT NULL REFERENCES public.pedidos(id) ON DELETE CASCADE,
  numero_linea smallint NOT NULL,
  producto_id uuid NOT NULL REFERENCES public.productos(id) ON DELETE RESTRICT,
  cantidad integer NOT NULL CHECK (cantidad > 0),
  pu_usd_con_igv numeric(12,4) NOT NULL CHECK (pu_usd_con_igv >= 0),
  total_linea_usd numeric(12,2) NOT NULL CHECK (total_linea_usd >= 0),
  pu_pen_con_igv numeric(12,2) NOT NULL CHECK (pu_pen_con_igv >= 0),
  total_linea_pen numeric(12,2) NOT NULL CHECK (total_linea_pen >= 0),
  peso_unitario_kg numeric(10,3) NOT NULL DEFAULT 0,
  peso_linea_kg numeric(12,3) NOT NULL DEFAULT 0,
  costo_unitario_usd numeric(12,4) NOT NULL DEFAULT 0,
  costo_linea_usd numeric(12,2) NOT NULL DEFAULT 0,
  semaforo_precio varchar(25) NOT NULL DEFAULT 'OPTIMO' CHECK (
    semaforo_precio IN ('OPTIMO', 'MINIMO', 'REQUIERE_AUTORIZACION')
  ),
  CONSTRAINT uq_pedido_item_linea UNIQUE (pedido_id, numero_linea)
);

-- 22. pedido_item_zonas
CREATE TABLE public.pedido_item_zonas (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  pedido_item_id uuid NOT NULL REFERENCES public.pedido_items(id) ON DELETE CASCADE,
  zona_id uuid NOT NULL REFERENCES public.zonas_almacen(id) ON DELETE RESTRICT,
  cantidad_asignada integer NOT NULL CHECK (cantidad_asignada > 0),
  cantidad_despachada integer NOT NULL DEFAULT 0 CHECK (
    cantidad_despachada >= 0 AND cantidad_despachada <= cantidad_asignada
  ),
  CONSTRAINT uq_pedido_item_zona UNIQUE (pedido_item_id, zona_id)
);

-- 23. comprobantes
CREATE TABLE public.comprobantes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  empresa_id uuid NOT NULL REFERENCES public.empresas(id) ON DELETE RESTRICT,
  almacen_id uuid NOT NULL REFERENCES public.locales_almacenes(id) ON DELETE RESTRICT,
  pedido_id uuid REFERENCES public.pedidos(id) ON DELETE RESTRICT,
  cliente_id uuid NOT NULL REFERENCES public.clientes(id) ON DELETE RESTRICT,
  tipo public.tipo_comprobante NOT NULL,
  serie_id uuid NOT NULL REFERENCES public.series_documentos(id) ON DELETE RESTRICT,
  serie varchar(6) NOT NULL,
  correlativo integer NOT NULL,
  numero_formateado varchar(20) GENERATED ALWAYS AS (serie || '-' || correlativo::text) STORED,
  fecha_emision timestamptz NOT NULL DEFAULT now(),
  fecha_vencimiento date NOT NULL,
  moneda public.moneda_iso NOT NULL,
  condicion_venta public.condicion_pago NOT NULL,
  tc_tienda numeric(8,4) NOT NULL,
  tc_sunat_venta numeric(8,4) NOT NULL,
  subtotal_usd numeric(12,2) NOT NULL,
  igv_usd numeric(12,2) NOT NULL,
  total_usd numeric(12,2) NOT NULL,
  subtotal_pen numeric(12,2) NOT NULL,
  igv_pen numeric(12,2) NOT NULL,
  total_pen numeric(12,2) NOT NULL,
  saldo_pendiente_usd numeric(12,2) NOT NULL DEFAULT 0.00 CHECK (saldo_pendiente_usd >= 0),
  comprobante_afectado_id uuid REFERENCES public.comprobantes(id) ON DELETE RESTRICT,
  motivo_nota_o_anulacion varchar(250),
  estado_tributario public.estado_sunat NOT NULL DEFAULT 'PENDIENTE',
  hash_cpe varchar(120),
  url_pdf text,
  url_xml text,
  url_cdr text,
  emitido_por uuid NOT NULL REFERENCES public.perfiles_usuario(id) ON DELETE RESTRICT,
  anulado_por uuid REFERENCES public.perfiles_usuario(id) ON DELETE RESTRICT,
  anulado_en timestamptz,
  CONSTRAINT uq_comprobante_numero UNIQUE (empresa_id, tipo, serie, correlativo)
);

-- 24. comprobante_items
CREATE TABLE public.comprobante_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  comprobante_id uuid NOT NULL REFERENCES public.comprobantes(id) ON DELETE RESTRICT,
  numero_linea smallint NOT NULL,
  producto_id uuid NOT NULL REFERENCES public.productos(id) ON DELETE RESTRICT,
  codigo_producto char(8) NOT NULL,
  codigo_sunat varchar(12) NOT NULL,
  descripcion_impresa varchar(300) NOT NULL,
  unidad_medida varchar(5) NOT NULL,
  cantidad integer NOT NULL CHECK (cantidad > 0),
  valor_unitario_sin_igv numeric(14,6) NOT NULL,
  precio_unitario_con_igv numeric(12,4) NOT NULL,
  subtotal_linea numeric(12,2) NOT NULL,
  igv_linea numeric(12,2) NOT NULL,
  total_linea numeric(12,2) NOT NULL,
  costo_unitario_usd_congelado numeric(12,4) NOT NULL,
  CONSTRAINT uq_comprobante_item_linea UNIQUE (comprobante_id, numero_linea)
);

-- 26. traslados_almacen (creada antes de guias_remision por FK traslado_id)
CREATE TABLE public.traslados_almacen (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  numero_traslado bigint GENERATED ALWAYS AS IDENTITY UNIQUE,
  empresa_id uuid NOT NULL REFERENCES public.empresas(id) ON DELETE RESTRICT,
  almacen_origen_id uuid NOT NULL REFERENCES public.locales_almacenes(id) ON DELETE RESTRICT,
  almacen_destino_id uuid NOT NULL REFERENCES public.locales_almacenes(id) ON DELETE RESTRICT,
  es_traslado_interno_zonas boolean NOT NULL DEFAULT false,
  estado public.estado_traslado NOT NULL DEFAULT 'BORRADOR',
  motivo varchar(250) NOT NULL,
  solicitado_por uuid NOT NULL REFERENCES public.perfiles_usuario(id) ON DELETE RESTRICT,
  despachado_por uuid REFERENCES public.perfiles_usuario(id) ON DELETE RESTRICT,
  recibido_por uuid REFERENCES public.perfiles_usuario(id) ON DELETE RESTRICT,
  despachado_en timestamptz,
  recibido_en timestamptz,
  creado_en timestamptz NOT NULL DEFAULT now()
);

-- 27. traslado_items
CREATE TABLE public.traslado_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  traslado_id uuid NOT NULL REFERENCES public.traslados_almacen(id) ON DELETE CASCADE,
  producto_id uuid NOT NULL REFERENCES public.productos(id) ON DELETE RESTRICT,
  zona_origen_id uuid NOT NULL REFERENCES public.zonas_almacen(id) ON DELETE RESTRICT,
  zona_destino_id uuid REFERENCES public.zonas_almacen(id) ON DELETE RESTRICT,
  cantidad_enviada integer NOT NULL CHECK (cantidad_enviada > 0),
  cantidad_recibida integer NOT NULL DEFAULT 0 CHECK (
    cantidad_recibida >= 0 AND cantidad_recibida <= cantidad_enviada
  )
);

-- 25. guias_remision
CREATE TABLE public.guias_remision (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  empresa_id uuid NOT NULL REFERENCES public.empresas(id) ON DELETE RESTRICT,
  almacen_origen_id uuid NOT NULL REFERENCES public.locales_almacenes(id) ON DELETE RESTRICT,
  pedido_id uuid REFERENCES public.pedidos(id) ON DELETE RESTRICT,
  comprobante_id uuid REFERENCES public.comprobantes(id) ON DELETE RESTRICT,
  traslado_id uuid REFERENCES public.traslados_almacen(id) ON DELETE RESTRICT,
  serie_id uuid NOT NULL REFERENCES public.series_documentos(id) ON DELETE RESTRICT,
  serie varchar(6) NOT NULL,
  correlativo integer NOT NULL,
  es_electronica boolean NOT NULL DEFAULT true,
  motivo_traslado_sunat char(2) NOT NULL DEFAULT '01',
  modalidad_transporte char(2) NOT NULL CHECK (modalidad_transporte IN ('01', '02')),
  fecha_emision timestamptz NOT NULL DEFAULT now(),
  fecha_inicio_traslado date NOT NULL,
  punto_partida_direccion varchar(300) NOT NULL,
  punto_partida_ubigeo char(6) NOT NULL,
  punto_llegada_direccion varchar(300) NOT NULL,
  punto_llegada_ubigeo char(6) NOT NULL,
  peso_bruto_total_kg numeric(12,3) NOT NULL CHECK (peso_bruto_total_kg > 0),
  numero_bultos integer NOT NULL DEFAULT 1 CHECK (numero_bultos > 0),
  agencia_transporte_id uuid REFERENCES public.agencias_transporte(id) ON DELETE RESTRICT,
  chofer_vehiculo_id uuid REFERENCES public.choferes_vehiculos(id) ON DELETE RESTRICT,
  receptor_nombre varchar(150),
  receptor_dni varchar(12),
  es_despacho_parcial boolean NOT NULL DEFAULT false,
  numero_fraccion smallint NOT NULL DEFAULT 1,
  estado_despacho varchar(25) NOT NULL DEFAULT 'PENDIENTE' CHECK (
    estado_despacho IN ('PENDIENTE', 'EN_RUTA', 'ENTREGADO', 'ANULADO')
  ),
  estado_tributario public.estado_sunat NOT NULL DEFAULT 'PENDIENTE',
  url_pdf text,
  url_xml text,
  emitido_por uuid NOT NULL REFERENCES public.perfiles_usuario(id) ON DELETE RESTRICT,
  CONSTRAINT uq_guia_empresa_serie_correlativo UNIQUE (empresa_id, serie, correlativo)
);
