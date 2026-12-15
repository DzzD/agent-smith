DO $$
DECLARE
    relation RECORD;
BEGIN
    FOR relation IN
        SELECT tables.oid, tables.relname
        FROM pg_class tables
        JOIN pg_namespace namespace ON namespace.oid = tables.relnamespace
        WHERE namespace.nspname = 'public' AND tables.relkind = 'r'
          AND NOT EXISTS (
              SELECT 1 FROM pg_depend dependency
              WHERE dependency.classid = 'pg_class'::regclass AND dependency.objid = tables.oid AND dependency.deptype = 'e'
          )
        ORDER BY tables.relname
    LOOP
        IF EXISTS (SELECT 1 FROM pg_attribute WHERE attrelid = relation.oid AND attname = 'created_at' AND NOT attisdropped) THEN
            EXECUTE format('ALTER TABLE public.%I DROP COLUMN inserted_at', relation.relname);
        ELSE
            EXECUTE format('ALTER TABLE public.%I RENAME COLUMN inserted_at TO created_at', relation.relname);
        END IF;
    END LOOP;
END;
$$;

UPDATE public.database_metadata SET value = '44' WHERE code = 'version_db';