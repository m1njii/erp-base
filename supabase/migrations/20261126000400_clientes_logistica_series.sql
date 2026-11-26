-- ============================================================================
-- Migración 000400: Bloque C1 - Clientes, Logística y Series de Documentos
-- ============================================================================

-- 14. clientes
CREATE TABLE public.clientes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tipo_documento varchar(5) NOT NULL CHECK (tipo_documento IN ('RUC', 'DNI', 'CE', 'PAS')),
  numero_documento varchar(15) NOT NULL UNIQUE,
  razon_social varchar(200) NOT NULL,
  nombre_comercial varchar(150),
  direccion_fiscal varchar(300) NOT NULL,
  ubigeo char(6),
  email_facturacion varchar(150),
  celular varchar(30),
  lista_precio_id uuid NOT NULL REFERENCES public.listas_precios(id) ON DELETE RESTRICT,
  vendedor_asignado_id uuid REFERENCES public.perfiles_usuario(id) ON DELETE SET NULL,
  condicion_habitual public.condicion_pago NOT NULL DEFAULT 'CONTADO',
  dias_credito_autorizados smallint NOT NULL DEFAULT 0 CHECK (dias_credito_autorizados >= 0),
  linea_credito_usd numeric(12,2) NOT NULL DEFAULT 0.00 CHECK (linea_credito_usd >= 0),
  deuda_actual_usd numeric(12,2) NOT NULL DEFAULT 0.00 CHECK (deuda_actual_usd >= 0),
  es_moroso boolean NOT NULL DEFAULT false,
  bloqueado_venta boolean NOT NULL DEFAULT false,
  activo boolean NOT NULL DEFAULT true,
  creado_en timestamptz NOT NULL DEFAULT now()
);

-- Cierra FK diferida desde perfiles_usuario hacia clientes
ALTER TABLE public.perfiles_usuario
  ADD CONSTRAINT fk_perfiles_cliente
  FOREIGN KEY (cliente_id) REFERENCES public.clientes(id) ON DELETE RESTRICT;

-- 15. direcciones_cliente
CREATE TABLE public.direcciones_cliente (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  cliente_id uuid NOT NULL REFERENCES public.clientes(id) ON DELETE CASCADE,
  etiqueta varchar(80) NOT NULL,
  direccion_entrega varchar(300) NOT NULL,
  ubigeo char(6) NOT NULL,
  es_principal boolean NOT NULL DEFAULT false,
  activo boolean NOT NULL DEFAULT true
);

-- 16. contactos_cliente
CREATE TABLE public.contactos_cliente (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  cliente_id uuid NOT NULL REFERENCES public.clientes(id) ON DELETE CASCADE,
  nombres_completos varchar(150) NOT NULL,
  dni varchar(12) NOT NULL,
  cargo varchar(80),
  celular varchar(30),
  es_receptor_autorizado boolean NOT NULL DEFAULT true,
  activo boolean NOT NULL DEFAULT true,
  CONSTRAINT uq_contacto_cliente_dni UNIQUE (cliente_id, dni)
);

-- 17. agencias_transporte
CREATE TABLE public.agencias_transporte (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  ruc char(11) NOT NULL UNIQUE CHECK (ruc ~ '^[0-9]{11}$'),
  razon_social varchar(200) NOT NULL,
  direccion_agencia varchar(300) NOT NULL,
  ubigeo char(6),
  telefono varchar(30),
  registro_mtc varchar(40),
  activo boolean NOT NULL DEFAULT true
);

-- 18. choferes_vehiculos
CREATE TABLE public.choferes_vehiculos (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  dni_conductor varchar(12) NOT NULL,
  nombres_conductor varchar(150) NOT NULL,
  licencia_conducir varchar(20) NOT NULL,
  placa_tracto varchar(15) NOT NULL,
  placa_carreta varchar(15),
  marca_vehiculo varchar(60),
  carga_util_kg numeric(10,2),
  certificado_habilitacion varchar(40),
  activo boolean NOT NULL DEFAULT true,
  CONSTRAINT uq_chofer_placa UNIQUE (dni_conductor, placa_tracto)
);

-- 19. series_documentos
CREATE TABLE public.series_documentos (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  empresa_id uuid NOT NULL REFERENCES public.empresas(id) ON DELETE RESTRICT,
  almacen_id uuid NOT NULL REFERENCES public.locales_almacenes(id) ON DELETE RESTRICT,
  tipo_documento varchar(30) NOT NULL CHECK (
    tipo_documento IN (
      'FACTURA',
      'BOLETA',
      'NOTA_CREDITO',
      'NOTA_DEBITO',
      'GUIA_ELECTRONICA',
      'GUIA_FISICA',
      'NOTA_INGRESO',
      'TRASLADO'
    )
  ),
  serie varchar(6) NOT NULL,
  ultimo_correlativo integer NOT NULL DEFAULT 0 CHECK (ultimo_correlativo >= 0),
  es_electronica boolean NOT NULL DEFAULT true,
  activo boolean NOT NULL DEFAULT true,
  CONSTRAINT uq_serie_empresa_tipo_serie UNIQUE (empresa_id, tipo_documento, serie)
);
