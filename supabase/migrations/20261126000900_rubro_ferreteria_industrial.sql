-- ============================================================================
-- Migración 000900: Adaptación de Catálogo al Rubro Ferretería Industrial y Maquinaria
-- ============================================================================

DO $$
DECLARE
  r RECORD;
BEGIN
  FOR r IN
    SELECT conname
    FROM pg_constraint
    WHERE conrelid = 'public.categorias'::regclass
      AND contype = 'c'
      AND pg_get_constraintdef(oid) ILIKE '%esquema_atributos%'
  LOOP
    EXECUTE format('ALTER TABLE public.categorias DROP CONSTRAINT %I', r.conname);
  END LOOP;
END $$;

ALTER TABLE public.categorias
  ADD CONSTRAINT chk_categorias_esquema_atributos
  CHECK (
    esquema_atributos IN (
      'MAQUINARIA',
      'HERRAMIENTAS',
      'ACCESORIOS',
      'GENERAL',
      'LLANTA',
      'ARO'
    )
  );

ALTER TABLE public.productos
  ALTER COLUMN codigo_sunat SET DEFAULT '27112700';

ALTER TABLE public.productos
  ADD COLUMN IF NOT EXISTS garantia_meses smallint NOT NULL DEFAULT 12 CHECK (garantia_meses >= 0),
  ADD COLUMN IF NOT EXISTS voltaje_nominal varchar(30),
  ADD COLUMN IF NOT EXISTS potencia_nominal varchar(40);

CREATE INDEX IF NOT EXISTS idx_productos_categoria_marca
  ON public.productos (categoria_id, marca)
  WHERE activo = true;
