-- ============================================================================
-- Migración 000300: Bloque B - Catálogo Técnico, Precios, Stock y Kardex
-- ============================================================================

-- 7. categorias
CREATE TABLE public.categorias (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  codigo varchar(20) NOT NULL UNIQUE,
  nombre varchar(100) NOT NULL,
  esquema_atributos varchar(30) NOT NULL CHECK (esquema_atributos IN ('LLANTA', 'ARO', 'ACCESORIO', 'GENERAL')),
  prefijo_correlativo char(2) NOT NULL DEFAULT '10',
  activo boolean NOT NULL DEFAULT true
);

-- 8. productos
CREATE TABLE public.productos (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  codigo char(8) NOT NULL UNIQUE CHECK (codigo ~ '^[0-9]{8}$'),
  codigo_proveedor varchar(60),
  codigo_sunat varchar(12) NOT NULL DEFAULT '25172502',
  categoria_id uuid NOT NULL REFERENCES public.categorias(id) ON DELETE RESTRICT,
  descripcion varchar(300) NOT NULL,
  marca varchar(80) NOT NULL,
  modelo varchar(100),
  medida_busqueda varchar(60),
  aro varchar(20),
  ancho varchar(20),
  perfil varchar(20),
  aplicacion varchar(50),
  unidad_medida_sunat varchar(5) NOT NULL DEFAULT 'NIU',
  peso_kg numeric(10,3) NOT NULL DEFAULT 0 CHECK (peso_kg >= 0),
  cubicaje numeric(10,3) NOT NULL DEFAULT 0 CHECK (cubicaje >= 0),
  moneda_origen public.moneda_iso NOT NULL DEFAULT 'USD',
  afecto_percepcion boolean NOT NULL DEFAULT false,
  perucompras boolean NOT NULL DEFAULT false,
  especificaciones jsonb NOT NULL DEFAULT '{}'::jsonb,
  url_foto text,
  url_ficha_tecnica text,
  urls_video jsonb NOT NULL DEFAULT '[]'::jsonb,
  publicado_portal boolean NOT NULL DEFAULT true,
  activo boolean NOT NULL DEFAULT true,
  creado_en timestamptz NOT NULL DEFAULT now(),
  actualizado_en timestamptz NOT NULL DEFAULT now()
);

-- 9. listas_precios
CREATE TABLE public.listas_precios (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  codigo varchar(30) NOT NULL UNIQUE,
  nombre varchar(100) NOT NULL,
  moneda_base public.moneda_iso NOT NULL DEFAULT 'USD',
  incluye_igv boolean NOT NULL DEFAULT true,
  porcentaje_descuento_referencia numeric(5,2) DEFAULT 0.00,
  orden_visual smallint NOT NULL DEFAULT 1,
  activo boolean NOT NULL DEFAULT true
);

-- 10. precios_producto
CREATE TABLE public.precios_producto (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  empresa_id uuid NOT NULL REFERENCES public.empresas(id) ON DELETE RESTRICT,
  producto_id uuid NOT NULL REFERENCES public.productos(id) ON DELETE CASCADE,
  lista_precio_id uuid NOT NULL REFERENCES public.listas_precios(id) ON DELETE RESTRICT,
  precio_usd_con_igv numeric(12,4) NOT NULL CHECK (precio_usd_con_igv >= 0),
  precio_minimo_usd_con_igv numeric(12,4) NOT NULL CHECK (precio_minimo_usd_con_igv >= 0),
  actualizado_por uuid REFERENCES public.perfiles_usuario(id) ON DELETE SET NULL,
  actualizado_en timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT uq_precio_empresa_producto_lista UNIQUE (empresa_id, producto_id, lista_precio_id)
);

-- 11. stock_almacen
CREATE TABLE public.stock_almacen (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  almacen_id uuid NOT NULL REFERENCES public.locales_almacenes(id) ON DELETE RESTRICT,
  producto_id uuid NOT NULL REFERENCES public.productos(id) ON DELETE RESTRICT,
  stock_fisico integer NOT NULL DEFAULT 0 CHECK (stock_fisico >= 0),
  stock_reservado integer NOT NULL DEFAULT 0 CHECK (stock_reservado >= 0),
  stock_disponible integer GENERATED ALWAYS AS (stock_fisico - stock_reservado) STORED,
  stock_transito_entrante integer NOT NULL DEFAULT 0 CHECK (stock_transito_entrante >= 0),
  costo_promedio_usd numeric(12,4) NOT NULL DEFAULT 0.0000 CHECK (costo_promedio_usd >= 0),
  costo_promedio_pen numeric(12,4) NOT NULL DEFAULT 0.0000 CHECK (costo_promedio_pen >= 0),
  actualizado_en timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT uq_stock_almacen_producto UNIQUE (almacen_id, producto_id),
  CONSTRAINT chk_stock_almacen_fisico_ge_reservado CHECK (stock_fisico >= stock_reservado)
);

-- 12. stock_zona
CREATE TABLE public.stock_zona (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  almacen_id uuid NOT NULL REFERENCES public.locales_almacenes(id) ON DELETE RESTRICT,
  zona_id uuid NOT NULL REFERENCES public.zonas_almacen(id) ON DELETE RESTRICT,
  producto_id uuid NOT NULL REFERENCES public.productos(id) ON DELETE RESTRICT,
  cantidad_fisica integer NOT NULL DEFAULT 0 CHECK (cantidad_fisica >= 0),
  cantidad_reservada integer NOT NULL DEFAULT 0 CHECK (cantidad_reservada >= 0),
  cantidad_disponible integer GENERATED ALWAYS AS (cantidad_fisica - cantidad_reservada) STORED,
  actualizado_en timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT uq_stock_zona_producto UNIQUE (zona_id, producto_id),
  CONSTRAINT chk_stock_zona_fisica_ge_reservada CHECK (cantidad_fisica >= cantidad_reservada)
);

-- 13. movimientos_kardex (append-only, protegida por trigger en 000700)
CREATE TABLE public.movimientos_kardex (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  correlativo_kardex bigint GENERATED ALWAYS AS IDENTITY UNIQUE,
  empresa_id uuid NOT NULL REFERENCES public.empresas(id) ON DELETE RESTRICT,
  almacen_id uuid NOT NULL REFERENCES public.locales_almacenes(id) ON DELETE RESTRICT,
  zona_id uuid REFERENCES public.zonas_almacen(id) ON DELETE RESTRICT,
  producto_id uuid NOT NULL REFERENCES public.productos(id) ON DELETE RESTRICT,
  fecha_movimiento timestamptz NOT NULL DEFAULT now(),
  tipo_movimiento public.tipo_movimiento_kardex NOT NULL,
  documento_tipo varchar(30) NOT NULL,
  documento_serie varchar(10),
  documento_numero varchar(20) NOT NULL,
  referencia_operacion_id uuid NOT NULL,
  detalle_operacion varchar(250) NOT NULL,
  cantidad_entrada integer NOT NULL DEFAULT 0 CHECK (cantidad_entrada >= 0),
  cantidad_salida integer NOT NULL DEFAULT 0 CHECK (cantidad_salida >= 0),
  saldo_cantidad integer NOT NULL CHECK (saldo_cantidad >= 0),
  costo_unitario_usd numeric(12,4) NOT NULL DEFAULT 0,
  precio_venta_usd numeric(12,4),
  tc_sunat_aplicado numeric(8,4) NOT NULL,
  movimiento_origen_id uuid REFERENCES public.movimientos_kardex(id) ON DELETE RESTRICT,
  creado_por uuid NOT NULL REFERENCES public.perfiles_usuario(id) ON DELETE RESTRICT,
  CONSTRAINT chk_kardex_entrada_o_salida CHECK (
    (cantidad_entrada > 0 AND cantidad_salida = 0)
    OR (cantidad_salida > 0 AND cantidad_entrada = 0)
  )
);
