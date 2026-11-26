-- ============================================================================
-- Migración 000600: Bloque D - CRM, Importaciones, Auditoría e Índices
-- ============================================================================

-- 28. bitacora_clientes
CREATE TABLE public.bitacora_clientes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  cliente_id uuid NOT NULL REFERENCES public.clientes(id) ON DELETE CASCADE,
  vendedor_id uuid NOT NULL REFERENCES public.perfiles_usuario(id) ON DELETE RESTRICT,
  contacto_nombre varchar(150) NOT NULL,
  tipo_interaccion varchar(30) NOT NULL CHECK (
    tipo_interaccion IN ('LLAMADA', 'VISITA', 'WHATSAPP', 'COTIZACION', 'COBRANZA', 'RECLAMO')
  ),
  resumen_gestion text NOT NULL,
  proxima_accion_fecha date,
  revisado_jefatura boolean NOT NULL DEFAULT false,
  revisado_por uuid REFERENCES public.perfiles_usuario(id) ON DELETE RESTRICT,
  revisado_en timestamptz,
  creado_en timestamptz NOT NULL DEFAULT now()
);

-- 29. importaciones_transito
CREATE TABLE public.importaciones_transito (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  empresa_id uuid NOT NULL REFERENCES public.empresas(id) ON DELETE RESTRICT,
  codigo_carpeta varchar(40) NOT NULL UNIQUE,
  proveedor_exterior varchar(150) NOT NULL,
  numero_invoice_ci varchar(60),
  almacen_destino_id uuid NOT NULL REFERENCES public.locales_almacenes(id) ON DELETE RESTRICT,
  fecha_embarque date,
  fecha_arribo_estimada date NOT NULL,
  estado varchar(30) NOT NULL DEFAULT 'VIAJANDO' CHECK (
    estado IN ('PROFORMA', 'VIAJANDO', 'ADUANA_PRODUCE', 'INGRESADO_ALMACEN', 'CANCELADO')
  ),
  certificado_produce_nro varchar(60),
  certificado_e4_nro varchar(60),
  url_pdf_produce text,
  items_viajando jsonb NOT NULL DEFAULT '[]'::jsonb,
  costos_importacion_privado jsonb NOT NULL DEFAULT '{}'::jsonb,
  creado_en timestamptz NOT NULL DEFAULT now()
);

-- 30. auditoria_eventos (append-only)
CREATE TABLE public.auditoria_eventos (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  ocurrido_en timestamptz NOT NULL DEFAULT now(),
  usuario_id uuid REFERENCES public.perfiles_usuario(id) ON DELETE RESTRICT,
  rol_ejecutor public.rol_sistema,
  almacen_contexto_id uuid REFERENCES public.locales_almacenes(id) ON DELETE RESTRICT,
  modulo varchar(40) NOT NULL,
  accion varchar(60) NOT NULL,
  entidad_tabla varchar(50) NOT NULL,
  entidad_id uuid NOT NULL,
  motivo text,
  estado_anterior jsonb,
  estado_nuevo jsonb,
  ip_origen inet
);

-- ============================================================================
-- Índices Compuestos y Especializados de Alta Velocidad
-- ============================================================================

-- 1. Autocompletado instantáneo (<15ms) de productos por medida, descripción, marca o código
CREATE INDEX idx_productos_trgm_busqueda
  ON public.productos USING GIN (
    (codigo::text || ' ' || descripcion || ' ' || COALESCE(medida_busqueda, '') || ' ' || marca) extensions.gin_trgm_ops
  )
  WHERE activo = true;

CREATE INDEX idx_productos_medidas_compuesto
  ON public.productos (categoria_id, aro, ancho, perfil, marca)
  WHERE activo = true;

CREATE INDEX idx_productos_especificaciones_gin
  ON public.productos USING GIN (especificaciones jsonb_path_ops);

-- 2. Stock Global y disponibilidad por rack sin SeqScan
CREATE INDEX idx_stock_almacen_producto_lookup
  ON public.stock_almacen (producto_id, almacen_id)
  INCLUDE (stock_fisico, stock_reservado, stock_disponible);

CREATE INDEX idx_stock_zona_producto_almacen
  ON public.stock_zona (almacen_id, producto_id)
  INCLUDE (zona_id, cantidad_fisica, cantidad_reservada, cantidad_disponible)
  WHERE cantidad_fisica > 0;

-- 3. Bandeja de Ventas con paginación por cursor (Keyset Pagination)
CREATE INDEX idx_pedidos_bandeja_tienda_fecha
  ON public.pedidos (almacen_id, estado, fecha_emision DESC, id DESC);

CREATE INDEX idx_pedidos_cliente_portal
  ON public.pedidos (cliente_id, fecha_emision DESC, id DESC);

CREATE INDEX idx_pedidos_separaciones_expiracion
  ON public.pedidos (expira_separacion_en)
  WHERE estado IN ('SEPARADO', 'APROBADO') AND expira_separacion_en IS NOT NULL;

-- 4. Kardex cronológico por sede y producto
CREATE INDEX idx_kardex_producto_almacen_cronologico
  ON public.movimientos_kardex (empresa_id, almacen_id, producto_id, fecha_movimiento DESC, correlativo_kardex DESC);

-- 5. Comprobantes y Cuenta Corriente de Clientes
CREATE INDEX idx_comprobantes_cliente_pendientes
  ON public.comprobantes (cliente_id, estado_tributario, fecha_vencimiento ASC)
  WHERE saldo_pendiente_usd > 0;

CREATE INDEX idx_clientes_trgm_busqueda
  ON public.clientes USING GIN (
    (numero_documento || ' ' || razon_social) extensions.gin_trgm_ops
  )
  WHERE activo = true;
