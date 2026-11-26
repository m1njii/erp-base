-- ============================================================================
-- Migración 000200: Bloque A - Organización, Usuarios, Caja y Tipo de Cambio
-- ============================================================================

-- 1. empresas
CREATE TABLE public.empresas (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  codigo varchar(10) NOT NULL UNIQUE,
  ruc char(11) NOT NULL UNIQUE CHECK (ruc ~ '^[0-9]{11}$'),
  razon_social varchar(200) NOT NULL,
  nombre_comercial varchar(150),
  direccion_fiscal varchar(300) NOT NULL,
  ubigeo char(6) NOT NULL,
  nubefact_ruta_api text,
  nubefact_token_ref varchar(120),
  activo boolean NOT NULL DEFAULT true,
  creado_en timestamptz NOT NULL DEFAULT now()
);

-- 2. locales_almacenes
CREATE TABLE public.locales_almacenes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  empresa_id uuid NOT NULL REFERENCES public.empresas(id) ON DELETE RESTRICT,
  codigo_tienda varchar(20) NOT NULL,
  codigo_subalmacen varchar(20),
  nombre varchar(100) NOT NULL,
  direccion varchar(300) NOT NULL,
  ubigeo char(6) NOT NULL,
  es_venta_publico boolean NOT NULL DEFAULT true,
  visible_portal_cliente boolean NOT NULL DEFAULT true,
  activo boolean NOT NULL DEFAULT true,
  creado_en timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT uq_local_empresa_codigo UNIQUE (empresa_id, codigo_tienda),
  CONSTRAINT uq_local_empresa_nombre UNIQUE (empresa_id, nombre)
);

-- 3. zonas_almacen
CREATE TABLE public.zonas_almacen (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  almacen_id uuid NOT NULL REFERENCES public.locales_almacenes(id) ON DELETE RESTRICT,
  codigo_zona varchar(20) NOT NULL,
  pasillo varchar(20),
  nivel varchar(20),
  capacidad_max_unidades integer CHECK (capacidad_max_unidades IS NULL OR capacidad_max_unidades >= 0),
  es_zona_defecto boolean NOT NULL DEFAULT false,
  activo boolean NOT NULL DEFAULT true,
  creado_en timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT uq_zona_almacen_codigo UNIQUE (almacen_id, codigo_zona)
);

CREATE UNIQUE INDEX ux_zona_defecto_por_almacen
  ON public.zonas_almacen(almacen_id)
  WHERE es_zona_defecto = true;

-- 4. perfiles_usuario
-- Nota: cliente_id se enlaza con FK hacia public.clientes en la migración 000400 para evitar referencias circulares.
CREATE TABLE public.perfiles_usuario (
  id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  codigo_empleado varchar(20) UNIQUE,
  username varchar(50) NOT NULL UNIQUE,
  email_login varchar(150) NOT NULL UNIQUE,
  nombres_completos varchar(150) NOT NULL,
  rol public.rol_sistema NOT NULL,
  empresa_defecto_id uuid REFERENCES public.empresas(id) ON DELETE RESTRICT,
  almacen_defecto_id uuid REFERENCES public.locales_almacenes(id) ON DELETE RESTRICT,
  almacenes_autorizados uuid[] NOT NULL DEFAULT '{}',
  cliente_id uuid,
  pin_autorizacion_hash text,
  fecha_nacimiento date,
  activo boolean NOT NULL DEFAULT true,
  ultimo_acceso_en timestamptz,
  creado_en timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT chk_perfil_aislamiento_cliente CHECK (
    (rol = 'CLIENTE' AND cliente_id IS NOT NULL AND almacen_defecto_id IS NULL)
    OR (rol <> 'CLIENTE' AND cliente_id IS NULL)
  )
);

-- 5. tipos_cambio_diario
CREATE TABLE public.tipos_cambio_diario (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  empresa_id uuid NOT NULL REFERENCES public.empresas(id) ON DELETE RESTRICT,
  almacen_id uuid REFERENCES public.locales_almacenes(id) ON DELETE RESTRICT,
  fecha date NOT NULL,
  tc_sunat_compra numeric(8,4) NOT NULL CHECK (tc_sunat_compra > 0),
  tc_sunat_venta numeric(8,4) NOT NULL CHECK (tc_sunat_venta > 0),
  tc_tienda_venta numeric(8,4) NOT NULL CHECK (tc_tienda_venta > 0),
  autorizado_por uuid NOT NULL REFERENCES public.perfiles_usuario(id) ON DELETE RESTRICT,
  motivo_cambio varchar(250),
  vigente boolean NOT NULL DEFAULT true,
  creado_en timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX ux_tc_vigente_dia
  ON public.tipos_cambio_diario(
    empresa_id,
    COALESCE(almacen_id, '00000000-0000-0000-0000-000000000000'::uuid),
    fecha
  )
  WHERE vigente = true;

-- 6. aperturas_caja
CREATE TABLE public.aperturas_caja (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  almacen_id uuid NOT NULL REFERENCES public.locales_almacenes(id) ON DELETE RESTRICT,
  fecha date NOT NULL,
  cajero_id uuid NOT NULL REFERENCES public.perfiles_usuario(id) ON DELETE RESTRICT,
  tipo_cambio_id uuid NOT NULL REFERENCES public.tipos_cambio_diario(id) ON DELETE RESTRICT,
  monto_apertura_pen numeric(12,2) NOT NULL DEFAULT 0.00 CHECK (monto_apertura_pen >= 0),
  monto_apertura_usd numeric(12,2) NOT NULL DEFAULT 0.00 CHECK (monto_apertura_usd >= 0),
  monto_cierre_pen numeric(12,2),
  monto_cierre_usd numeric(12,2),
  estado varchar(20) NOT NULL DEFAULT 'ABIERTA' CHECK (estado IN ('ABIERTA', 'CERRADA')),
  observaciones text,
  abierta_en timestamptz NOT NULL DEFAULT now(),
  cerrada_en timestamptz,
  CONSTRAINT uq_apertura_caja_dia UNIQUE (almacen_id, fecha, cajero_id)
);
