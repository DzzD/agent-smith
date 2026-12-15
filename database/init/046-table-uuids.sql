DO $$
DECLARE
    relation RECORD;
BEGIN
    FOR relation IN
        SELECT tables.relname
        FROM pg_class tables
        JOIN pg_namespace namespace ON namespace.oid = tables.relnamespace
        WHERE namespace.nspname = 'public' AND tables.relkind = 'r'
          AND NOT EXISTS (
              SELECT 1 FROM pg_depend dependency
              WHERE dependency.classid = 'pg_class'::regclass AND dependency.objid = tables.oid AND dependency.deptype = 'e'
          )
          AND NOT EXISTS (
              SELECT 1 FROM pg_attribute attribute WHERE attribute.attrelid = tables.oid AND NOT attribute.attisdropped
                AND attribute.attname IN ('uuid', 'id') AND attribute.atttypid = 'uuid'::regtype
          )
        ORDER BY tables.relname
    LOOP
        EXECUTE format('ALTER TABLE public.%I ADD COLUMN uuid UUID NOT NULL DEFAULT gen_random_uuid() UNIQUE', relation.relname);
    END LOOP;
END;
$$;

UPDATE public.database_metadata SET value = '46' WHERE code = 'version_db';