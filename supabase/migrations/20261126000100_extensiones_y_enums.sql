-- ============================================================================
-- Migración 000100: Extensiones y Tipos Enumerados Base (PostgreSQL 17)
-- Proyecto: erp-clientes (ERP Comercial Multitienda y Portal de Autogestión)
-- ============================================================================

CREATE EXTENSION IF NOT EXISTS "pgcrypto" WITH SCHEMA extensions;
CREATE EXTENSION IF NOT EXISTS "pg_trgm" WITH SCHEMA extensions;
CREATE EXTENSION IF NOT EXISTS "unaccent" WITH SCHEMA extensions;

CREATE TYPE public.rol_sistema AS ENUM (
  'ADMIN',
  'VENDEDOR',
  'ALMACENERO',
  'CAJA_CREDITOS',
  'CLIENTE'
);

CREATE TYPE public.moneda_iso AS ENUM ('USD', 'PEN');

CREATE TYPE public.tipo_pedido AS ENUM ('PROFORMA', 'SEPARACION', 'PEDIDO');

CREATE TYPE public.estado_pedido AS ENUM (
  'BORRADOR',
  'PROFORMA',
  'SEPARADO',
  'PENDIENTE_APROBACION',
  'APROBADO',
  'RECHAZADO',
  'LIBERADO',
  'FACTURADO',
  'EN_DESPACHO',
  'DESPACHADO_PARCIAL',
  'ENTREGADO',
  'ANULADO'
);

CREATE TYPE public.condicion_pago AS ENUM ('CONTADO', 'CREDITO');

CREATE TYPE public.tipo_comprobante AS ENUM (
  'FACTURA',
  'BOLETA',
  'NOTA_CREDITO',
  'NOTA_DEBITO'
);

CREATE TYPE public.estado_sunat AS ENUM (
  'PENDIENTE',
  'ACEPTADO',
  'OBSERVADO',
  'RECHAZADO',
  'ANULADO'
);

CREATE TYPE public.tipo_movimiento_kardex AS ENUM (
  'INGRESO_COMPRA',
  'INGRESO_IMPORTACION',
  'INGRESO_TRASLADO',
  'INGRESO_AJUSTE',
  'INGRESO_DEVOLUCION_NC',
  'SALIDA_VENTA',
  'SALIDA_TRASLADO',
  'SALIDA_AJUSTE',
  'REVERSION_ANULACION'
);

CREATE TYPE public.estado_traslado AS ENUM (
  'BORRADOR',
  'EN_TRANSITO',
  'RECIBIDO',
  'ANULADO'
);
