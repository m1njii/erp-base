-- ============================================================================
-- Migracion 20261130000100: Realtime operativo + API externa de catalogo visual
-- 1. Publicacion supabase_realtime sobre tablas operativas (respetando RLS)
-- 2. Configuracion de token SHA-256 y flag en configuracion_operativa_empresa
-- 3. Bucket publico catalogo-multimedia para WebP (fotos y fichas tecnicas)
-- ============================================================================

BEGIN;

-- 1. Habilitar Supabase Realtime de forma idempotente en tablas operativas
DO $$
DECLARE
  tbl text;
  tablas text[] := ARRAY[
    'pedidos',
    'comprobantes',
    'pagos_cobranzas',
    'guias_remision',
    'stock_almacen',
    'aperturas_caja',
    'productos'
  ];
BEGIN
  IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime') THEN
    FOREACH tbl IN ARRAY tablas LOOP
      IF NOT EXISTS (
        SELECT 1
        FROM pg_publication_tables
        WHERE pubname = 'supabase_realtime'
          AND schemaname = 'public'
          AND tablename = tbl
      ) THEN
        EXECUTE format('ALTER PUBLICATION supabase_realtime ADD TABLE public.%I', tbl);
      END IF;
    END LOOP;
  END IF;
END $$;

-- 2. Parametros de API externa para estudio multimedia multi-cliente
ALTER TABLE public.configuracion_operativa_empresa
  ADD COLUMN IF NOT EXISTS habilitar_api_catalogo_externo boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS api_catalogo_token_hash text,
  ADD COLUMN IF NOT EXISTS api_catalogo_token_prefijo varchar(20);

-- 3. Bucket de almacenamiento para fotos y afiches WebP de catalogo
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'catalogo-multimedia',
  'catalogo-multimedia',
  true,
  10485760,
  ARRAY['image/webp', 'image/png', 'image/jpeg']
)
ON CONFLICT (id) DO UPDATE
SET public = EXCLUDED.public,
    file_size_limit = EXCLUDED.file_size_limit,
    allowed_mime_types = EXCLUDED.allowed_mime_types;

COMMIT;
